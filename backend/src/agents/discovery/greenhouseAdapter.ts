import { z } from "zod";
import { AppError } from "../../utils/AppError.js";
import { safeFetchPublicText, type SafeFetchOptions } from "../../utils/urlSecurity.js";
import {
  canonicalizeJobUrl,
  computeDedupFingerprint,
  detectSkillsFromText,
  extractExperienceRange,
  extractQualificationFromText,
  extractResponsibilitiesFromText,
  extractSalaryInfo,
  formatIsoDateOrNotDisclosed,
  inferEmploymentType,
  inferWorkMode,
  stripHtmlToText,
  type NormalizedJobPayload,
} from "./jobNormalizer.js";

const greenhouseJobSchema = z.object({
  id: z.union([z.number(), z.string()]),
  title: z.string().min(1),
  updated_at: z.string().optional().nullable(),
  absolute_url: z.string().optional().nullable(),
  location: z
    .object({
      name: z.string().optional().nullable(),
    })
    .optional()
    .nullable(),
  content: z.string().optional().nullable(),
  departments: z
    .array(
      z.object({
        name: z.string().optional().nullable(),
      }),
    )
    .optional()
    .nullable(),
});

const greenhouseResponseSchema = z.object({
  jobs: z.array(greenhouseJobSchema),
});

function formatBoardTokenToCompanyName(boardToken: string): string {
  return boardToken
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export async function fetchGreenhouseBoardJobs(
  boardToken: string,
  options?: SafeFetchOptions & { companyNameOverride?: string },
): Promise<NormalizedJobPayload[]> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(boardToken)) {
    throw new AppError(
      400,
      "INVALID_BOARD_TOKEN",
      `Invalid Greenhouse board token "${boardToken}".`,
    );
  }

  const endpoint = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs?content=true`;
  const fetched = await safeFetchPublicText(endpoint, {
    ...options,
    acceptHeader: "application/json",
  });

  if (fetched.status === 404) {
    throw new AppError(
      404,
      "GREENHOUSE_BOARD_NOT_FOUND",
      `Greenhouse board "${boardToken}" was not found.`,
    );
  }
  if (fetched.status < 200 || fetched.status >= 300) {
    throw new AppError(
      502,
      "GREENHOUSE_API_ERROR",
      `Greenhouse API returned status ${fetched.status} for board "${boardToken}".`,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(fetched.bodyText);
  } catch {
    throw new AppError(
      502,
      "GREENHOUSE_INVALID_JSON",
      `Greenhouse returned invalid JSON for "${boardToken}".`,
    );
  }

  const validated = greenhouseResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new AppError(
      502,
      "GREENHOUSE_SCHEMA_ERROR",
      `Unexpected Greenhouse API response shape for "${boardToken}".`,
    );
  }

  const companyName =
    options?.companyNameOverride?.trim() || formatBoardTokenToCompanyName(boardToken);
  const careersUrl = `https://boards.greenhouse.io/${encodeURIComponent(boardToken)}`;

  return validated.data.jobs.map((job) => {
    const plainText = stripHtmlToText(job.content ?? "");
    const jobLocation = job.location?.name?.trim() || "Not Disclosed";
    const combinedText = `${job.title}\n${jobLocation}\n${plainText}`;
    const salary = extractSalaryInfo(plainText);
    const experience = extractExperienceRange(plainText);
    const originalJobUrl = canonicalizeJobUrl(job.absolute_url);

    return {
      companyName,
      companyWebsite: null,
      companyCareersPage: careersUrl,
      companyLinkedinUrl: null,
      jobTitle: job.title.trim(),
      externalJobId: String(job.id),
      jobSource: "Greenhouse",
      jobDescription: plainText,
      jobResponsibilities: extractResponsibilitiesFromText(plainText),
      requiredSkills: detectSkillsFromText(combinedText),
      preferredSkills: [],
      minExperienceYears: experience.minExperienceYears,
      maxExperienceYears: experience.maxExperienceYears,
      requiredExperienceDisplay: experience.requiredExperienceDisplay,
      requiredQualification: extractQualificationFromText(plainText),
      minSalary: salary.minSalary,
      maxSalary: salary.maxSalary,
      salaryDisplay: salary.salaryDisplay,
      salaryCurrency: salary.salaryCurrency,
      jobLocation,
      workMode: inferWorkMode(combinedText),
      employmentType: inferEmploymentType(combinedText),
      openingsCount: null,
      jobPostingDate: formatIsoDateOrNotDisclosed(job.updated_at),
      applicationDeadline: "Not Disclosed",
      originalJobUrl,
      directApplicationUrl: originalJobUrl,
      dedupFingerprint: computeDedupFingerprint(companyName, job.title, jobLocation),
      jobAvailability: "Active",
      priority: "Medium",
    };
  });
}

export async function checkGreenhouseJobAvailability(
  boardToken: string,
  externalJobId: string,
  options?: SafeFetchOptions,
): Promise<"Active" | "Closed" | "Needs Verification"> {
  const endpoint = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs/${encodeURIComponent(externalJobId)}`;
  try {
    const res = await safeFetchPublicText(endpoint, {
      ...options,
      acceptHeader: "application/json",
    });
    if (res.status >= 200 && res.status < 300) return "Active";
    if (res.status === 404 || res.status === 410) return "Closed";
    return "Needs Verification";
  } catch {
    return "Needs Verification";
  }
}
