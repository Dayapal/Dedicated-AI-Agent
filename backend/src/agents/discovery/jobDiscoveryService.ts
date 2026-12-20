import type {
  JobAlertImportInput,
  JobDiscoverInput,
  JobDto,
  JobIngestionSummary,
  JobMatchSummary,
  ManualJobImportInput,
} from "@careerpilot/shared";
import type { Types } from "mongoose";
import { generateNextInternalJobId, JobModel, type JobDocument } from "../../models/Job.js";
import { PreferencesModel } from "../../models/Preferences.js";
import { AppError } from "../../utils/AppError.js";
import {
  isScrapingProhibitedUrl,
  safeFetchPublicText,
  type SafeFetchOptions,
} from "../../utils/urlSecurity.js";
import { checkGreenhouseJobAvailability, fetchGreenhouseBoardJobs } from "./greenhouseAdapter.js";
import { parseJobAlertContent } from "./jobAlertParser.js";
import {
  canonicalizeJobUrl,
  computeDedupFingerprint,
  detectSkillsFromText,
  extractExperienceRange,
  extractQualificationFromText,
  extractResponsibilitiesFromText,
  extractSalaryInfo,
  inferEmploymentType,
  inferWorkMode,
  type NormalizedJobPayload,
} from "./jobNormalizer.js";
import {
  extractBasicHtmlFallbackMetadata,
  extractJsonLdJobPostingsFromHtml,
} from "./jsonLdCareerParser.js";
import { checkLeverPostingAvailability, fetchLeverPostings } from "./leverAdapter.js";

export function toJobDto(doc: JobDocument, matchSummary?: JobMatchSummary | null): JobDto {
  return {
    _id: String(doc._id),
    internalJobId: doc.internalJobId,
    companyName: doc.companyName,
    companyWebsite: doc.companyWebsite ?? "Not Available",
    companyCareersPage: doc.companyCareersPage ?? "Not Available",
    companyLinkedinUrl: doc.companyLinkedinUrl ?? "Not Available",
    jobTitle: doc.jobTitle,
    externalJobId: doc.externalJobId ?? "Not Available",
    jobSource: doc.jobSource,
    jobLocation: doc.jobLocation || "Not Disclosed",
    workMode: doc.workMode,
    employmentType: doc.employmentType,
    minSalary: doc.minSalary ?? null,
    maxSalary: doc.maxSalary ?? null,
    salaryDisplay: doc.salaryDisplay || "Not Disclosed",
    salaryCurrency: doc.salaryCurrency || "Not Disclosed",
    minExperienceYears: doc.minExperienceYears ?? null,
    maxExperienceYears: doc.maxExperienceYears ?? null,
    requiredExperienceDisplay: doc.requiredExperienceDisplay || "Not Disclosed",
    requiredQualification: doc.requiredQualification || "Not Disclosed",
    requiredSkills: doc.requiredSkills ?? [],
    preferredSkills: doc.preferredSkills ?? [],
    jobDescription: doc.jobDescription ?? "",
    jobResponsibilities: doc.jobResponsibilities ?? [],
    jobPostingDate: doc.jobPostingDate || "Not Disclosed",
    applicationDeadline: doc.applicationDeadline || "Not Disclosed",
    originalJobUrl: doc.originalJobUrl ?? "Not Available",
    directApplicationUrl: doc.directApplicationUrl ?? "Not Available",
    jobAvailability: doc.jobAvailability,
    priority: doc.priority,
    applicationStatus: doc.applicationStatus,
    dateDiscovered: doc.dateDiscovered.toISOString(),
    lastVerifiedAt: doc.lastVerifiedAt ? doc.lastVerifiedAt.toISOString() : null,
    notes: doc.notes ?? "",
    ...(matchSummary !== undefined ? { matchSummary } : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function upsertNormalizedJob(
  userId: Types.ObjectId,
  payload: NormalizedJobPayload,
): Promise<{ job: JobDocument; outcome: "created" | "updated" }> {
  const matchConditions: Array<Record<string, unknown>> = [
    { userId, dedupFingerprint: payload.dedupFingerprint },
  ];
  if (payload.originalJobUrl) {
    matchConditions.unshift({ userId, originalJobUrl: payload.originalJobUrl });
  }
  if (payload.externalJobId) {
    matchConditions.unshift({
      userId,
      jobSource: payload.jobSource,
      externalJobId: payload.externalJobId,
    });
  }

  const existing = await JobModel.findOne({ $or: matchConditions });
  if (existing) {
    if (payload.jobDescription && payload.jobDescription.length > existing.jobDescription.length) {
      existing.jobDescription = payload.jobDescription;
    }
    if (payload.jobResponsibilities.length > 0 && existing.jobResponsibilities.length === 0) {
      existing.jobResponsibilities = payload.jobResponsibilities;
    }
    if (payload.requiredSkills.length > 0) {
      existing.requiredSkills = Array.from(
        new Set([...existing.requiredSkills, ...payload.requiredSkills]),
      );
    }
    if (!existing.originalJobUrl && payload.originalJobUrl) {
      existing.originalJobUrl = payload.originalJobUrl;
    }
    if (!existing.directApplicationUrl && payload.directApplicationUrl) {
      existing.directApplicationUrl = payload.directApplicationUrl;
    }
    if (existing.salaryDisplay === "Not Disclosed" && payload.salaryDisplay !== "Not Disclosed") {
      existing.minSalary = payload.minSalary;
      existing.maxSalary = payload.maxSalary;
      existing.salaryDisplay = payload.salaryDisplay;
      existing.salaryCurrency = payload.salaryCurrency;
    }
    if (
      existing.requiredExperienceDisplay === "Not Disclosed" &&
      payload.requiredExperienceDisplay !== "Not Disclosed"
    ) {
      existing.minExperienceYears = payload.minExperienceYears;
      existing.maxExperienceYears = payload.maxExperienceYears;
      existing.requiredExperienceDisplay = payload.requiredExperienceDisplay;
    }
    if (payload.jobAvailability !== "Needs Verification") {
      existing.jobAvailability = payload.jobAvailability;
      existing.lastVerifiedAt = new Date();
    }
    if (!existing.externalJobId && payload.externalJobId) {
      existing.externalJobId = payload.externalJobId;
    }

    await existing.save();
    return { job: existing, outcome: "updated" };
  }

  const internalJobId = await generateNextInternalJobId();
  const created = await JobModel.create({
    userId,
    internalJobId,
    ...payload,
    applicationStatus: "Discovered",
    dateDiscovered: new Date(),
    lastVerifiedAt: payload.jobAvailability === "Active" ? new Date() : null,
    notes: "",
  });

  return { job: created, outcome: "created" };
}

async function ingestBatch(
  userId: Types.ObjectId,
  items: NormalizedJobPayload[],
  initialErrors: string[] = [],
): Promise<JobIngestionSummary> {
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const errors = [...initialErrors];
  const jobs: JobDto[] = [];

  for (const item of items) {
    try {
      const res = await upsertNormalizedJob(userId, item);
      if (res.outcome === "created") created += 1;
      else updated += 1;
      jobs.push(toJobDto(res.job));
    } catch (err) {
      skipped += 1;
      errors.push(
        `Failed to save "${item.jobTitle}" at "${item.companyName}": ${
          err instanceof Error ? err.message : "unknown error"
        }`,
      );
    }
  }

  return {
    discovered: items.length,
    created,
    updated,
    skipped,
    errors,
    jobs,
  };
}

export async function discoverJobsFromSources(
  userId: Types.ObjectId,
  input: JobDiscoverInput,
  fetchOptions?: SafeFetchOptions,
): Promise<JobIngestionSummary> {
  const prefs = await PreferencesModel.findOne({ userId }).lean();
  const maxJobs = input.maxJobs ?? prefs?.maxJobsDaily ?? 25;
  const collected: NormalizedJobPayload[] = [];
  const errors: string[] = [];

  for (const board of input.greenhouseBoards) {
    if (collected.length >= maxJobs) break;
    try {
      const jobs = await fetchGreenhouseBoardJobs(board, fetchOptions);
      collected.push(...jobs.slice(0, maxJobs - collected.length));
    } catch (err) {
      errors.push(
        `Greenhouse (${board}): ${err instanceof Error ? err.message : "failed to fetch"}`,
      );
    }
  }

  for (const target of input.leverCompanies) {
    if (collected.length >= maxJobs) break;
    try {
      const jobs = await fetchLeverPostings(target.handle, target.region, fetchOptions);
      collected.push(...jobs.slice(0, maxJobs - collected.length));
    } catch (err) {
      errors.push(
        `Lever (${target.handle}): ${err instanceof Error ? err.message : "failed to fetch"}`,
      );
    }
  }

  for (const pageUrl of input.careerPageUrls) {
    if (collected.length >= maxJobs) break;
    if (isScrapingProhibitedUrl(pageUrl)) {
      errors.push(
        `Career Page (${pageUrl}): Skipped because automated scraping is prohibited by platform ToS. Use Job Alert or Manual Import instead.`,
      );
      continue;
    }

    try {
      const fetched = await safeFetchPublicText(pageUrl, fetchOptions);
      if (fetched.status < 200 || fetched.status >= 300) {
        errors.push(`Career Page (${pageUrl}): Returned HTTP ${fetched.status}.`);
        continue;
      }
      const parsed = extractJsonLdJobPostingsFromHtml(fetched.bodyText, fetched.finalUrl);
      if (parsed.length === 0) {
        errors.push(`Career Page (${pageUrl}): No schema.org/JobPosting JSON-LD found.`);
        continue;
      }
      collected.push(...parsed.slice(0, maxJobs - collected.length));
    } catch (err) {
      errors.push(
        `Career Page (${pageUrl}): ${err instanceof Error ? err.message : "failed to fetch"}`,
      );
    }
  }

  return ingestBatch(userId, collected, errors);
}

export async function importManualJob(
  userId: Types.ObjectId,
  input: ManualJobImportInput,
  fetchOptions?: SafeFetchOptions,
): Promise<{ job: JobDto; outcome: "created" | "updated"; warnings: string[] }> {
  const warnings: string[] = [];
  const canonicalUrl = canonicalizeJobUrl(input.originalJobUrl);
  let extractedFromPage: NormalizedJobPayload | null = null;
  let fallbackMeta: { title: string | null; description: string | null } = {
    title: null,
    description: null,
  };

  if (canonicalUrl && input.fetchUrlMetadata) {
    if (isScrapingProhibitedUrl(canonicalUrl)) {
      warnings.push(
        "Automated page fetching was skipped because this host prohibits scraping. Saved using your supplied job details.",
      );
    } else {
      try {
        const fetched = await safeFetchPublicText(canonicalUrl, fetchOptions);
        if (fetched.status >= 200 && fetched.status < 300) {
          const jsonLdList = extractJsonLdJobPostingsFromHtml(fetched.bodyText, fetched.finalUrl);
          if (jsonLdList[0]) {
            extractedFromPage = jsonLdList[0];
          } else {
            fallbackMeta = extractBasicHtmlFallbackMetadata(fetched.bodyText);
          }
        } else {
          warnings.push(`Remote page returned HTTP ${fetched.status}; saved manual fields.`);
        }
      } catch (err) {
        warnings.push(
          `Could not fetch URL metadata (${
            err instanceof Error ? err.message : "network error"
          }); saved manual fields.`,
        );
      }
    }
  }

  const description =
    input.jobDescription?.trim() ||
    extractedFromPage?.jobDescription ||
    fallbackMeta.description ||
    "";
  const jobTitle =
    input.jobTitle?.trim() ||
    extractedFromPage?.jobTitle ||
    fallbackMeta.title ||
    "Untitled Role (Needs Verification)";
  const companyName =
    input.companyName?.trim() || extractedFromPage?.companyName || "Needs Verification";
  const jobLocation =
    input.jobLocation?.trim() || extractedFromPage?.jobLocation || "Not Disclosed";

  const combinedText = `${jobTitle}\n${jobLocation}\n${description}`;
  const parsedSalary = extractSalaryInfo(`${input.salaryDisplay ?? ""}\n${description}`);
  const parsedExp = extractExperienceRange(
    `${input.requiredExperienceDisplay ?? ""}\n${description}`,
  );

  const payload: NormalizedJobPayload = {
    companyName,
    companyWebsite: extractedFromPage?.companyWebsite ?? null,
    companyCareersPage: extractedFromPage?.companyCareersPage ?? null,
    companyLinkedinUrl: null,
    jobTitle,
    externalJobId: extractedFromPage?.externalJobId ?? null,
    jobSource: input.jobSource ?? extractedFromPage?.jobSource ?? "ManualImport",
    jobDescription: description,
    jobResponsibilities: extractedFromPage?.jobResponsibilities.length
      ? extractedFromPage.jobResponsibilities
      : extractResponsibilitiesFromText(description),
    requiredSkills: Array.from(
      new Set([
        ...(extractedFromPage?.requiredSkills ?? []),
        ...detectSkillsFromText(combinedText),
      ]),
    ),
    preferredSkills: extractedFromPage?.preferredSkills ?? [],
    minExperienceYears:
      parsedExp.minExperienceYears ?? extractedFromPage?.minExperienceYears ?? null,
    maxExperienceYears:
      parsedExp.maxExperienceYears ?? extractedFromPage?.maxExperienceYears ?? null,
    requiredExperienceDisplay:
      input.requiredExperienceDisplay?.trim() ||
      (parsedExp.requiredExperienceDisplay !== "Not Disclosed"
        ? parsedExp.requiredExperienceDisplay
        : (extractedFromPage?.requiredExperienceDisplay ?? "Not Disclosed")),
    requiredQualification:
      extractedFromPage?.requiredQualification ?? extractQualificationFromText(description),
    minSalary: parsedSalary.minSalary ?? extractedFromPage?.minSalary ?? null,
    maxSalary: parsedSalary.maxSalary ?? extractedFromPage?.maxSalary ?? null,
    salaryDisplay:
      input.salaryDisplay?.trim() ||
      (parsedSalary.salaryDisplay !== "Not Disclosed"
        ? parsedSalary.salaryDisplay
        : (extractedFromPage?.salaryDisplay ?? "Not Disclosed")),
    salaryCurrency:
      parsedSalary.salaryCurrency !== "Not Disclosed"
        ? parsedSalary.salaryCurrency
        : (extractedFromPage?.salaryCurrency ?? "Not Disclosed"),
    jobLocation,
    workMode: input.workMode ?? extractedFromPage?.workMode ?? inferWorkMode(combinedText),
    employmentType:
      input.employmentType ??
      extractedFromPage?.employmentType ??
      inferEmploymentType(combinedText),
    openingsCount: null,
    jobPostingDate: extractedFromPage?.jobPostingDate ?? "Not Disclosed",
    applicationDeadline: extractedFromPage?.applicationDeadline ?? "Not Disclosed",
    originalJobUrl: canonicalUrl,
    directApplicationUrl: canonicalizeJobUrl(input.directApplicationUrl) ?? canonicalUrl,
    dedupFingerprint: computeDedupFingerprint(companyName, jobTitle, jobLocation),
    jobAvailability: extractedFromPage ? "Active" : "Needs Verification",
    priority: input.priority ?? "Medium",
  };

  const { job, outcome } = await upsertNormalizedJob(userId, payload);
  return { job: toJobDto(job), outcome, warnings };
}

export async function importJobAlert(
  userId: Types.ObjectId,
  input: JobAlertImportInput,
): Promise<JobIngestionSummary> {
  const parsed = parseJobAlertContent({
    source: input.source,
    content: input.content,
    defaultCompanyName: input.defaultCompanyName,
  });
  return ingestBatch(userId, parsed);
}

export async function verifyJobAvailabilityById(
  userId: Types.ObjectId,
  jobIdOrInternalId: string,
  fetchOptions?: SafeFetchOptions,
): Promise<{ job: JobDto; reason: string }> {
  const isObjectId = /^[0-9a-fA-F]{24}$/.test(jobIdOrInternalId);
  const job = await JobModel.findOne(
    isObjectId ? { _id: jobIdOrInternalId } : { internalJobId: jobIdOrInternalId },
  );

  if (!job) {
    throw new AppError(404, "JOB_NOT_FOUND", "Job record not found.");
  }
  if (String(job.userId) !== String(userId)) {
    throw new AppError(403, "FORBIDDEN_JOB_ACCESS", "You do not have access to this job record.");
  }

  let nextStatus: JobDocument["jobAvailability"] = "Needs Verification";
  let reason = "No public ATS API or verifiable public URL available; please verify manually.";

  if (job.jobSource === "Greenhouse" && job.externalJobId && job.companyCareersPage) {
    const boardToken = job.companyCareersPage.split("/").pop();
    if (boardToken) {
      nextStatus = await checkGreenhouseJobAvailability(
        boardToken,
        job.externalJobId,
        fetchOptions,
      );
      reason = `Checked Greenhouse official board "${boardToken}" for post ${job.externalJobId}.`;
    }
  } else if (job.jobSource === "Lever" && job.externalJobId && job.companyCareersPage) {
    const handle = job.companyCareersPage.split("/").pop();
    const region = job.companyCareersPage.includes("eu.lever.co") ? "eu" : "us";
    if (handle) {
      nextStatus = await checkLeverPostingAvailability(
        handle,
        job.externalJobId,
        region,
        fetchOptions,
      );
      reason = `Checked Lever official postings for "${handle}" (${region.toUpperCase()}).`;
    }
  } else if (job.originalJobUrl) {
    if (isScrapingProhibitedUrl(job.originalJobUrl)) {
      nextStatus = "Needs Verification";
      reason =
        "Automated availability scraping is disabled for this platform's ToS; please confirm status manually.";
    } else {
      try {
        const res = await safeFetchPublicText(job.originalJobUrl, fetchOptions);
        if (res.status === 404 || res.status === 410) {
          nextStatus = "Closed";
          reason = `Public job URL returned HTTP ${res.status}.`;
        } else if (res.status >= 200 && res.status < 300) {
          const closedPhrase =
            /no longer accepting applications|position has been filled|job is closed|posting has expired/i.test(
              res.bodyText,
            );
          nextStatus = closedPhrase ? "Closed" : "Active";
          reason = closedPhrase
            ? "Public page indicates applications are closed."
            : "Public job page responded HTTP 200 OK.";
        } else {
          nextStatus = "Needs Verification";
          reason = `Public job URL returned HTTP ${res.status}.`;
        }
      } catch (err) {
        nextStatus = "Needs Verification";
        reason = `Unable to reach public URL (${err instanceof Error ? err.message : "error"}).`;
      }
    }
  }

  job.jobAvailability = nextStatus;
  job.lastVerifiedAt = new Date();
  await job.save();

  return { job: toJobDto(job), reason };
}
