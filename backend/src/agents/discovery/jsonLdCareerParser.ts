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

function collectJobPostingNodes(node: unknown, out: Array<Record<string, unknown>>): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectJobPostingNodes(item, out);
    return;
  }

  const record = node as Record<string, unknown>;
  const rawType = record["@type"];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  if (types.some((t) => typeof t === "string" && t.toLowerCase() === "jobposting")) {
    out.push(record);
  }

  if (Array.isArray(record["@graph"])) {
    collectJobPostingNodes(record["@graph"], out);
  }
}

function readString(val: unknown): string | null {
  return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
}

function extractLocationFromJsonLd(rawLocation: unknown): string {
  const first = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;
  if (typeof first === "string" && first.trim()) return first.trim();
  if (!first || typeof first !== "object") return "Not Disclosed";

  const locObj = first as Record<string, unknown>;
  const addr = locObj.address;
  if (typeof addr === "string" && addr.trim()) return addr.trim();
  if (addr && typeof addr === "object") {
    const a = addr as Record<string, unknown>;
    const parts = [
      readString(a.addressLocality),
      readString(a.addressRegion),
      readString(a.addressCountry),
    ].filter((p): p is string => Boolean(p));
    if (parts.length > 0) return parts.join(", ");
  }

  return readString(locObj.name) ?? "Not Disclosed";
}

function extractSalaryFromJsonLd(baseSalary: unknown) {
  if (!baseSalary || typeof baseSalary !== "object") return null;
  const salObj = baseSalary as Record<string, unknown>;
  const currency = readString(salObj.currency) ?? "Not Disclosed";
  const valueNode = salObj.value;
  if (valueNode && typeof valueNode === "object") {
    const v = valueNode as Record<string, unknown>;
    const min =
      typeof v.minValue === "number" ? v.minValue : typeof v.value === "number" ? v.value : null;
    const max = typeof v.maxValue === "number" ? v.maxValue : null;
    if (min !== null || max !== null) {
      const display =
        min !== null && max !== null
          ? `${currency !== "Not Disclosed" ? `${currency} ` : ""}${min.toLocaleString()} - ${max.toLocaleString()}`
          : `${currency !== "Not Disclosed" ? `${currency} ` : ""}${(min ?? max ?? 0).toLocaleString()}`;
      return { minSalary: min, maxSalary: max, salaryDisplay: display, salaryCurrency: currency };
    }
  }
  return null;
}

export function extractJsonLdJobPostingsFromHtml(
  html: string,
  pageUrl: string,
): NormalizedJobPayload[] {
  const scriptMatches = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  );

  const jobNodes: Array<Record<string, unknown>> = [];
  for (const match of scriptMatches) {
    const rawJson = match[1]?.trim();
    if (!rawJson) continue;
    try {
      const parsed = JSON.parse(rawJson);
      collectJobPostingNodes(parsed, jobNodes);
    } catch {
      // Ignore malformed third-party JSON-LD blocks cleanly
    }
  }

  const canonicalPageUrl = canonicalizeJobUrl(pageUrl);
  let fallbackHost = "Unknown Company";
  try {
    fallbackHost = new URL(pageUrl).hostname.replace(/^www\./, "");
  } catch {
    // keep fallback
  }

  return jobNodes
    .map((node): NormalizedJobPayload | null => {
      const jobTitle = readString(node.title) ?? readString(node.name);
      if (!jobTitle) return null;

      const org = node.hiringOrganization as Record<string, unknown> | undefined;
      const companyName = readString(org?.name) ?? fallbackHost;
      const companyWebsite = canonicalizeJobUrl(readString(org?.sameAs) ?? readString(org?.url));
      const description = stripHtmlToText(readString(node.description) ?? "");
      const jobLocation =
        readString(node.jobLocationType)?.toUpperCase() === "TELECOMMUTE"
          ? "Remote"
          : extractLocationFromJsonLd(node.jobLocation);

      const combinedText = `${jobTitle}\n${jobLocation}\n${description}`;
      const structuredSalary = extractSalaryFromJsonLd(node.baseSalary);
      const fallbackSalary = extractSalaryInfo(description);
      const salary = structuredSalary ?? fallbackSalary;
      const experience = extractExperienceRange(description);

      const identifier = node.identifier as Record<string, unknown> | string | undefined;
      const externalJobId =
        typeof identifier === "string"
          ? identifier
          : (readString(identifier?.value) ?? readString(node.jobId));

      const postingUrl = canonicalizeJobUrl(readString(node.url)) ?? canonicalPageUrl;
      const workMode =
        readString(node.jobLocationType)?.toUpperCase() === "TELECOMMUTE"
          ? "Remote"
          : inferWorkMode(combinedText);

      return {
        companyName,
        companyWebsite,
        companyCareersPage: canonicalPageUrl,
        companyLinkedinUrl: null,
        jobTitle,
        externalJobId,
        jobSource: "CareerPage",
        jobDescription: description,
        jobResponsibilities: extractResponsibilitiesFromText(description),
        requiredSkills: detectSkillsFromText(combinedText),
        preferredSkills: [],
        minExperienceYears: experience.minExperienceYears,
        maxExperienceYears: experience.maxExperienceYears,
        requiredExperienceDisplay: experience.requiredExperienceDisplay,
        requiredQualification: extractQualificationFromText(description),
        minSalary: salary.minSalary,
        maxSalary: salary.maxSalary,
        salaryDisplay: salary.salaryDisplay,
        salaryCurrency: salary.salaryCurrency,
        jobLocation,
        workMode,
        employmentType: inferEmploymentType(
          `${readString(node.employmentType) ?? ""} ${combinedText}`,
        ),
        openingsCount: null,
        jobPostingDate: formatIsoDateOrNotDisclosed(readString(node.datePosted)),
        applicationDeadline: formatIsoDateOrNotDisclosed(readString(node.validThrough)),
        originalJobUrl: postingUrl,
        directApplicationUrl: postingUrl,
        dedupFingerprint: computeDedupFingerprint(companyName, jobTitle, jobLocation),
        jobAvailability: "Active",
        priority: "Medium",
      };
    })
    .filter((item): item is NormalizedJobPayload => item !== null);
}

export function extractBasicHtmlFallbackMetadata(html: string): {
  title: string | null;
  description: string | null;
} {
  const ogTitle = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
  )?.[1];
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const metaDesc = html.match(
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i,
  )?.[1];

  return {
    title: stripHtmlToText(ogTitle ?? titleTag ?? "") || null,
    description: stripHtmlToText(metaDesc ?? "") || null,
  };
}
