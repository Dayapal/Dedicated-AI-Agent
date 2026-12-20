import { Type } from "@google/genai";
import mongoose, { type Types } from "mongoose";
import {
  aiCoverLetterDraftSchema,
  preferencesInputSchema,
  type ApplicationDto,
  type ApproveApplicationInput,
  type ClarifyApplicationInput,
  type ConfirmSubmittedApplicationInput,
  type PrepareApplicationInput,
  type ScreeningAnswerItem,
  type UpdateApplicationInput,
} from "@careerpilot/shared";
import { aiService } from "../../integrations/ai/aiExecutor.js";
import {
  getCoverLetterDraftPrompt,
  sanitizeUntrustedText,
  wrapUntrustedJobText,
} from "../../integrations/ai/promptManager.js";
import {
  ApplicationModel,
  generateNextInternalApplicationId,
  type ApplicationDocument,
} from "../../models/Application.js";
import { ApprovalModel, type ApprovalDocument } from "../../models/Approval.js";
import { AuditLogModel, recordAuditLog } from "../../models/AuditLog.js";
import {
  CandidateProfileModel,
  type CandidateProfileDocument,
} from "../../models/CandidateProfile.js";
import { JobModel, type JobDocument } from "../../models/Job.js";
import { JobMatchModel, type JobMatchDocument } from "../../models/JobMatch.js";
import { PreferencesModel } from "../../models/Preferences.js";
import { ResumeModel, type ResumeDocument } from "../../models/Resume.js";
import { AppError } from "../../utils/AppError.js";
import { logger } from "../../utils/logger.js";
import { findOwnedJobByIdOrInternal, normalizeSkillKey } from "../matching/jobMatchingAgent.js";

function collectVerifiedCandidateSkills(
  resume: ResumeDocument,
  profile: CandidateProfileDocument | null,
): string[] {
  const seen = new Map<string, string>();
  const register = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const key = normalizeSkillKey(trimmed);
    if (!seen.has(key)) seen.set(key, trimmed);
  };

  const buckets = [resume.structuredData?.skillsByCategory, profile?.skills];
  for (const b of buckets) {
    if (!b) continue;
    for (const list of [
      b.languages,
      b.frontend,
      b.backend,
      b.database,
      b.tools,
      b.security,
      b.deployment,
      b.other,
    ]) {
      for (const s of list ?? []) register(s);
    }
  }

  for (const proj of resume.structuredData?.projectsAndAchievements ?? []) {
    for (const tech of proj.technologies ?? []) register(tech);
  }

  return Array.from(seen.values());
}

function buildScreeningAnswers(options: {
  input: PrepareApplicationInput;
  job: JobDocument;
  resume: ResumeDocument;
  profile: CandidateProfileDocument | null;
  relocationWilling: boolean;
}): {
  screeningAnswers: ScreeningAnswerItem[];
  unansweredQuestions: string[];
} {
  const { input, job, resume, profile, relocationWilling } = options;
  const fullName =
    profile?.fullName?.trim() || resume.structuredData?.personalDetails?.fullName?.trim() || "";
  const email =
    profile?.email?.trim() || resume.structuredData?.personalDetails?.email?.trim() || "";
  const phone =
    profile?.mobileNumber?.trim() || resume.structuredData?.personalDetails?.phone?.trim() || "";
  const location =
    profile?.currentLocation?.trim() ||
    resume.structuredData?.personalDetails?.location?.trim() ||
    "";
  const expYears =
    profile?.totalProfessionalExperienceYears !== undefined
      ? String(profile.totalProfessionalExperienceYears)
      : "";
  const noticeDays =
    profile?.noticePeriodDays !== undefined ? `${profile.noticePeriodDays} days` : "";
  const availability = profile?.availability?.trim() || "";
  const workAuth = profile?.workAuthorization?.trim() || "";
  const expectedCtc =
    profile?.expectedCtc?.amount !== null && profile?.expectedCtc?.amount !== undefined
      ? profile.expectedCtc.display ||
        `${profile.expectedCtc.currency} ${profile.expectedCtc.amount}`
      : "";

  const verifiedSkillSet = new Set(
    collectVerifiedCandidateSkills(resume, profile).map(normalizeSkillKey),
  );

  const rawQuestions: Array<{ key: string; question: string; required: boolean }> = [
    { key: "full_name", question: "Full Name", required: true },
    { key: "email", question: "Email Address", required: true },
    {
      key: "experience_years",
      question: "Total Years of Professional Experience",
      required: true,
    },
    { key: "notice_period", question: "Notice Period & Availability", required: true },
  ];

  const descLower = `${job.jobTitle}\n${job.jobDescription ?? ""}`.toLowerCase();
  if (/work authorization|visa|sponsorship|eligible to work/i.test(descLower)) {
    rawQuestions.push({
      key: "work_authorization",
      question: "Work Authorization / Visa Sponsorship Status",
      required: true,
    });
  }

  for (let i = 0; i < (input.screeningQuestions ?? []).length; i++) {
    const item = input.screeningQuestions[i]!;
    const question = typeof item === "string" ? item.trim() : item.question.trim();
    const key =
      typeof item === "string" ? `custom_${i + 1}` : item.key?.trim() || `custom_${i + 1}`;
    const required = typeof item === "string" ? true : item.required;
    if (!rawQuestions.some((q) => q.question.toLowerCase() === question.toLowerCase())) {
      rawQuestions.push({ key, question, required });
    }
  }

  const screeningAnswers: ScreeningAnswerItem[] = [];
  const unansweredQuestions: string[] = [];

  for (const q of rawQuestions) {
    const lower = q.question.toLowerCase();
    let answer = "";
    let sourceFact = "";

    if (q.key === "full_name" || /\bfull\s*name\b|\byour\s*name\b/i.test(lower)) {
      answer = fullName;
      sourceFact = profile?.fullName
        ? "Candidate Profile: fullName"
        : "Approved Resume: personalDetails";
    } else if (q.key === "email" || /\bemail\b/i.test(lower)) {
      answer = email;
      sourceFact = profile?.email ? "Candidate Profile: email" : "Approved Resume: personalDetails";
    } else if (/\bphone\b|\bmobile\b|\bcontact number\b/i.test(lower)) {
      answer = phone;
      sourceFact = "Candidate Profile / Resume: phone";
    } else if (/\blocation\b|\bcity\b|\bcurrent address\b/i.test(lower)) {
      answer = location;
      sourceFact = "Candidate Profile: currentLocation";
    } else if (
      q.key === "experience_years" ||
      /\byears? of (?:professional )?experience\b/i.test(lower)
    ) {
      answer = expYears ? `${expYears} years (paid professional experience)` : "";
      sourceFact = "Candidate Profile: totalProfessionalExperienceYears";
    } else if (
      q.key === "notice_period" ||
      /\bnotice period\b|\bavailability\b|\bwhen can you start\b/i.test(lower)
    ) {
      if (noticeDays && availability) {
        answer = `${noticeDays} notice period (${availability})`;
      } else {
        answer = availability || noticeDays;
      }
      sourceFact = "Candidate Profile: noticePeriodDays & availability";
    } else if (
      q.key === "work_authorization" ||
      /\bwork authorization\b|\bvisa\b|\bsponsorship\b|\blegally authorized\b/i.test(lower)
    ) {
      answer = workAuth;
      sourceFact = "Candidate Profile: workAuthorization";
    } else if (/\bexpected\b.*(?:ctc|salary|compensation)\b|\bsalary expectation\b/i.test(lower)) {
      answer = expectedCtc;
      sourceFact = "Candidate Profile: expectedCtc";
    } else if (/\brelocat/i.test(lower)) {
      answer = relocationWilling ? "Yes, willing to relocate" : "Prefer current/remote locations";
      sourceFact = "Preferences: relocationWilling";
    } else if (/\blinkedin\b/i.test(lower)) {
      answer =
        profile?.linkedinUrl?.trim() || resume.structuredData?.links?.linkedinUrl?.trim() || "";
      sourceFact = "Candidate Profile / Resume: linkedinUrl";
    } else if (/\bgithub\b/i.test(lower)) {
      answer = profile?.githubUrl?.trim() || resume.structuredData?.links?.githubUrl?.trim() || "";
      sourceFact = "Candidate Profile / Resume: githubUrl";
    } else if (/\bportfolio\b|\bwebsite\b/i.test(lower)) {
      answer =
        profile?.portfolioUrl?.trim() || resume.structuredData?.links?.portfolioUrl?.trim() || "";
      sourceFact = "Candidate Profile / Resume: portfolioUrl";
    } else {
      // Check explicit binary experience prompt like "Do you have experience with TypeScript?"
      const skillMatch = q.question.match(/experience (?:with|in)\s+([A-Za-z0-9.+#/-]{2,30})\??$/i);
      if (skillMatch?.[1]) {
        const requestedSkill = skillMatch[1].trim();
        if (verifiedSkillSet.has(normalizeSkillKey(requestedSkill))) {
          answer = `Yes, verified in approved resume (${requestedSkill}).`;
          sourceFact = `Approved Resume / Profile skill: ${requestedSkill}`;
        }
      }
    }

    if (answer.trim().length > 0) {
      screeningAnswers.push({
        key: q.key,
        question: q.question,
        answer: answer.trim(),
        required: q.required,
        sourceFact,
        status: "Answered",
      });
    } else {
      screeningAnswers.push({
        key: q.key,
        question: q.question,
        answer: "",
        required: q.required,
        sourceFact: "Missing verified fact — requires user input",
        status: "Needs Clarification",
      });
      if (q.required) {
        unansweredQuestions.push(q.question);
      }
    }
  }

  return { screeningAnswers, unansweredQuestions };
}

function buildDeterministicCoverLetter(options: {
  job: JobDocument;
  resume: ResumeDocument;
  profile: CandidateProfileDocument | null;
  match: JobMatchDocument | null;
}): string {
  const { job, resume, profile, match } = options;
  const fullName =
    profile?.fullName?.trim() ||
    resume.structuredData?.personalDetails?.fullName?.trim() ||
    "Candidate";
  const candidateSkills = collectVerifiedCandidateSkills(resume, profile);
  const candidateSkillKeySet = new Set(candidateSkills.map(normalizeSkillKey));

  const matchedSkills =
    match?.matchedSkills && match.matchedSkills.length > 0
      ? match.matchedSkills
      : (job.requiredSkills ?? []).filter((s) => candidateSkillKeySet.has(normalizeSkillKey(s)));

  const expYears = profile?.totalProfessionalExperienceYears;
  const employedRoles = resume.structuredData?.professionalExperience ?? [];
  const projects = resume.structuredData?.projectsAndAchievements ?? [];

  const paragraphs: string[] = [
    `Dear ${job.companyName} Hiring Team,`,
    "",
    `I am writing to express my interest in the ${job.jobTitle} position (${job.internalJobId}) at ${job.companyName}.`,
  ];

  if (employedRoles.length > 0) {
    const latestRole = employedRoles[0]!;
    const expLead =
      expYears !== undefined && expYears > 0
        ? `With ${expYears} years of verified professional experience — most recently as ${latestRole.role || "a Software Engineer"} at ${latestRole.company || "my current team"}`
        : `In my professional experience as ${latestRole.role || "a Software Engineer"} at ${latestRole.company}`;
    const skillClause =
      matchedSkills.length > 0
        ? ` — I bring hands-on expertise in ${matchedSkills.slice(0, 6).join(", ")}.`
        : ".";
    paragraphs.push(`${expLead}${skillClause}`);
  } else if (matchedSkills.length > 0) {
    paragraphs.push(
      `My verified technical background covers ${matchedSkills.slice(0, 6).join(", ")}, aligned with the requirements listed for this role.`,
    );
  }

  if (projects.length > 0) {
    const relevantProjects =
      match?.relevantProjects && match.relevantProjects.length > 0
        ? match.relevantProjects.map((p) => p.name)
        : projects.slice(0, 2).map((p) => p.name);
    paragraphs.push(
      `In addition to formal employment, my personal/academic project work (${relevantProjects.join(", ")}) demonstrates practical delivery across the stack.`,
    );
  }

  const links = [
    profile?.portfolioUrl?.trim() || resume.structuredData?.links?.portfolioUrl?.trim(),
    profile?.githubUrl?.trim() || resume.structuredData?.links?.githubUrl?.trim(),
    profile?.linkedinUrl?.trim() || resume.structuredData?.links?.linkedinUrl?.trim(),
  ].filter((u): u is string => Boolean(u));

  if (links.length > 0) {
    paragraphs.push(`Relevant links for review: ${links.join(" | ")}`);
  }

  paragraphs.push(
    "",
    "Thank you for considering my application. Please find my attached approved resume for full details.",
    "",
    "Sincerely,",
    fullName,
  );

  return paragraphs.join("\n");
}

async function maybeDraftCoverLetterWithAi(options: {
  job: JobDocument;
  resume: ResumeDocument;
  profile: CandidateProfileDocument | null;
  match: JobMatchDocument | null;
  fallbackText: string;
}): Promise<{ text: string; usedAi: boolean }> {
  if (!aiService.getStatus().ready) {
    return { text: options.fallbackText, usedAi: false };
  }

  try {
    const prompt = getCoverLetterDraftPrompt();
    const safeDesc = sanitizeUntrustedText(
      (options.job.jobDescription || options.job.jobTitle).slice(0, 6000),
      6500,
    );
    const wrapped = wrapUntrustedJobText(safeDesc);

    const verifiedFacts = JSON.stringify({
      fullName:
        options.profile?.fullName || options.resume.structuredData?.personalDetails?.fullName || "",
      verifiedProfessionalExperienceYears: options.profile?.totalProfessionalExperienceYears ?? 0,
      professionalEmployment: options.resume.structuredData?.professionalExperience ?? [],
      personalProjects: options.resume.structuredData?.projectsAndAchievements ?? [],
      matchedSkills: options.match?.matchedSkills ?? [],
      links: {
        portfolioUrl:
          options.profile?.portfolioUrl || options.resume.structuredData?.links?.portfolioUrl || "",
        githubUrl:
          options.profile?.githubUrl || options.resume.structuredData?.links?.githubUrl || "",
        linkedinUrl:
          options.profile?.linkedinUrl || options.resume.structuredData?.links?.linkedinUrl || "",
      },
    });

    const res = await aiService.executeStructured({
      operationName: "application.cover_letter_draft",
      promptVersion: prompt.version,
      systemInstruction: prompt.systemInstruction,
      contents: [
        `JOB: ${options.job.jobTitle} at ${options.job.companyName}`,
        `VERIFIED CANDIDATE FACTS: ${verifiedFacts}`,
        "",
        wrapped.wrappedContent,
      ].join("\n"),
      schema: aiCoverLetterDraftSchema,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          coverLetterText: { type: Type.STRING },
        },
        required: ["coverLetterText"],
      },
      temperature: 0.2,
    });

    return { text: res.data.coverLetterText, usedAi: true };
  } catch (err) {
    logger.warn("Cover letter AI generation fallback to deterministic template", {
      internalJobId: options.job.internalJobId,
      reason: err instanceof Error ? err.message : "unknown",
    });
    return { text: options.fallbackText, usedAi: false };
  }
}

export function toApplicationDto(
  doc: ApplicationDocument,
  job?: JobDocument | null,
  approval?: ApprovalDocument | null,
): ApplicationDto {
  return {
    _id: String(doc._id),
    internalApplicationId: doc.internalApplicationId,
    jobId: String(doc.jobId),
    internalJobId: doc.internalJobId,
    companyName: doc.companyName,
    jobTitle: doc.jobTitle,
    jobLocation: job?.jobLocation || "Not Disclosed",
    salaryDisplay: job?.salaryDisplay || "Not Disclosed",
    originalJobUrl: job?.originalJobUrl ?? "Not Available",
    directApplicationUrl: job?.directApplicationUrl ?? "Not Available",
    resumeId: String(doc.resumeId),
    resumeVersionLabel: doc.resumeVersionLabel,
    coverLetterText: doc.coverLetterText,
    coverLetterStatus: doc.coverLetterStatus,
    screeningAnswers: doc.screeningAnswers,
    unansweredQuestions: doc.unansweredQuestions,
    submissionMode: doc.submissionMode,
    applicationConfirmation: doc.applicationConfirmation,
    applicationStatus: doc.applicationStatus,
    approvalId: doc.approvalId ? String(doc.approvalId) : null,
    approvalStatus: approval?.status ?? null,
    appliedAt: doc.appliedAt ? doc.appliedAt.toISOString() : null,
    recruiterResponse: doc.recruiterResponse,
    finalOutcome: doc.finalOutcome,
    notes: doc.notes,
    preparedMode: doc.preparedMode,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function findOwnedApplication(
  userId: Types.ObjectId,
  idOrInternalId: string,
): Promise<ApplicationDocument> {
  const isObjectId = mongoose.Types.ObjectId.isValid(idOrInternalId);
  const appDoc = await ApplicationModel.findOne(
    isObjectId ? { _id: idOrInternalId } : { internalApplicationId: idOrInternalId },
  );
  if (!appDoc) {
    throw new AppError(404, "APPLICATION_NOT_FOUND", "Application package not found.");
  }
  if (String(appDoc.userId) !== String(userId)) {
    throw new AppError(403, "FORBIDDEN_APPLICATION_ACCESS", "Access denied to application.");
  }
  return appDoc;
}

export async function prepareApplicationPackage(
  userId: Types.ObjectId,
  jobIdOrInternal: string,
  input: PrepareApplicationInput,
): Promise<ApplicationDto> {
  const job = await findOwnedJobByIdOrInternal(userId, jobIdOrInternal);

  if (job.jobAvailability === "Closed" || job.jobAvailability === "Expired") {
    throw new AppError(
      400,
      "JOB_UNAVAILABLE",
      `Cannot prepare application because job ${job.internalJobId} is marked "${job.jobAvailability}".`,
    );
  }

  const existingDuplicate = await ApplicationModel.findOne({
    userId,
    jobId: job._id,
    applicationStatus: { $ne: "Withdrawn" },
  });
  if (existingDuplicate) {
    await AuditLogModel.create({
      actor: "User",
      action: "APPLICATION_DUPLICATE_BLOCKED",
      resourceType: "application",
      resourceId: existingDuplicate.internalApplicationId,
      outcome: "Blocked",
      metadata: { jobId: job.internalJobId },
    }).catch(() => undefined);

    throw new AppError(
      409,
      "DUPLICATE_APPLICATION",
      `An active application package (${existingDuplicate.internalApplicationId}) already exists for ${job.internalJobId}.`,
    );
  }

  const [resume, profile, prefsDoc] = await Promise.all([
    ResumeModel.findOne({ userId, isActiveApproved: true, verificationStatus: "Approved" }),
    CandidateProfileModel.findOne({ userId }),
    PreferencesModel.findOne({ userId }),
  ]);

  if (!resume) {
    throw new AppError(
      400,
      "NO_ACTIVE_APPROVED_RESUME",
      "An active, approved resume is required before preparing an application.",
    );
  }

  const prefs = prefsDoc ?? preferencesInputSchema.parse({});
  const match = await JobMatchModel.findOne({
    userId,
    jobId: job._id,
    resumeId: resume._id,
  });

  const { screeningAnswers, unansweredQuestions } = buildScreeningAnswers({
    input,
    job,
    resume,
    profile,
    relocationWilling: prefs.relocationWilling,
  });

  const deterministicCover = buildDeterministicCoverLetter({
    job,
    resume,
    profile,
    match,
  });
  let coverLetterText = deterministicCover;
  let preparedMode: "deterministic" | "deterministic+ai" = "deterministic";

  if (input.useAiDraft) {
    const aiResult = await maybeDraftCoverLetterWithAi({
      job,
      resume,
      profile,
      match,
      fallbackText: deterministicCover,
    });
    coverLetterText = aiResult.text;
    if (aiResult.usedAi) preparedMode = "deterministic+ai";
  }

  const needsClarification = unansweredQuestions.length > 0;
  const internalApplicationId = await generateNextInternalApplicationId();

  const created = await ApplicationModel.create({
    userId,
    internalApplicationId,
    jobId: job._id,
    internalJobId: job.internalJobId,
    companyName: job.companyName,
    jobTitle: job.jobTitle,
    resumeId: resume._id,
    resumeVersionLabel: resume.versionLabel,
    coverLetterText,
    coverLetterStatus: needsClarification ? "Needs Clarification" : "Drafted",
    screeningAnswers,
    unansweredQuestions,
    submissionMode: input.submissionMode,
    applicationConfirmation: "Pending",
    applicationStatus: needsClarification ? "Needs Clarification" : "Ready for Review",
    approvalId: null,
    appliedAt: null,
    notes: input.notes ?? "",
    preparedMode,
  });

  if (
    !needsClarification &&
    (job.applicationStatus === "Discovered" || job.applicationStatus === "Analyzed")
  ) {
    job.applicationStatus = "Ready for Review";
    await job.save();
  }

  await recordAuditLog({
    actor: "User",
    action: "APPLICATION_PREPARED",
    resourceType: "application",
    resourceId: created.internalApplicationId,
    outcome: "Success",
    metadata: {
      internalJobId: job.internalJobId,
      status: created.applicationStatus,
      unansweredCount: unansweredQuestions.length,
    },
  });

  return toApplicationDto(created, job, null);
}

export async function clarifyApplicationAnswers(
  userId: Types.ObjectId,
  appId: string,
  input: ClarifyApplicationInput,
): Promise<ApplicationDto> {
  const appDoc = await findOwnedApplication(userId, appId);
  const job = await JobModel.findById(appDoc.jobId);

  const answerMap = new Map(
    input.answers.map((a) => [a.question.trim().toLowerCase(), a.answer.trim()]),
  );

  const updatedAnswers: ScreeningAnswerItem[] = appDoc.screeningAnswers.map((item) => {
    const provided = answerMap.get(item.question.trim().toLowerCase());
    if (provided && provided.length > 0) {
      return {
        ...item,
        answer: provided,
        sourceFact: "User Clarification",
        status: "Answered" as const,
      };
    }
    return item;
  });

  const remainingUnanswered = updatedAnswers
    .filter((item) => item.required && item.status === "Needs Clarification")
    .map((item) => item.question);

  appDoc.screeningAnswers = updatedAnswers;
  appDoc.unansweredQuestions = remainingUnanswered;
  if (input.coverLetterText !== undefined) {
    appDoc.coverLetterText = input.coverLetterText;
  }
  if (input.notes !== undefined) {
    appDoc.notes = input.notes;
  }

  if (remainingUnanswered.length === 0 && appDoc.applicationStatus === "Needs Clarification") {
    appDoc.applicationStatus = "Ready for Review";
    if (appDoc.coverLetterStatus === "Needs Clarification") {
      appDoc.coverLetterStatus = "Drafted";
    }
    if (job && (job.applicationStatus === "Discovered" || job.applicationStatus === "Analyzed")) {
      job.applicationStatus = "Ready for Review";
      await job.save();
    }
  } else if (remainingUnanswered.length > 0) {
    appDoc.applicationStatus = "Needs Clarification";
    appDoc.coverLetterStatus = "Needs Clarification";
  }

  await appDoc.save();

  const approval = appDoc.approvalId ? await ApprovalModel.findById(appDoc.approvalId) : null;

  await recordAuditLog({
    actor: "User",
    action: "APPLICATION_CLARIFIED",
    resourceType: "application",
    resourceId: appDoc.internalApplicationId,
    outcome: "Success",
    metadata: {
      remainingUnansweredCount: remainingUnanswered.length,
      newStatus: appDoc.applicationStatus,
    },
  });

  return toApplicationDto(appDoc, job, approval);
}

export async function updateApplicationPackage(
  userId: Types.ObjectId,
  appId: string,
  input: UpdateApplicationInput,
): Promise<ApplicationDto> {
  const appDoc = await findOwnedApplication(userId, appId);
  const job = await JobModel.findById(appDoc.jobId);

  if (input.coverLetterText !== undefined) appDoc.coverLetterText = input.coverLetterText;
  if (input.submissionMode !== undefined) appDoc.submissionMode = input.submissionMode;
  if (input.notes !== undefined) appDoc.notes = input.notes;

  await appDoc.save();
  const approval = appDoc.approvalId ? await ApprovalModel.findById(appDoc.approvalId) : null;
  return toApplicationDto(appDoc, job, approval);
}

export async function approveApplicationPackage(
  userId: Types.ObjectId,
  appId: string,
  input: ApproveApplicationInput,
): Promise<ApplicationDto> {
  const appDoc = await findOwnedApplication(userId, appId);
  if (appDoc.applicationStatus === "Withdrawn") {
    throw new AppError(400, "APPLICATION_WITHDRAWN", "Cannot approve a withdrawn application.");
  }
  if (appDoc.unansweredQuestions.length > 0) {
    throw new AppError(
      400,
      "UNANSWERED_QUESTIONS_REMAIN",
      `Resolve all ${appDoc.unansweredQuestions.length} unanswered screening question(s) before approving this package.`,
    );
  }

  const now = new Date();
  const approval = await ApprovalModel.create({
    userId,
    actionType: "SubmitApplication",
    targetEntityType: "application",
    targetEntityId: appDoc.internalApplicationId,
    status: "Approved",
    requestedAt: now,
    decidedAt: now,
    decisionNotes: input.decisionNotes || "Approved via Application Queue review gate.",
  });

  appDoc.approvalId = approval._id;
  appDoc.coverLetterStatus = "Approved";
  if (appDoc.applicationStatus === "Needs Clarification") {
    appDoc.applicationStatus = "Ready for Review";
  }
  await appDoc.save();

  const job = await JobModel.findById(appDoc.jobId);
  if (job && (job.applicationStatus === "Discovered" || job.applicationStatus === "Analyzed")) {
    job.applicationStatus = "Ready for Review";
    await job.save();
  }

  await recordAuditLog({
    actor: "User",
    action: "APPLICATION_PACKAGE_APPROVED",
    resourceType: "application",
    resourceId: appDoc.internalApplicationId,
    outcome: "Allowed",
    metadata: { approvalId: String(approval._id) },
  });

  return toApplicationDto(appDoc, job, approval);
}

export async function confirmApplicationSubmitted(
  userId: Types.ObjectId,
  appId: string,
  input: ConfirmSubmittedApplicationInput,
): Promise<ApplicationDto> {
  const appDoc = await findOwnedApplication(userId, appId);
  if (appDoc.unansweredQuestions.length > 0) {
    throw new AppError(
      400,
      "UNANSWERED_QUESTIONS_REMAIN",
      "Clarify all required screening questions before confirming submission.",
    );
  }

  const appliedAt =
    input.appliedAt && !Number.isNaN(Date.parse(input.appliedAt))
      ? new Date(input.appliedAt)
      : new Date();

  if (input.submissionMode) appDoc.submissionMode = input.submissionMode;
  if (input.confirmationNotes) {
    appDoc.notes = appDoc.notes
      ? `${appDoc.notes}\n${input.confirmationNotes}`
      : input.confirmationNotes;
  }
  appDoc.applicationConfirmation = "User Confirmed";
  appDoc.applicationStatus = "Applied";
  appDoc.appliedAt = appliedAt;
  if (appDoc.coverLetterStatus === "Drafted") {
    appDoc.coverLetterStatus = "Approved";
  }
  await appDoc.save();

  const job = await JobModel.findById(appDoc.jobId);
  if (job) {
    job.applicationStatus = "Applied";
    await job.save();
  }

  const approval = appDoc.approvalId ? await ApprovalModel.findById(appDoc.approvalId) : null;

  await recordAuditLog({
    actor: "User",
    action: "APPLICATION_CONFIRMED_APPLIED",
    resourceType: "application",
    resourceId: appDoc.internalApplicationId,
    outcome: "Success",
    metadata: { internalJobId: appDoc.internalJobId, submissionMode: appDoc.submissionMode },
  });

  return toApplicationDto(appDoc, job, approval);
}
