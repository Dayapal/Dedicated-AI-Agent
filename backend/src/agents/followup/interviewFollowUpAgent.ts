import type {
  CreateFollowUpInput,
  CreateInterviewInput,
  DailySummaryDto,
  FollowUpDto,
  GenerateFollowUpDraftInput,
  InterviewDto,
  UpdateFollowUpInput,
  UpdateInterviewInput,
} from "@careerpilot/shared";
import mongoose, { type Types } from "mongoose";
import { findOwnedApplication } from "../preparation/applicationPrepAgent.js";
import { ApplicationModel } from "../../models/Application.js";
import { recordAuditLog } from "../../models/AuditLog.js";
import { CandidateProfileModel } from "../../models/CandidateProfile.js";
import {
  FollowUpModel,
  generateNextInternalFollowUpId,
  toFollowUpDto,
} from "../../models/FollowUp.js";
import {
  generateNextInternalInterviewId,
  InterviewModel,
  toInterviewDto,
} from "../../models/Interview.js";
import { JobModel } from "../../models/Job.js";
import { RecruiterContactModel } from "../../models/RecruiterContact.js";
import { ResumeModel } from "../../models/Resume.js";
import { SpreadsheetSyncRecordModel } from "../../models/SpreadsheetSyncRecord.js";
import { AppError } from "../../utils/AppError.js";

function isTerminalApplicationStatus(
  status: string,
): "Application Rejected" | "Application Withdrawn" | null {
  if (status === "Rejected") return "Application Rejected";
  if (status === "Withdrawn") return "Application Withdrawn";
  return null;
}

function buildPreparationTopics(options: {
  jobTitle: string;
  companyName: string;
  interviewRound: string;
  requiredSkills: string[];
  candidateSkills: string[];
}): string[] {
  const candidateLower = new Set(options.candidateSkills.map((s) => s.toLowerCase()));
  const matched = options.requiredSkills.filter((s) => candidateLower.has(s.toLowerCase()));
  const gaps = options.requiredSkills.filter((s) => !candidateLower.has(s.toLowerCase()));

  const topics: string[] = [
    `Role focus (${options.interviewRound}): walk through approved experience relevant to ${options.jobTitle} at ${options.companyName}.`,
  ];

  if (matched.length > 0) {
    topics.push(`Core verified strengths to highlight: ${matched.slice(0, 6).join(", ")}.`);
  }
  if (gaps.length > 0) {
    topics.push(`Job-stated skills to review prior to discussion: ${gaps.slice(0, 4).join(", ")}.`);
  }
  topics.push(
    "Prepare concise project impact metrics grounded strictly in your active approved resume.",
  );
  return topics;
}

export async function createInterviewRecord(
  userId: Types.ObjectId,
  input: CreateInterviewInput,
): Promise<InterviewDto> {
  const app = await findOwnedApplication(userId, input.applicationId);
  const [job, resume, contactByJob] = await Promise.all([
    JobModel.findOne({ _id: app.jobId, userId }).lean(),
    ResumeModel.findOne({ _id: app.resumeId, userId }).lean(),
    RecruiterContactModel.findOne({
      userId,
      associatedJobIds: { $in: [app.internalJobId, String(app.jobId)] },
    }).lean(),
  ]);

  if (!job) {
    throw new AppError(404, "JOB_NOT_FOUND", "Linked job not found for this application.");
  }

  const candidateSkills = resume
    ? [
        ...(resume.structuredData.skillsByCategory.languages ?? []),
        ...(resume.structuredData.skillsByCategory.frontend ?? []),
        ...(resume.structuredData.skillsByCategory.backend ?? []),
        ...(resume.structuredData.skillsByCategory.database ?? []),
        ...(resume.structuredData.skillsByCategory.deployment ?? []),
        ...(resume.structuredData.skillsByCategory.other ?? []),
      ]
    : [];

  const preparationTopics = input.generatePrepTopics
    ? buildPreparationTopics({
        jobTitle: app.jobTitle,
        companyName: app.companyName,
        interviewRound: input.interviewRound,
        requiredSkills: job.requiredSkills ?? [],
        candidateSkills,
      })
    : [];

  const internalInterviewId = await generateNextInternalInterviewId();
  const recruiterName =
    input.recruiterName?.trim() ||
    (contactByJob?.recruiterName && !/needs verification/i.test(contactByJob.recruiterName)
      ? contactByJob.recruiterName
      : "Hiring Team");

  const doc = await InterviewModel.create({
    userId,
    internalInterviewId,
    applicationId: app._id,
    internalApplicationId: app.internalApplicationId,
    jobId: app.jobId,
    internalJobId: app.internalJobId,
    companyName: app.companyName,
    jobTitle: app.jobTitle,
    recruiterContactId: contactByJob?._id ?? null,
    recruiterName,
    interviewDate: input.interviewDate,
    interviewTime: input.interviewTime,
    timeZone: input.timeZone,
    interviewMode: input.interviewMode,
    interviewRound: input.interviewRound,
    locationOrAddress: input.locationOrAddress,
    meetingLink: input.meetingLink || null,
    interviewStatus: "Scheduled",
    preparationTopics,
    notes: input.notes,
  });

  if (!isTerminalApplicationStatus(app.applicationStatus)) {
    app.applicationStatus = "Interview Scheduled";
    await app.save();
  }
  await JobModel.updateOne(
    { _id: job._id, applicationStatus: { $nin: ["Rejected", "Withdrawn"] } },
    { $set: { applicationStatus: "Interview Scheduled" } },
  );

  await recordAuditLog({
    actor: "User",
    action: "INTERVIEW_CREATED",
    resourceType: "interview",
    resourceId: internalInterviewId,
    outcome: "Success",
    metadata: {
      internalApplicationId: app.internalApplicationId,
      interviewDate: input.interviewDate,
      interviewRound: input.interviewRound,
    },
  });

  return toInterviewDto(doc);
}

export async function updateInterviewRecord(
  userId: Types.ObjectId,
  idOrInternal: string,
  input: UpdateInterviewInput,
): Promise<InterviewDto> {
  const query = mongoose.Types.ObjectId.isValid(idOrInternal)
    ? { _id: idOrInternal, userId }
    : { internalInterviewId: idOrInternal, userId };

  const doc = await InterviewModel.findOne(query);
  if (!doc) {
    throw new AppError(404, "INTERVIEW_NOT_FOUND", `Interview "${idOrInternal}" not found.`);
  }

  if (input.interviewDate !== undefined) doc.interviewDate = input.interviewDate;
  if (input.interviewTime !== undefined) doc.interviewTime = input.interviewTime;
  if (input.timeZone !== undefined) doc.timeZone = input.timeZone;
  if (input.interviewMode !== undefined) doc.interviewMode = input.interviewMode;
  if (input.interviewRound !== undefined) doc.interviewRound = input.interviewRound;
  if (input.locationOrAddress !== undefined) doc.locationOrAddress = input.locationOrAddress;
  if (input.meetingLink !== undefined) doc.meetingLink = input.meetingLink || null;
  if (input.interviewStatus !== undefined) doc.interviewStatus = input.interviewStatus;
  if (input.preparationTopics !== undefined) doc.preparationTopics = input.preparationTopics;
  if (input.feedback !== undefined) doc.feedback = input.feedback;
  if (input.nextRound !== undefined) doc.nextRound = input.nextRound;
  if (input.finalResult !== undefined) doc.finalResult = input.finalResult;
  if (input.notes !== undefined) doc.notes = input.notes;

  await doc.save();

  await recordAuditLog({
    actor: "User",
    action: "INTERVIEW_UPDATED",
    resourceType: "interview",
    resourceId: doc.internalInterviewId,
    outcome: "Success",
    metadata: { interviewStatus: doc.interviewStatus, finalResult: doc.finalResult },
  });

  return toInterviewDto(doc);
}

export async function deleteInterviewRecord(
  userId: Types.ObjectId,
  idOrInternal: string,
): Promise<{ deletedId: string }> {
  const query = mongoose.Types.ObjectId.isValid(idOrInternal)
    ? { _id: idOrInternal, userId }
    : { internalInterviewId: idOrInternal, userId };
  const deleted = await InterviewModel.findOneAndDelete(query);
  if (!deleted) {
    throw new AppError(404, "INTERVIEW_NOT_FOUND", `Interview "${idOrInternal}" not found.`);
  }
  return { deletedId: String(deleted._id) };
}

/**
 * Enforces auto-stop rule: whenever an application or linked job reaches Rejected or Withdrawn,
 * all open follow-ups for that application transition to Stopped automatically.
 */
export async function enforceAutoStopForTerminalApplications(
  userId: Types.ObjectId,
): Promise<number> {
  const [terminalApps, terminalJobs] = await Promise.all([
    ApplicationModel.find({
      userId,
      applicationStatus: { $in: ["Rejected", "Withdrawn"] },
    })
      .select("_id applicationStatus")
      .lean(),
    JobModel.find({
      userId,
      applicationStatus: { $in: ["Rejected", "Withdrawn"] },
    })
      .select("_id applicationStatus")
      .lean(),
  ]);

  let stoppedCount = 0;

  for (const app of terminalApps) {
    const reason = isTerminalApplicationStatus(app.applicationStatus) ?? "Application Closed";
    const res = await FollowUpModel.updateMany(
      {
        userId,
        applicationId: app._id,
        followUpStatus: { $in: ["Scheduled", "Due", "Draft Ready"] },
      },
      {
        $set: {
          followUpStatus: "Stopped",
          stopReason: reason,
        },
      },
    );
    stoppedCount += res.modifiedCount;
  }

  for (const job of terminalJobs) {
    const reason = isTerminalApplicationStatus(job.applicationStatus) ?? "Application Closed";
    const res = await FollowUpModel.updateMany(
      {
        userId,
        jobId: job._id,
        followUpStatus: { $in: ["Scheduled", "Due", "Draft Ready"] },
      },
      {
        $set: {
          followUpStatus: "Stopped",
          stopReason: reason,
        },
      },
    );
    stoppedCount += res.modifiedCount;
  }

  if (stoppedCount > 0) {
    await recordAuditLog({
      actor: "System",
      action: "FOLLOWUPS_AUTO_STOPPED",
      resourceType: "followUp",
      resourceId: String(userId),
      outcome: "Allowed",
      metadata: { stoppedCount },
    });
  }

  return stoppedCount;
}

export async function refreshDueFollowUps(userId: Types.ObjectId): Promise<{
  stoppedCount: number;
  markedDueCount: number;
}> {
  const stoppedCount = await enforceAutoStopForTerminalApplications(userId);
  const todayIso = new Date().toISOString().slice(0, 10);

  const dueRes = await FollowUpModel.updateMany(
    {
      userId,
      followUpStatus: "Scheduled",
      nextFollowUpDate: { $lte: todayIso },
    },
    { $set: { followUpStatus: "Due" } },
  );

  return {
    stoppedCount,
    markedDueCount: dueRes.modifiedCount,
  };
}

export async function createFollowUpRecord(
  userId: Types.ObjectId,
  input: CreateFollowUpInput,
): Promise<FollowUpDto> {
  const app = await findOwnedApplication(userId, input.applicationId);
  const [job, contactByJob] = await Promise.all([
    JobModel.findOne({ _id: app.jobId, userId }).lean(),
    RecruiterContactModel.findOne({
      userId,
      associatedJobIds: { $in: [app.internalJobId, String(app.jobId)] },
    }).lean(),
  ]);

  const terminalReason =
    isTerminalApplicationStatus(app.applicationStatus) ??
    (job ? isTerminalApplicationStatus(job.applicationStatus) : null);

  if (terminalReason) {
    throw new AppError(
      409,
      "FOLLOW_UP_STOPPED",
      `Follow-up blocked: ${terminalReason}. Follow-ups do not run for Rejected or Withdrawn applications.`,
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const initialStatus = input.nextFollowUpDate <= todayIso ? "Due" : "Scheduled";
  const internalFollowUpId = await generateNextInternalFollowUpId();

  const recruiterName =
    contactByJob?.recruiterName && !/needs verification/i.test(contactByJob.recruiterName)
      ? contactByJob.recruiterName
      : "Hiring Team";

  const doc = await FollowUpModel.create({
    userId,
    internalFollowUpId,
    applicationId: app._id,
    internalApplicationId: app.internalApplicationId,
    jobId: app.jobId,
    internalJobId: app.internalJobId,
    companyName: app.companyName,
    jobTitle: app.jobTitle,
    recruiterContactId: contactByJob?._id ?? null,
    recruiterName,
    applicationDate: app.appliedAt ? app.appliedAt.toISOString().slice(0, 10) : todayIso,
    lastContactDate: todayIso,
    nextFollowUpDate: input.nextFollowUpDate,
    followUpMethod: input.followUpMethod,
    followUpStatus: initialStatus,
    notes: input.notes,
  });

  await recordAuditLog({
    actor: "User",
    action: "FOLLOWUP_CREATED",
    resourceType: "followUp",
    resourceId: internalFollowUpId,
    outcome: "Success",
    metadata: {
      internalApplicationId: app.internalApplicationId,
      nextFollowUpDate: input.nextFollowUpDate,
    },
  });

  return toFollowUpDto(doc);
}

export async function generateFollowUpDraft(
  userId: Types.ObjectId,
  idOrInternal: string,
  input: GenerateFollowUpDraftInput,
): Promise<FollowUpDto> {
  await enforceAutoStopForTerminalApplications(userId);

  const query = mongoose.Types.ObjectId.isValid(idOrInternal)
    ? { _id: idOrInternal, userId }
    : { internalFollowUpId: idOrInternal, userId };
  const followUp = await FollowUpModel.findOne(query);
  if (!followUp) {
    throw new AppError(404, "FOLLOWUP_NOT_FOUND", `Follow-up "${idOrInternal}" not found.`);
  }

  const [app, job, profile, resume] = await Promise.all([
    ApplicationModel.findOne({ _id: followUp.applicationId, userId }).lean(),
    JobModel.findOne({ _id: followUp.jobId, userId }).lean(),
    CandidateProfileModel.findOne({ userId }).lean(),
    ResumeModel.findOne({ userId, isActiveApproved: true, verificationStatus: "Approved" }).lean(),
  ]);

  const terminalReason =
    (app ? isTerminalApplicationStatus(app.applicationStatus) : null) ??
    (job ? isTerminalApplicationStatus(job.applicationStatus) : null);

  if (followUp.followUpStatus === "Stopped" || terminalReason) {
    if (followUp.followUpStatus !== "Stopped") {
      followUp.followUpStatus = "Stopped";
      followUp.stopReason = terminalReason ?? "Application Closed";
      await followUp.save();
    }
    throw new AppError(
      409,
      "FOLLOW_UP_STOPPED",
      `Follow-up automatically stopped (${followUp.stopReason}). Outreach drafts are disabled for closed roles.`,
    );
  }

  const candidateName =
    profile?.fullName?.trim() ||
    resume?.structuredData?.personalDetails?.fullName?.trim() ||
    "Candidate";
  const greetingName = followUp.recruiterName || "Hiring Team";
  const topSkills = resume
    ? [
        ...(resume.structuredData.skillsByCategory.languages ?? []),
        ...(resume.structuredData.skillsByCategory.frontend ?? []),
        ...(resume.structuredData.skillsByCategory.backend ?? []),
      ].slice(0, 4)
    : [];

  const angleLine = input.customAngle?.trim()
    ? input.customAngle.trim()
    : topSkills.length > 0
      ? `With my hands-on experience in ${topSkills.join(", ")}, I remain very enthusiastic about contributing to your engineering team.`
      : `I remain very interested in the opportunity to contribute to your team at ${followUp.companyName}.`;

  followUp.followUpDraft = [
    `Hello ${greetingName},`,
    "",
    `I hope you're having a great week. I wanted to kindly follow up on my application (${followUp.internalApplicationId}) for the ${followUp.jobTitle} role at ${followUp.companyName}${followUp.applicationDate ? ` submitted on ${followUp.applicationDate}` : ""}.`,
    "",
    angleLine,
    "",
    `Please let me know if there is any additional information I can share from my approved profile. Thank you for your time and consideration.`,
    "",
    `Best regards,`,
    candidateName,
  ].join("\n");

  followUp.followUpStatus = "Draft Ready";
  if (input.notes !== undefined) {
    followUp.notes = input.notes;
  }
  await followUp.save();

  await recordAuditLog({
    actor: "Orchestrator",
    action: "FOLLOWUP_DRAFT_GENERATED",
    resourceType: "followUp",
    resourceId: followUp.internalFollowUpId,
    outcome: "Success",
    metadata: { method: followUp.followUpMethod, neverAutoSent: true },
  });

  return toFollowUpDto(followUp);
}

export async function updateFollowUpRecord(
  userId: Types.ObjectId,
  idOrInternal: string,
  input: UpdateFollowUpInput,
): Promise<FollowUpDto> {
  const query = mongoose.Types.ObjectId.isValid(idOrInternal)
    ? { _id: idOrInternal, userId }
    : { internalFollowUpId: idOrInternal, userId };
  const doc = await FollowUpModel.findOne(query);
  if (!doc) {
    throw new AppError(404, "FOLLOWUP_NOT_FOUND", `Follow-up "${idOrInternal}" not found.`);
  }

  if (input.nextFollowUpDate !== undefined) doc.nextFollowUpDate = input.nextFollowUpDate;
  if (input.followUpMethod !== undefined) doc.followUpMethod = input.followUpMethod;
  if (input.followUpStatus !== undefined) doc.followUpStatus = input.followUpStatus;
  if (input.followUpDraft !== undefined) doc.followUpDraft = input.followUpDraft;
  if (input.recruiterResponse !== undefined) doc.recruiterResponse = input.recruiterResponse;
  if (input.notes !== undefined) doc.notes = input.notes;
  await doc.save();

  return toFollowUpDto(doc);
}

export async function deleteFollowUpRecord(
  userId: Types.ObjectId,
  idOrInternal: string,
): Promise<{ deletedId: string }> {
  const query = mongoose.Types.ObjectId.isValid(idOrInternal)
    ? { _id: idOrInternal, userId }
    : { internalFollowUpId: idOrInternal, userId };
  const deleted = await FollowUpModel.findOneAndDelete(query);
  if (!deleted) {
    throw new AppError(404, "FOLLOWUP_NOT_FOUND", `Follow-up "${idOrInternal}" not found.`);
  }
  return { deletedId: String(deleted._id) };
}

export async function buildDailySummary(userId: Types.ObjectId): Promise<DailySummaryDto> {
  await refreshDueFollowUps(userId);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  const [
    totalJobs,
    newJobsLast24h,
    applicationsReadyForReview,
    applicationsSubmitted,
    interviewsScheduled,
    followUpsDue,
    followUpsStopped,
    sheetsConflicts,
  ] = await Promise.all([
    JobModel.countDocuments({ userId }),
    JobModel.countDocuments({ userId, createdAt: { $gte: since } }),
    ApplicationModel.countDocuments({
      userId,
      applicationStatus: { $in: ["Ready for Review", "Needs Clarification"] },
    }),
    ApplicationModel.countDocuments({
      userId,
      applicationStatus: { $in: ["Applied", "Interview Scheduled", "Offer Received"] },
    }),
    InterviewModel.countDocuments({ userId, interviewStatus: "Scheduled" }),
    FollowUpModel.countDocuments({ userId, followUpStatus: { $in: ["Due", "Draft Ready"] } }),
    FollowUpModel.countDocuments({ userId, followUpStatus: "Stopped" }),
    SpreadsheetSyncRecordModel.countDocuments({ userId, syncStatus: "Conflict" }),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    totalJobs,
    newJobsLast24h,
    applicationsReadyForReview,
    applicationsSubmitted,
    interviewsScheduled,
    followUpsDue,
    followUpsStopped,
    sheetsConflicts,
  };
}
