import { Type } from "@google/genai";
import mongoose, { type Types } from "mongoose";
import {
  aiMatchNarrativeSchema,
  INTERNAL_MATCH_SCORE_DISCLAIMER,
  preferencesInputSchema,
  type BatchEvaluateSummary,
  type JobMatchDto,
  type JobMatchSummary,
  type MandatoryCheck,
  type MatchClassification,
  type MatchComponentDetail,
  type RelevantProjectMatch,
} from "@careerpilot/shared";
import { aiService } from "../../integrations/ai/aiExecutor.js";
import {
  getJobMatchInsightsPrompt,
  sanitizeUntrustedText,
  wrapUntrustedJobText,
} from "../../integrations/ai/promptManager.js";
import {
  CandidateProfileModel,
  type CandidateProfileDocument,
} from "../../models/CandidateProfile.js";
import { JobModel, type JobDocument } from "../../models/Job.js";
import { JobMatchModel, type JobMatchDocument } from "../../models/JobMatch.js";
import { PreferencesModel, type PreferencesDocument } from "../../models/Preferences.js";
import { ResumeModel, type ResumeDocument } from "../../models/Resume.js";
import { AppError } from "../../utils/AppError.js";
import { logger } from "../../utils/logger.js";
import { detectSkillsFromText } from "../discovery/jobNormalizer.js";

const SKILL_ALIAS_MAP: Record<string, string> = {
  ts: "typescript",
  typescript: "typescript",
  js: "javascript",
  javascript: "javascript",
  ecmascript: "javascript",
  node: "nodejs",
  nodejs: "nodejs",
  "node.js": "nodejs",
  react: "react",
  reactjs: "react",
  "react.js": "react",
  next: "nextjs",
  nextjs: "nextjs",
  "next.js": "nextjs",
  vue: "vue",
  vuejs: "vue",
  "vue.js": "vue",
  angular: "angular",
  angularjs: "angular",
  express: "express",
  expressjs: "express",
  "express.js": "express",
  nest: "nestjs",
  nestjs: "nestjs",
  tailwind: "tailwindcss",
  tailwindcss: "tailwindcss",
  "tailwind css": "tailwindcss",
  postgres: "postgresql",
  postgresql: "postgresql",
  mongo: "mongodb",
  mongodb: "mongodb",
  k8s: "kubernetes",
  kubernetes: "kubernetes",
  aws: "aws",
  "amazon web services": "aws",
  gcp: "gcp",
  "google cloud": "gcp",
  "google cloud platform": "gcp",
  azure: "azure",
  "ci/cd": "cicd",
  cicd: "cicd",
  rest: "rest",
  "rest api": "rest",
  restful: "rest",
  "c#": "csharp",
  csharp: "csharp",
  dotnet: "dotnet",
  ".net": "dotnet",
  "spring boot": "springboot",
  springboot: "springboot",
  graphql: "graphql",
};

const ROLE_STOP_WORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "of",
  "in",
  "at",
  "to",
  "a",
  "an",
  "or",
  "senior",
  "jr",
  "junior",
  "mid",
  "level",
  "i",
  "ii",
  "iii",
]);

export function normalizeSkillKey(skill: string): string {
  const cleaned = skill.trim().toLowerCase().replace(/\s+/g, " ");
  if (SKILL_ALIAS_MAP[cleaned]) {
    return SKILL_ALIAS_MAP[cleaned];
  }
  const compact = cleaned.replace(/[.\-_/]/g, "");
  return SKILL_ALIAS_MAP[compact] ?? cleaned;
}

function collectCandidateSkillCatalog(
  resume: ResumeDocument,
  profile: CandidateProfileDocument | null,
): {
  allSkillKeys: Set<string>;
  displayByKey: Map<string, string>;
} {
  const allSkillKeys = new Set<string>();
  const displayByKey = new Map<string, string>();

  const register = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const key = normalizeSkillKey(trimmed);
    allSkillKeys.add(key);
    if (!displayByKey.has(key)) {
      displayByKey.set(key, trimmed);
    }
  };

  const addSkillBuckets = (buckets?: {
    languages?: string[];
    frontend?: string[];
    backend?: string[];
    database?: string[];
    tools?: string[];
    security?: string[];
    deployment?: string[];
    other?: string[];
  }) => {
    if (!buckets) return;
    for (const list of [
      buckets.languages,
      buckets.frontend,
      buckets.backend,
      buckets.database,
      buckets.tools,
      buckets.security,
      buckets.deployment,
      buckets.other,
    ]) {
      for (const item of list ?? []) {
        register(item);
      }
    }
  };

  addSkillBuckets(resume.structuredData?.skillsByCategory);
  addSkillBuckets(profile?.skills);

  for (const project of resume.structuredData?.projectsAndAchievements ?? []) {
    for (const tech of project.technologies ?? []) {
      register(tech);
    }
  }

  return { allSkillKeys, displayByKey };
}

function extractJobSkillLists(job: JobDocument): {
  required: string[];
  preferred: string[];
} {
  const reqSeen = new Map<string, string>();
  const prefSeen = new Map<string, string>();

  for (const skill of job.requiredSkills ?? []) {
    const cleaned = skill.trim();
    if (!cleaned) continue;
    const key = normalizeSkillKey(cleaned);
    if (!reqSeen.has(key)) reqSeen.set(key, cleaned);
  }

  // Supplement from job title / description if explicit requiredSkills are sparse
  const detectedFromText = detectSkillsFromText(
    `${job.jobTitle}\n${job.jobDescription ?? ""}\n${(job.jobResponsibilities ?? []).join("\n")}`,
  );
  for (const skill of detectedFromText) {
    const key = normalizeSkillKey(skill);
    if (!reqSeen.has(key)) {
      reqSeen.set(key, skill);
    }
  }

  for (const skill of job.preferredSkills ?? []) {
    const cleaned = skill.trim();
    if (!cleaned) continue;
    const key = normalizeSkillKey(cleaned);
    if (!reqSeen.has(key) && !prefSeen.has(key)) {
      prefSeen.set(key, cleaned);
    }
  }

  return {
    required: Array.from(reqSeen.values()),
    preferred: Array.from(prefSeen.values()),
  };
}

function tokenizePhrase(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9+#./\s-]/g, " ")
    .split(/[\s/\-_]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !ROLE_STOP_WORDS.has(t));
  return new Set(tokens);
}

function isNeutralLocation(value: string | null | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim().toLowerCase();
  return trimmed === "" || trimmed === "not disclosed" || trimmed === "not available";
}

function locationsOverlap(a: string, b: string): boolean {
  const left = a.trim().toLowerCase();
  const right = b.trim().toLowerCase();
  if (!left || !right) return false;
  if (left.includes(right) || right.includes(left)) return true;

  const leftPrimary = left.split(",")[0]?.trim() ?? "";
  const rightPrimary = right.split(",")[0]?.trim() ?? "";
  return Boolean(
    leftPrimary &&
    rightPrimary &&
    (leftPrimary.includes(rightPrimary) || rightPrimary.includes(leftPrimary)),
  );
}

function findRelevantProjects(
  resume: ResumeDocument,
  jobSkillKeys: Set<string>,
): RelevantProjectMatch[] {
  const matches: RelevantProjectMatch[] = [];
  for (const project of resume.structuredData?.projectsAndAchievements ?? []) {
    if (!project.name?.trim()) continue;
    const projectMatched: string[] = [];
    const seen = new Set<string>();

    for (const tech of project.technologies ?? []) {
      const key = normalizeSkillKey(tech);
      if (jobSkillKeys.has(key) && !seen.has(key)) {
        seen.add(key);
        projectMatched.push(tech.trim());
      }
    }

    if (projectMatched.length > 0) {
      matches.push({
        name: project.name.trim(),
        matchedSkills: projectMatched,
        reason: `Demonstrates ${projectMatched.join(", ")} in ${project.roleOrContext?.trim() || "project work"} (separate from paid employment).`,
      });
    }
  }
  return matches.slice(0, 6);
}

export function toJobMatchDto(doc: JobMatchDocument): JobMatchDto {
  return {
    _id: String(doc._id),
    jobId: String(doc.jobId),
    internalJobId: doc.internalJobId,
    resumeId: String(doc.resumeId),
    resumeVersionLabel: doc.resumeVersionLabel,
    overallScore: doc.overallScore ?? null,
    classification: doc.classification,
    weightsUsed: doc.weightsUsed,
    scoreBreakdown: doc.scoreBreakdown,
    componentDetails: doc.componentDetails,
    matchedSkills: doc.matchedSkills,
    missingSkills: doc.missingSkills,
    relevantProjects: doc.relevantProjects,
    mandatoryChecks: doc.mandatoryChecks,
    experienceGaps: doc.experienceGaps,
    salaryConcerns: doc.salaryConcerns,
    eligibilityConcerns: doc.eligibilityConcerns,
    profileStrengths: doc.profileStrengths,
    reasonsToApply: doc.reasonsToApply,
    reasonsToSkip: doc.reasonsToSkip,
    neutralUnknownFields: doc.neutralUnknownFields,
    evaluationMode: doc.evaluationMode,
    disclaimer: INTERNAL_MATCH_SCORE_DISCLAIMER,
    evaluatedAt: doc.evaluatedAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function toJobMatchSummary(doc: JobMatchDocument): JobMatchSummary {
  return {
    overallScore: doc.overallScore ?? null,
    classification: doc.classification,
    matchedSkills: doc.matchedSkills,
    missingSkills: doc.missingSkills,
    eligibilityConcerns: doc.eligibilityConcerns,
    resumeVersionLabel: doc.resumeVersionLabel,
    evaluatedAt: doc.evaluatedAt.toISOString(),
  };
}

interface ApprovedMatchingContext {
  resume: ResumeDocument;
  profile: CandidateProfileDocument | null;
  preferences: Pick<
    PreferencesDocument,
    | "preferredRoles"
    | "preferredLocations"
    | "workModes"
    | "relocationWilling"
    | "employmentTypes"
    | "preferredCompanies"
    | "excludedCompanies"
    | "minimumMatchingScore"
    | "maxJobsDaily"
    | "matchingWeights"
    | "permissions"
  >;
}

export async function loadApprovedMatchingContext(
  userId: Types.ObjectId,
): Promise<ApprovedMatchingContext> {
  const [resume, profile, prefsDoc] = await Promise.all([
    ResumeModel.findOne({ userId, isActiveApproved: true, verificationStatus: "Approved" }),
    CandidateProfileModel.findOne({ userId }),
    PreferencesModel.findOne({ userId }),
  ]);

  if (!resume) {
    throw new AppError(
      400,
      "NO_ACTIVE_APPROVED_RESUME",
      "An active, approved resume is required before evaluating job matches. Approve and activate a resume in Resume Manager first.",
    );
  }

  const defaults = preferencesInputSchema.parse({});
  const preferences = prefsDoc ?? defaults;

  if (!preferences.permissions.readAnalyze) {
    throw new AppError(
      403,
      "PERMISSION_DENIED",
      "Job analysis is disabled in permissions (readAnalyze=false).",
    );
  }

  return { resume, profile, preferences };
}

export interface DeterministicMatchCalculation {
  overallScore: number | null;
  classification: MatchClassification;
  weightsUsed: {
    skills: number;
    experience: number;
    location: number;
    role: number;
    salary: number;
  };
  scoreBreakdown: {
    skills: number | null;
    experience: number | null;
    location: number | null;
    role: number | null;
    salary: number | null;
  };
  componentDetails: MatchComponentDetail[];
  matchedSkills: string[];
  missingSkills: string[];
  relevantProjects: RelevantProjectMatch[];
  mandatoryChecks: MandatoryCheck[];
  experienceGaps: string[];
  salaryConcerns: string[];
  eligibilityConcerns: string[];
  profileStrengths: string[];
  reasonsToApply: string[];
  reasonsToSkip: string[];
  neutralUnknownFields: string[];
}

export function computeDeterministicJobMatch(
  job: JobDocument,
  ctx: ApprovedMatchingContext,
): DeterministicMatchCalculation {
  const weights = ctx.preferences.matchingWeights;
  const { allSkillKeys } = collectCandidateSkillCatalog(ctx.resume, ctx.profile);
  const { required: jobReqSkills, preferred: jobPrefSkills } = extractJobSkillLists(job);

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  const mandatoryChecks: MandatoryCheck[] = [];
  const experienceGaps: string[] = [];
  const salaryConcerns: string[] = [];
  const eligibilityConcerns: string[] = [];
  const neutralUnknownFields: string[] = [];
  const componentDetails: MatchComponentDetail[] = [];

  // Mandatory Check 1: Job Availability
  if (job.jobAvailability === "Closed" || job.jobAvailability === "Expired") {
    mandatoryChecks.push({
      criterion: "Vacancy Availability",
      status: "failed",
      detail: `Posting availability is marked "${job.jobAvailability}".`,
    });
    eligibilityConcerns.push(`Job posting is ${job.jobAvailability}.`);
  } else if (job.jobAvailability === "Needs Verification") {
    mandatoryChecks.push({
      criterion: "Vacancy Availability",
      status: "unknown",
      detail: "Job availability has not been verified yet.",
    });
  } else {
    mandatoryChecks.push({
      criterion: "Vacancy Availability",
      status: "passed",
      detail: "Job posting is marked Active.",
    });
  }

  // Mandatory Check 2: Excluded Companies
  const normalizedJobCompany = job.companyName.trim().toLowerCase();
  const isExcludedCompany = (ctx.preferences.excludedCompanies ?? []).some(
    (item) => item.trim().toLowerCase() === normalizedJobCompany,
  );
  if (isExcludedCompany) {
    mandatoryChecks.push({
      criterion: "Excluded Companies",
      status: "failed",
      detail: `${job.companyName} is listed in your excluded companies preference.`,
    });
    eligibilityConcerns.push(`${job.companyName} is on your excluded companies list.`);
  } else {
    mandatoryChecks.push({
      criterion: "Excluded Companies",
      status: "passed",
      detail: `${job.companyName} is not excluded.`,
    });
  }

  // 1. Technical Skills (default 40%)
  const allJobSkillKeys = new Set<string>();
  let reqMatchedCount = 0;
  let prefMatchedCount = 0;

  for (const s of jobReqSkills) {
    const key = normalizeSkillKey(s);
    allJobSkillKeys.add(key);
    if (allSkillKeys.has(key)) {
      matchedSkills.push(s);
      reqMatchedCount += 1;
    } else {
      missingSkills.push(s);
    }
  }

  for (const s of jobPrefSkills) {
    const key = normalizeSkillKey(s);
    allJobSkillKeys.add(key);
    if (allSkillKeys.has(key)) {
      matchedSkills.push(s);
      prefMatchedCount += 1;
    } else {
      missingSkills.push(s);
    }
  }

  let skillsScore: number | null = null;
  if (jobReqSkills.length === 0 && jobPrefSkills.length === 0) {
    neutralUnknownFields.push("Technical Skills (Not explicitly detected in job posting)");
    componentDetails.push({
      key: "skills",
      label: "Technical Skills",
      weight: weights.skills,
      score: null,
      status: "neutral_unknown",
      reason: "No explicit technical skills were listed in the job posting; treated neutrally.",
    });
  } else {
    const reqRatio = jobReqSkills.length > 0 ? reqMatchedCount / jobReqSkills.length : 1;
    const prefRatio = jobPrefSkills.length > 0 ? prefMatchedCount / jobPrefSkills.length : reqRatio;
    skillsScore =
      jobPrefSkills.length > 0 && jobReqSkills.length > 0
        ? Math.round((reqRatio * 0.85 + prefRatio * 0.15) * 100)
        : Math.round((jobReqSkills.length > 0 ? reqRatio : prefRatio) * 100);

    componentDetails.push({
      key: "skills",
      label: "Technical Skills",
      weight: weights.skills,
      score: skillsScore,
      status: "scored",
      reason: `Matched ${matchedSkills.length} of ${jobReqSkills.length + jobPrefSkills.length} detected job skills (${missingSkills.length} missing).`,
    });
  }

  // 2. Professional Experience (default 25%) — strictly verified years, never projects
  const candidateYears = ctx.profile?.totalProfessionalExperienceYears ?? null;
  let experienceScore: number | null = null;

  if (job.minExperienceYears === null && job.maxExperienceYears === null) {
    neutralUnknownFields.push("Required Experience (Not Disclosed — treated neutrally)");
    componentDetails.push({
      key: "experience",
      label: "Professional Experience",
      weight: weights.experience,
      score: null,
      status: "neutral_unknown",
      reason: "Required professional experience is Not Disclosed; no penalty applied.",
    });
  } else if (candidateYears === null) {
    neutralUnknownFields.push("Candidate Total Professional Experience (Profile not completed)");
    mandatoryChecks.push({
      criterion: "Professional Experience",
      status: "unknown",
      detail: `Job asks for ${job.requiredExperienceDisplay}, but verified Candidate Profile years are not set.`,
    });
    componentDetails.push({
      key: "experience",
      label: "Professional Experience",
      weight: weights.experience,
      score: null,
      status: "neutral_unknown",
      reason:
        "Candidate profile experience years not filled yet; complete Candidate Profile to score accurately.",
    });
  } else {
    const reqMin = job.minExperienceYears ?? job.maxExperienceYears ?? 0;
    if (reqMin === 0 || candidateYears >= reqMin) {
      if (job.maxExperienceYears !== null && candidateYears > job.maxExperienceYears + 4) {
        experienceScore = 85;
        componentDetails.push({
          key: "experience",
          label: "Professional Experience",
          weight: weights.experience,
          score: experienceScore,
          status: "scored",
          reason: `Verified experience (${candidateYears} yrs) exceeds stated range (${job.requiredExperienceDisplay}).`,
        });
      } else {
        experienceScore = 100;
        componentDetails.push({
          key: "experience",
          label: "Professional Experience",
          weight: weights.experience,
          score: experienceScore,
          status: "scored",
          reason: `Verified professional experience (${candidateYears} yrs) meets requirement (${job.requiredExperienceDisplay}).`,
        });
      }
      mandatoryChecks.push({
        criterion: "Professional Experience",
        status: "passed",
        detail: `${candidateYears} yrs meets ${job.requiredExperienceDisplay}.`,
      });
    } else {
      const gap = Number((reqMin - candidateYears).toFixed(1));
      experienceScore = Math.max(0, Math.round((candidateYears / reqMin) * 100));
      const gapMsg = `Role asks for ${reqMin}+ yrs; verified professional experience is ${candidateYears} yrs (gap: ${gap} yrs).`;
      experienceGaps.push(gapMsg);

      const hardShortfall = gap >= 2 || (reqMin >= 2 && candidateYears === 0);
      if (hardShortfall) {
        eligibilityConcerns.push(gapMsg);
        mandatoryChecks.push({
          criterion: "Professional Experience",
          status: "failed",
          detail: gapMsg,
        });
      } else {
        mandatoryChecks.push({
          criterion: "Professional Experience",
          status: "unknown",
          detail: `${gapMsg} Close to minimum threshold.`,
        });
      }

      componentDetails.push({
        key: "experience",
        label: "Professional Experience",
        weight: weights.experience,
        score: experienceScore,
        status: hardShortfall ? "failed_mandatory" : "scored",
        reason: gapMsg,
      });
    }
  }

  // 3. Location Compatibility (default 15%)
  let locationScore: number | null = null;
  const locationUnknown = isNeutralLocation(job.jobLocation) && job.workMode === "Not Disclosed";

  if (locationUnknown) {
    neutralUnknownFields.push("Location & Work Mode (Not Disclosed — treated neutrally)");
    componentDetails.push({
      key: "location",
      label: "Location & Work Mode",
      weight: weights.location,
      score: null,
      status: "neutral_unknown",
      reason: "Job location and work mode are Not Disclosed; treated neutrally.",
    });
  } else {
    const preferredLocs = ctx.preferences.preferredLocations ?? [];
    const candidateLoc = ctx.profile?.currentLocation ?? "";
    const workModeCompatible =
      job.workMode === "Not Disclosed" || ctx.preferences.workModes.includes(job.workMode);

    const locMatchesPreferred =
      !isNeutralLocation(job.jobLocation) &&
      (preferredLocs.some((loc) => locationsOverlap(job.jobLocation, loc)) ||
        (candidateLoc !== "" && locationsOverlap(job.jobLocation, candidateLoc)));

    if (job.workMode === "Remote") {
      locationScore = workModeCompatible ? 100 : 75;
      componentDetails.push({
        key: "location",
        label: "Location & Work Mode",
        weight: weights.location,
        score: locationScore,
        status: "scored",
        reason: workModeCompatible
          ? "Remote role aligns with preferred Remote work mode."
          : "Role is Remote, though Remote is not currently selected in preferred work modes.",
      });
    } else if (locMatchesPreferred) {
      locationScore = workModeCompatible ? 100 : 80;
      componentDetails.push({
        key: "location",
        label: "Location & Work Mode",
        weight: weights.location,
        score: locationScore,
        status: "scored",
        reason: `Location (${job.jobLocation}) aligns with your location preferences.`,
      });
    } else if (isNeutralLocation(job.jobLocation)) {
      locationScore = workModeCompatible ? 85 : 50;
      componentDetails.push({
        key: "location",
        label: "Location & Work Mode",
        weight: weights.location,
        score: locationScore,
        status: "scored",
        reason: `Work mode is ${job.workMode}; city/region is Not Disclosed.`,
      });
    } else if (ctx.preferences.relocationWilling) {
      locationScore = workModeCompatible ? 75 : 55;
      componentDetails.push({
        key: "location",
        label: "Location & Work Mode",
        weight: weights.location,
        score: locationScore,
        status: "scored",
        reason: `Location (${job.jobLocation}) differs from preferred cities, covered via relocation willingness.`,
      });
    } else {
      locationScore = job.workMode === "Onsite" ? 20 : 40;
      const concern = `Location (${job.jobLocation}, ${job.workMode}) is outside preferred locations with relocation disabled.`;
      eligibilityConcerns.push(concern);
      componentDetails.push({
        key: "location",
        label: "Location & Work Mode",
        weight: weights.location,
        score: locationScore,
        status: "scored",
        reason: concern,
      });
    }
  }

  // 4. Job Role Relevance (default 10%)
  let roleScore: number | null = null;
  const targetRolePhrases = [
    ...(ctx.preferences.preferredRoles ?? []),
    ctx.resume.structuredData?.personalDetails?.headline ?? "",
  ]
    .map((r) => r.trim())
    .filter(Boolean);

  if (targetRolePhrases.length === 0) {
    neutralUnknownFields.push(
      "Preferred Roles / Resume Headline (Not configured — treated neutrally)",
    );
    componentDetails.push({
      key: "role",
      label: "Job Role Relevance",
      weight: weights.role,
      score: null,
      status: "neutral_unknown",
      reason: "Preferred roles and resume headline are not configured; treated neutrally.",
    });
  } else {
    const titleLower = job.jobTitle.toLowerCase();
    const titleTokens = tokenizePhrase(job.jobTitle);
    let bestRoleScore = 0;

    for (const target of targetRolePhrases) {
      const targetLower = target.toLowerCase();
      if (titleLower.includes(targetLower) || targetLower.includes(titleLower)) {
        bestRoleScore = 100;
        break;
      }
      const targetTokens = tokenizePhrase(target);
      if (targetTokens.size === 0 || titleTokens.size === 0) continue;
      let shared = 0;
      for (const tok of targetTokens) {
        if (titleTokens.has(tok)) shared += 1;
      }
      const overlapRatio = shared / Math.min(targetTokens.size, titleTokens.size);
      const candidateScore = Math.round(overlapRatio * 100);
      if (candidateScore > bestRoleScore) {
        bestRoleScore = candidateScore;
      }
    }

    if (
      job.employmentType !== "Not Disclosed" &&
      ctx.preferences.employmentTypes.length > 0 &&
      !ctx.preferences.employmentTypes.includes(job.employmentType)
    ) {
      bestRoleScore = Math.max(0, bestRoleScore - 25);
      eligibilityConcerns.push(
        `Employment type (${job.employmentType}) is outside preferred types (${ctx.preferences.employmentTypes.join(", ")}).`,
      );
    }

    roleScore = Math.max(20, bestRoleScore);
    componentDetails.push({
      key: "role",
      label: "Job Role Relevance",
      weight: weights.role,
      score: roleScore,
      status: "scored",
      reason: `Compared "${job.jobTitle}" against target roles (${targetRolePhrases.slice(0, 3).join(", ")}).`,
    });
  }

  // 5. Salary Compatibility (default 10%)
  let salaryScore: number | null = null;
  const expectedAmount = ctx.profile?.expectedCtc?.amount ?? null;
  const expectedCurrency = (ctx.profile?.expectedCtc?.currency ?? "").trim().toUpperCase();
  const jobCurrency = (job.salaryCurrency ?? "").trim().toUpperCase();

  if (
    (job.minSalary === null && job.maxSalary === null) ||
    job.salaryDisplay.trim().toLowerCase() === "not disclosed"
  ) {
    neutralUnknownFields.push("Salary Range (Not Disclosed — treated neutrally)");
    componentDetails.push({
      key: "salary",
      label: "Salary Compatibility",
      weight: weights.salary,
      score: null,
      status: "neutral_unknown",
      reason: "Job salary is Not Disclosed; treated neutrally without penalty.",
    });
  } else if (expectedAmount === null || expectedAmount <= 0) {
    neutralUnknownFields.push("Candidate Expected CTC (Not set in Profile — treated neutrally)");
    componentDetails.push({
      key: "salary",
      label: "Salary Compatibility",
      weight: weights.salary,
      score: null,
      status: "neutral_unknown",
      reason: "Candidate Expected CTC is not configured; salary treated neutrally.",
    });
  } else if (
    jobCurrency &&
    jobCurrency !== "NOT DISCLOSED" &&
    expectedCurrency &&
    jobCurrency !== expectedCurrency
  ) {
    neutralUnknownFields.push(
      `Salary Currency (${job.salaryCurrency} vs expected ${ctx.profile?.expectedCtc?.currency ?? "INR"})`,
    );
    salaryConcerns.push(
      `Job salary currency (${job.salaryCurrency}) differs from expected CTC currency (${ctx.profile?.expectedCtc?.currency}).`,
    );
    componentDetails.push({
      key: "salary",
      label: "Salary Compatibility",
      weight: weights.salary,
      score: null,
      status: "neutral_unknown",
      reason: `Currency mismatch (${job.salaryCurrency} vs ${ctx.profile?.expectedCtc?.currency}); treated neutrally without false comparison.`,
    });
  } else {
    const jobCeiling = job.maxSalary ?? job.minSalary ?? 0;
    if (jobCeiling >= expectedAmount) {
      salaryScore = 100;
      componentDetails.push({
        key: "salary",
        label: "Salary Compatibility",
        weight: weights.salary,
        score: 100,
        status: "scored",
        reason: `Disclosed salary (${job.salaryDisplay}) meets or exceeds expected CTC (${ctx.profile?.expectedCtc?.display}).`,
      });
    } else if (jobCeiling >= expectedAmount * 0.85) {
      salaryScore = 75;
      const concern = `Upper disclosed salary (${job.salaryDisplay}) is slightly below expected CTC (${ctx.profile?.expectedCtc?.display}).`;
      salaryConcerns.push(concern);
      componentDetails.push({
        key: "salary",
        label: "Salary Compatibility",
        weight: weights.salary,
        score: 75,
        status: "scored",
        reason: concern,
      });
    } else {
      salaryScore = Math.max(15, Math.round((jobCeiling / expectedAmount) * 100));
      const concern = `Disclosed salary (${job.salaryDisplay}) is below expected CTC (${ctx.profile?.expectedCtc?.display}).`;
      salaryConcerns.push(concern);
      eligibilityConcerns.push(concern);
      componentDetails.push({
        key: "salary",
        label: "Salary Compatibility",
        weight: weights.salary,
        score: salaryScore,
        status: "scored",
        reason: concern,
      });
    }
  }

  // Compute normalized weighted score across scorable (non-null) dimensions only
  const pairs: Array<{ weight: number; score: number | null }> = [
    { weight: weights.skills, score: skillsScore },
    { weight: weights.experience, score: experienceScore },
    { weight: weights.location, score: locationScore },
    { weight: weights.role, score: roleScore },
    { weight: weights.salary, score: salaryScore },
  ];

  let knownWeight = 0;
  let weightedSum = 0;
  for (const pair of pairs) {
    if (pair.score !== null && pair.weight > 0) {
      knownWeight += pair.weight;
      weightedSum += pair.weight * pair.score;
    }
  }

  const hasFailedMandatory = mandatoryChecks.some((c) => c.status === "failed");
  let overallScore: number | null = null;
  let classification: MatchClassification;

  if (knownWeight >= 35) {
    overallScore = Math.max(0, Math.min(100, Math.round(weightedSum / knownWeight)));
  }

  if (hasFailedMandatory) {
    classification = "Mandatory Requirement Not Met";
  } else if (overallScore === null) {
    classification = "Needs More Information";
  } else if (overallScore >= 80) {
    classification = "Strong Match";
  } else if (overallScore >= 60) {
    classification = "Moderate Match";
  } else {
    classification = "Low Match";
  }

  const relevantProjects = findRelevantProjects(ctx.resume, allJobSkillKeys);

  // Build deterministic explanations
  const profileStrengths: string[] = [];
  if (matchedSkills.length > 0) {
    profileStrengths.push(
      `Direct skill overlap on ${matchedSkills.slice(0, 6).join(", ")}${matchedSkills.length > 6 ? ` (+${matchedSkills.length - 6} more)` : ""}.`,
    );
  }
  if (relevantProjects.length > 0) {
    profileStrengths.push(
      `${relevantProjects.length} relevant project(s) reinforce required technologies (${relevantProjects.map((p) => p.name).join(", ")}).`,
    );
  }
  if (experienceScore !== null && experienceScore >= 90 && candidateYears !== null) {
    profileStrengths.push(
      `Verified professional experience (${candidateYears} yrs) satisfies ${job.requiredExperienceDisplay}.`,
    );
  }

  const reasonsToApply: string[] = [];
  if (overallScore !== null && overallScore >= ctx.preferences.minimumMatchingScore) {
    reasonsToApply.push(
      `Meets your configured minimum matching threshold (${overallScore} >= ${ctx.preferences.minimumMatchingScore}).`,
    );
  }
  if (
    (ctx.preferences.preferredCompanies ?? []).some(
      (c) => c.trim().toLowerCase() === normalizedJobCompany,
    )
  ) {
    reasonsToApply.push(`${job.companyName} is in your preferred companies list.`);
  }
  if (locationScore !== null && locationScore >= 85) {
    reasonsToApply.push(`Strong location/work-mode fit (${job.jobLocation}, ${job.workMode}).`);
  }
  if (reasonsToApply.length === 0 && matchedSkills.length > 0) {
    reasonsToApply.push(`Verified overlap with ${matchedSkills.slice(0, 4).join(", ")}.`);
  }

  const reasonsToSkip: string[] = [];
  for (const check of mandatoryChecks) {
    if (check.status === "failed") {
      reasonsToSkip.push(`${check.criterion}: ${check.detail}`);
    }
  }
  if (missingSkills.length > 0) {
    reasonsToSkip.push(
      `Missing listed skills from verified profile/resume: ${missingSkills.slice(0, 5).join(", ")}${missingSkills.length > 5 ? ` (+${missingSkills.length - 5} more)` : ""}.`,
    );
  }
  for (const gap of experienceGaps) {
    reasonsToSkip.push(gap);
  }
  for (const concern of salaryConcerns) {
    reasonsToSkip.push(concern);
  }

  return {
    overallScore,
    classification,
    weightsUsed: {
      skills: weights.skills,
      experience: weights.experience,
      location: weights.location,
      role: weights.role,
      salary: weights.salary,
    },
    scoreBreakdown: {
      skills: skillsScore,
      experience: experienceScore,
      location: locationScore,
      role: roleScore,
      salary: salaryScore,
    },
    componentDetails,
    matchedSkills,
    missingSkills,
    relevantProjects,
    mandatoryChecks,
    experienceGaps,
    salaryConcerns,
    eligibilityConcerns,
    profileStrengths,
    reasonsToApply,
    reasonsToSkip,
    neutralUnknownFields,
  };
}

async function maybeEnrichWithAiInsights(
  job: JobDocument,
  ctx: ApprovedMatchingContext,
  calc: DeterministicMatchCalculation,
): Promise<{
  profileStrengths: string[];
  reasonsToApply: string[];
  reasonsToSkip: string[];
  enriched: boolean;
}> {
  if (!aiService.getStatus().ready) {
    return {
      profileStrengths: calc.profileStrengths,
      reasonsToApply: calc.reasonsToApply,
      reasonsToSkip: calc.reasonsToSkip,
      enriched: false,
    };
  }

  try {
    const prompt = getJobMatchInsightsPrompt();
    const safeDesc = sanitizeUntrustedText(
      (job.jobDescription || job.jobTitle).slice(0, 8000),
      8500,
    );
    const wrapped = wrapUntrustedJobText(safeDesc);

    const candidateSummaryPayload = JSON.stringify({
      resumeVersionLabel: ctx.resume.versionLabel,
      verifiedProfessionalExperienceYears: ctx.profile?.totalProfessionalExperienceYears ?? null,
      matchedSkills: calc.matchedSkills,
      missingSkills: calc.missingSkills,
      relevantProjects: calc.relevantProjects,
      overallScore: calc.overallScore,
      classification: calc.classification,
      experienceGaps: calc.experienceGaps,
      salaryConcerns: calc.salaryConcerns,
      neutralUnknownFields: calc.neutralUnknownFields,
    });

    const result = await aiService.executeStructured({
      operationName: "job_match_insights",
      promptVersion: prompt.version,
      systemInstruction: prompt.systemInstruction,
      contents: [
        "VERIFIED CANDIDATE & DETERMINISTIC MATCH SUMMARY:",
        candidateSummaryPayload,
        "",
        wrapped.wrappedContent,
      ].join("\n"),
      schema: aiMatchNarrativeSchema,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          profileStrengths: { type: Type.ARRAY, items: { type: Type.STRING } },
          reasonsToApply: { type: Type.ARRAY, items: { type: Type.STRING } },
          reasonsToSkip: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["profileStrengths", "reasonsToApply", "reasonsToSkip"],
      },
      temperature: 0.1,
    });

    return {
      profileStrengths:
        result.data.profileStrengths.length > 0
          ? result.data.profileStrengths
          : calc.profileStrengths,
      reasonsToApply:
        result.data.reasonsToApply.length > 0 ? result.data.reasonsToApply : calc.reasonsToApply,
      reasonsToSkip:
        result.data.reasonsToSkip.length > 0 ? result.data.reasonsToSkip : calc.reasonsToSkip,
      enriched: true,
    };
  } catch (err) {
    logger.warn("AI job match narrative fallback to deterministic output", {
      internalJobId: job.internalJobId,
      reason: err instanceof Error ? err.message : "unknown",
    });
    return {
      profileStrengths: calc.profileStrengths,
      reasonsToApply: calc.reasonsToApply,
      reasonsToSkip: calc.reasonsToSkip,
      enriched: false,
    };
  }
}

export async function findOwnedJobByIdOrInternal(
  userId: Types.ObjectId,
  jobIdOrInternalId: string,
): Promise<JobDocument> {
  const isObjectId = mongoose.Types.ObjectId.isValid(jobIdOrInternalId);
  const job = await JobModel.findOne(
    isObjectId ? { _id: jobIdOrInternalId } : { internalJobId: jobIdOrInternalId },
  );
  if (!job) {
    throw new AppError(404, "JOB_NOT_FOUND", "Job record not found.");
  }
  if (String(job.userId) !== String(userId)) {
    throw new AppError(403, "FORBIDDEN_JOB_ACCESS", "You do not have access to this job.");
  }
  return job;
}

export async function evaluateJobMatch(
  userId: Types.ObjectId,
  jobIdOrInternalId: string,
  options?: { useAiInsights?: boolean },
): Promise<JobMatchDto> {
  const [ctx, job] = await Promise.all([
    loadApprovedMatchingContext(userId),
    findOwnedJobByIdOrInternal(userId, jobIdOrInternalId),
  ]);

  const calc = computeDeterministicJobMatch(job, ctx);
  let evaluationMode: "deterministic" | "deterministic+ai" = "deterministic";

  if (options?.useAiInsights) {
    const narrative = await maybeEnrichWithAiInsights(job, ctx, calc);
    calc.profileStrengths = narrative.profileStrengths;
    calc.reasonsToApply = narrative.reasonsToApply;
    calc.reasonsToSkip = narrative.reasonsToSkip;
    if (narrative.enriched) {
      evaluationMode = "deterministic+ai";
    }
  }

  const now = new Date();
  const saved = await JobMatchModel.findOneAndUpdate(
    { userId, jobId: job._id, resumeId: ctx.resume._id },
    {
      $set: {
        userId,
        jobId: job._id,
        internalJobId: job.internalJobId,
        resumeId: ctx.resume._id,
        resumeVersionLabel: ctx.resume.versionLabel,
        overallScore: calc.overallScore,
        classification: calc.classification,
        weightsUsed: calc.weightsUsed,
        scoreBreakdown: calc.scoreBreakdown,
        componentDetails: calc.componentDetails,
        matchedSkills: calc.matchedSkills,
        missingSkills: calc.missingSkills,
        relevantProjects: calc.relevantProjects,
        mandatoryChecks: calc.mandatoryChecks,
        experienceGaps: calc.experienceGaps,
        salaryConcerns: calc.salaryConcerns,
        eligibilityConcerns: calc.eligibilityConcerns,
        profileStrengths: calc.profileStrengths,
        reasonsToApply: calc.reasonsToApply,
        reasonsToSkip: calc.reasonsToSkip,
        neutralUnknownFields: calc.neutralUnknownFields,
        evaluationMode,
        disclaimer: INTERNAL_MATCH_SCORE_DISCLAIMER,
        evaluatedAt: now,
      },
    },
    { upsert: true, new: true },
  );

  if (job.applicationStatus === "Discovered") {
    job.applicationStatus = "Analyzed";
    await job.save();
  }

  return toJobMatchDto(saved);
}

export async function evaluateJobMatchesBatch(
  userId: Types.ObjectId,
  options: {
    jobIds?: string[];
    onlyUnscored?: boolean;
    limit?: number;
    useAiInsights?: boolean;
  },
): Promise<BatchEvaluateSummary> {
  const ctx = await loadApprovedMatchingContext(userId);
  const limit = Math.min(options.limit ?? 25, 100);

  let candidateJobs: JobDocument[];
  if (options.jobIds && options.jobIds.length > 0) {
    const objectIds = options.jobIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
    const internalIds = options.jobIds.filter((id) => !mongoose.Types.ObjectId.isValid(id));
    candidateJobs = await JobModel.find({
      userId,
      $or: [
        ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
        ...(internalIds.length > 0 ? [{ internalJobId: { $in: internalIds } }] : []),
      ],
    }).limit(limit);
  } else {
    candidateJobs = await JobModel.find({ userId })
      .sort({ dateDiscovered: -1, createdAt: -1 })
      .limit(limit * 2);
  }

  const existingMatches = await JobMatchModel.find({
    userId,
    resumeId: ctx.resume._id,
    jobId: { $in: candidateJobs.map((j) => j._id) },
  })
    .select("jobId")
    .lean();
  const scoredJobIdSet = new Set(existingMatches.map((m) => String(m.jobId)));

  const matches: JobMatchDto[] = [];
  const errors: string[] = [];
  let evaluated = 0;
  let skipped = 0;
  let failed = 0;

  for (const job of candidateJobs) {
    if (matches.length >= limit) break;
    if ((options.onlyUnscored ?? true) && scoredJobIdSet.has(String(job._id))) {
      skipped += 1;
      continue;
    }

    try {
      const dto = await evaluateJobMatch(userId, String(job._id), {
        useAiInsights: options.useAiInsights,
      });
      matches.push(dto);
      evaluated += 1;
    } catch (err) {
      failed += 1;
      errors.push(
        `${job.internalJobId}: ${err instanceof Error ? err.message : "Failed to score job."}`,
      );
    }
  }

  return { evaluated, skipped, failed, matches, errors };
}

export async function getJobMatchForJob(
  userId: Types.ObjectId,
  jobIdOrInternalId: string,
): Promise<JobMatchDto> {
  const job = await findOwnedJobByIdOrInternal(userId, jobIdOrInternalId);

  const activeResume = await ResumeModel.findOne({
    userId,
    isActiveApproved: true,
    verificationStatus: "Approved",
  })
    .select("_id")
    .lean();

  let match: JobMatchDocument | null = null;
  if (activeResume) {
    match = await JobMatchModel.findOne({
      userId,
      jobId: job._id,
      resumeId: activeResume._id,
    });
  }
  if (!match) {
    match = await JobMatchModel.findOne({ userId, jobId: job._id }).sort({ evaluatedAt: -1 });
  }

  if (!match) {
    throw new AppError(
      404,
      "MATCH_NOT_FOUND",
      `No match evaluation found for job ${job.internalJobId}.`,
    );
  }

  return toJobMatchDto(match);
}
