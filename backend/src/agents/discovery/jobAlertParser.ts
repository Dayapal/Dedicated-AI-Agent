import type { JobSource } from "@careerpilot/shared";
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
  stripHtmlToText,
  type NormalizedJobPayload,
} from "./jobNormalizer.js";

function extractEmailBodyFromRawEml(rawContent: string): {
  subject: string | null;
  bodyText: string;
} {
  const normalized = rawContent.replace(/\r\n/g, "\n");
  const subjectMatch = normalized.match(/^Subject:\s*(.+)$/im);
  const subject = subjectMatch?.[1]?.trim() ?? null;

  const looksLikeRfc822 =
    /^(From|To|Subject|MIME-Version|Content-Type):/im.test(normalized) &&
    normalized.includes("\n\n");

  if (!looksLikeRfc822) {
    return {
      subject,
      bodyText:
        normalized.includes("<html") || normalized.includes("<p")
          ? stripHtmlToText(normalized)
          : normalized,
    };
  }

  const headerBreak = normalized.indexOf("\n\n");
  const rawBody = headerBreak >= 0 ? normalized.slice(headerBreak + 2) : normalized;
  const cleanedBody =
    rawBody.includes("<html") || rawBody.includes("<div") || rawBody.includes("<a ")
      ? stripHtmlToText(rawBody)
      : rawBody;

  return { subject, bodyText: cleanedBody };
}

function parseAlertEntryLine(
  line: string,
  source: JobSource,
  defaultCompanyName?: string,
): { jobTitle: string; companyName: string; jobLocation: string; url: string | null } | null {
  const urlMatch = line.match(/https?:\/\/[^\s)>\]]+/i);
  const url = canonicalizeJobUrl(urlMatch?.[0]);
  const lineWithoutUrl = line.replace(/https?:\/\/[^\s)>\]]+/gi, "").trim();

  // Pattern 1: "Title | Company | Location" or "Title - Company - Location"
  const pipeParts = lineWithoutUrl
    .split(/\s*[|–—]\s*/)
    .map((p) => p.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);

  if (pipeParts.length >= 2 && pipeParts[0] && pipeParts[1]) {
    return {
      jobTitle: pipeParts[0].slice(0, 180),
      companyName: pipeParts[1].slice(0, 140),
      jobLocation: pipeParts[2]?.slice(0, 140) || "Not Disclosed",
      url,
    };
  }

  // Pattern 2: "Role at Company (Location)"
  const atMatch = lineWithoutUrl.match(
    /^[-•*]?\s*(.{3,120}?)\s+at\s+([A-Z0-9][A-Za-z0-9 &.,'-]{1,90})(?:\s*\(([^)]+)\))?$/i,
  );
  if (atMatch?.[1] && atMatch[2]) {
    return {
      jobTitle: atMatch[1].trim(),
      companyName: atMatch[2].trim(),
      jobLocation: atMatch[3]?.trim() || "Not Disclosed",
      url,
    };
  }

  // Pattern 3: Line has a URL + title-like text and defaultCompanyName was supplied
  if (url && lineWithoutUrl.length >= 3) {
    return {
      jobTitle: lineWithoutUrl.replace(/^[-•*]\s*/, "").slice(0, 180),
      companyName: defaultCompanyName?.trim() || "Needs Verification",
      jobLocation: "Not Disclosed",
      url,
    };
  }

  return null;
}

export function parseJobAlertContent(options: {
  source: JobSource;
  content: string;
  defaultCompanyName?: string;
}): NormalizedJobPayload[] {
  const { subject, bodyText } = extractEmailBodyFromRawEml(options.content);
  const lines = bodyText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const parsedResults: NormalizedJobPayload[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const entry = parseAlertEntryLine(line, options.source, options.defaultCompanyName);
    if (!entry) continue;

    // Look ahead one line for a standalone URL if this line didn't contain one
    let resolvedUrl = entry.url;
    if (!resolvedUrl && lines[idx + 1] && /^https?:\/\/\S+$/i.test(lines[idx + 1]!)) {
      resolvedUrl = canonicalizeJobUrl(lines[idx + 1]);
    }

    const contextSnippet = lines.slice(idx, Math.min(lines.length, idx + 4)).join("\n");
    const salary = extractSalaryInfo(contextSnippet);
    const experience = extractExperienceRange(contextSnippet);

    parsedResults.push({
      companyName: entry.companyName,
      companyWebsite: null,
      companyCareersPage: null,
      companyLinkedinUrl: null,
      jobTitle: entry.jobTitle,
      externalJobId: null,
      jobSource: options.source,
      jobDescription: contextSnippet,
      jobResponsibilities: extractResponsibilitiesFromText(contextSnippet),
      requiredSkills: detectSkillsFromText(contextSnippet),
      preferredSkills: [],
      minExperienceYears: experience.minExperienceYears,
      maxExperienceYears: experience.maxExperienceYears,
      requiredExperienceDisplay: experience.requiredExperienceDisplay,
      requiredQualification: extractQualificationFromText(contextSnippet),
      minSalary: salary.minSalary,
      maxSalary: salary.maxSalary,
      salaryDisplay: salary.salaryDisplay,
      salaryCurrency: salary.salaryCurrency,
      jobLocation: entry.jobLocation,
      workMode: inferWorkMode(contextSnippet),
      employmentType: inferEmploymentType(contextSnippet),
      openingsCount: null,
      jobPostingDate: "Not Disclosed",
      applicationDeadline: "Not Disclosed",
      originalJobUrl: resolvedUrl,
      directApplicationUrl: resolvedUrl,
      dedupFingerprint: computeDedupFingerprint(
        entry.companyName,
        entry.jobTitle,
        entry.jobLocation,
      ),
      jobAvailability: "Needs Verification",
      priority: "Medium",
    });
  }

  // Fallback for single unstructured alert email when no multi-line digest entries matched
  if (parsedResults.length === 0) {
    const firstUrl = canonicalizeJobUrl(bodyText.match(/https?:\/\/[^\s)>\]]+/i)?.[0]);
    const cleanSubject = subject?.replace(/^(fwd:|re:|job alert:)\s*/i, "").trim();
    const jobTitle = cleanSubject || lines[0]?.slice(0, 160) || "Imported Job Alert";
    const companyName = options.defaultCompanyName?.trim() || "Needs Verification";
    const salary = extractSalaryInfo(bodyText);
    const experience = extractExperienceRange(bodyText);

    parsedResults.push({
      companyName,
      companyWebsite: null,
      companyCareersPage: null,
      companyLinkedinUrl: null,
      jobTitle,
      externalJobId: null,
      jobSource: options.source,
      jobDescription: bodyText.slice(0, 20000),
      jobResponsibilities: extractResponsibilitiesFromText(bodyText),
      requiredSkills: detectSkillsFromText(`${jobTitle}\n${bodyText}`),
      preferredSkills: [],
      minExperienceYears: experience.minExperienceYears,
      maxExperienceYears: experience.maxExperienceYears,
      requiredExperienceDisplay: experience.requiredExperienceDisplay,
      requiredQualification: extractQualificationFromText(bodyText),
      minSalary: salary.minSalary,
      maxSalary: salary.maxSalary,
      salaryDisplay: salary.salaryDisplay,
      salaryCurrency: salary.salaryCurrency,
      jobLocation: "Not Disclosed",
      workMode: inferWorkMode(bodyText),
      employmentType: inferEmploymentType(bodyText),
      openingsCount: null,
      jobPostingDate: "Not Disclosed",
      applicationDeadline: "Not Disclosed",
      originalJobUrl: firstUrl,
      directApplicationUrl: firstUrl,
      dedupFingerprint: computeDedupFingerprint(companyName, jobTitle, "Not Disclosed"),
      jobAvailability: "Needs Verification",
      priority: "Medium",
    });
  }

  return parsedResults;
}
