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

const leverPostingSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  createdAt: z.number().optional().nullable(),
  workplaceType: z.string().optional().nullable(),
  hostedUrl: z.string().optional().nullable(),
  applyUrl: z.string().optional().nullable(),
  descriptionPlain: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  openingPlain: z.string().optional().nullable(),
  additionalPlain: z.string().optional().nullable(),
  lists: z
    .array(
      z.object({
        text: z.string().optional().nullable(),
        content: z.string().optional().nullable(),
      }),
    )
    .optional()
    .nullable(),
  categories: z
    .object({
      location: z.string().optional().nullable(),
      allLocations: z.array(z.string()).optional().nullable(),
      commitment: z.string().optional().nullable(),
      team: z.string().optional().nullable(),
      department: z.string().optional().nullable(),
    })
    .optional()
    .nullable(),
  salaryRange: z
    .object({
      min: z.number().optional().nullable(),
      max: z.number().optional().nullable(),
      currency: z.string().optional().nullable(),
      interval: z.string().optional().nullable(),
    })
    .optional()
    .nullable(),
  salaryDescription: z.string().optional().nullable(),
});

const leverResponseSchema = z.array(leverPostingSchema);

function formatHandleToCompanyName(handle: string): string {
  return handle
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function mapLeverWorkplaceType(workplaceType: string | null | undefined, fallbackText: string) {
  const lower = (workplaceType ?? "").toLowerCase();
  if (lower === "remote") return "Remote" as const;
  if (lower === "hybrid") return "Hybrid" as const;
  if (lower === "on-site" || lower === "onsite") return "Onsite" as const;
  return inferWorkMode(fallbackText);
}

export async function fetchLeverPostings(
  handle: string,
  region: "us" | "eu" = "us",
  options?: SafeFetchOptions & { companyNameOverride?: string },
): Promise<NormalizedJobPayload[]> {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(handle)) {
    throw new AppError(400, "INVALID_LEVER_HANDLE", `Invalid Lever company handle "${handle}".`);
  }

  const host = region === "eu" ? "api.eu.lever.co" : "api.lever.co";
  const endpoint = `https://${host}/v0/postings/${encodeURIComponent(handle)}?mode=json`;
  const fetched = await safeFetchPublicText(endpoint, {
    ...options,
    acceptHeader: "application/json",
  });

  if (fetched.status === 404) {
    throw new AppError(
      404,
      "LEVER_COMPANY_NOT_FOUND",
      `Lever postings for "${handle}" were not found.`,
    );
  }
  if (fetched.status < 200 || fetched.status >= 300) {
    throw new AppError(
      502,
      "LEVER_API_ERROR",
      `Lever API returned status ${fetched.status} for "${handle}".`,
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(fetched.bodyText);
  } catch {
    throw new AppError(502, "LEVER_INVALID_JSON", `Lever returned invalid JSON for "${handle}".`);
  }

  const validated = leverResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new AppError(
      502,
      "LEVER_SCHEMA_ERROR",
      `Unexpected Lever API response shape for "${handle}".`,
    );
  }

  const companyName = options?.companyNameOverride?.trim() || formatHandleToCompanyName(handle);
  const careersHost = region === "eu" ? "jobs.eu.lever.co" : "jobs.lever.co";
  const careersUrl = `https://${careersHost}/${encodeURIComponent(handle)}`;

  return validated.data.map((post) => {
    const listSections = (post.lists ?? [])
      .map((item) => `${item.text ?? ""}\n${stripHtmlToText(item.content ?? "")}`.trim())
      .filter(Boolean);

    const bodyParts = [
      post.openingPlain?.trim() || "",
      post.descriptionPlain?.trim() || stripHtmlToText(post.description ?? ""),
      ...listSections,
      post.additionalPlain?.trim() || "",
    ].filter(Boolean);

    const fullDescription = bodyParts.join("\n\n").trim();
    const jobLocation =
      post.categories?.location?.trim() ||
      post.categories?.allLocations?.[0]?.trim() ||
      "Not Disclosed";
    const combinedText = `${post.text}\n${jobLocation}\n${post.categories?.commitment ?? ""}\n${fullDescription}`;

    const structuredSalary = post.salaryRange;
    const textSalary = extractSalaryInfo(`${post.salaryDescription ?? ""}\n${fullDescription}`);

    const minSalary =
      typeof structuredSalary?.min === "number" ? structuredSalary.min : textSalary.minSalary;
    const maxSalary =
      typeof structuredSalary?.max === "number" ? structuredSalary.max : textSalary.maxSalary;
    const salaryCurrency = structuredSalary?.currency?.trim() || textSalary.salaryCurrency;
    const salaryDisplay =
      minSalary !== null || maxSalary !== null
        ? structuredSalary?.min != null || structuredSalary?.max != null
          ? `${salaryCurrency !== "Not Disclosed" ? `${salaryCurrency} ` : ""}${minSalary ?? "?"} - ${maxSalary ?? "?"}${structuredSalary?.interval ? ` / ${structuredSalary.interval}` : ""}`
          : textSalary.salaryDisplay
        : post.salaryDescription?.trim() || "Not Disclosed";

    const experience = extractExperienceRange(fullDescription);
    const originalJobUrl = canonicalizeJobUrl(post.hostedUrl);
    const directApplicationUrl = canonicalizeJobUrl(post.applyUrl ?? post.hostedUrl);

    return {
      companyName,
      companyWebsite: null,
      companyCareersPage: careersUrl,
      companyLinkedinUrl: null,
      jobTitle: post.text.trim(),
      externalJobId: post.id,
      jobSource: "Lever",
      jobDescription: fullDescription,
      jobResponsibilities: extractResponsibilitiesFromText(fullDescription),
      requiredSkills: detectSkillsFromText(combinedText),
      preferredSkills: [],
      minExperienceYears: experience.minExperienceYears,
      maxExperienceYears: experience.maxExperienceYears,
      requiredExperienceDisplay: experience.requiredExperienceDisplay,
      requiredQualification: extractQualificationFromText(fullDescription),
      minSalary,
      maxSalary,
      salaryDisplay,
      salaryCurrency,
      jobLocation,
      workMode: mapLeverWorkplaceType(post.workplaceType, combinedText),
      employmentType: inferEmploymentType(`${post.categories?.commitment ?? ""} ${combinedText}`),
      openingsCount: null,
      jobPostingDate: formatIsoDateOrNotDisclosed(post.createdAt),
      applicationDeadline: "Not Disclosed",
      originalJobUrl,
      directApplicationUrl,
      dedupFingerprint: computeDedupFingerprint(companyName, post.text, jobLocation),
      jobAvailability: "Active",
      priority: "Medium",
    };
  });
}

export async function checkLeverPostingAvailability(
  handle: string,
  externalJobId: string,
  region: "us" | "eu" = "us",
  options?: SafeFetchOptions,
): Promise<"Active" | "Closed" | "Needs Verification"> {
  const host = region === "eu" ? "api.eu.lever.co" : "api.lever.co";
  const endpoint = `https://${host}/v0/postings/${encodeURIComponent(handle)}/${encodeURIComponent(externalJobId)}`;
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
