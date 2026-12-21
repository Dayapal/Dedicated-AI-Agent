import type {
  JobAvailability,
  JobEmploymentType,
  JobPriority,
  JobSource,
  JobWorkMode,
} from "@careerpilot/shared";

const KNOWN_SKILLS = [
  "TypeScript",
  "JavaScript",
  "Python",
  "Java",
  "Go",
  "Rust",
  "C#",
  "React",
  "Next.js",
  "Vue",
  "Angular",
  "Tailwind CSS",
  "HTML",
  "CSS",
  "Node.js",
  "Express",
  "NestJS",
  "FastAPI",
  "Django",
  "Spring Boot",
  "GraphQL",
  "REST",
  "MongoDB",
  "PostgreSQL",
  "MySQL",
  "Redis",
  "Docker",
  "Kubernetes",
  "AWS",
  "GCP",
  "Azure",
  "Git",
  "CI/CD",
  "Playwright",
  "Vitest",
  "Jest",
  "Zod",
  "OAuth",
];

const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gh_src",
  "gh_jid",
  "lever-source",
  "lever-origin",
  "ref",
  "refId",
  "trackingId",
  "trk",
]);

export interface NormalizedJobPayload {
  companyName: string;
  companyWebsite: string | null;
  companyCareersPage: string | null;
  companyLinkedinUrl: string | null;
  jobTitle: string;
  externalJobId: string | null;
  jobSource: JobSource;
  jobDescription: string;
  jobResponsibilities: string[];
  requiredSkills: string[];
  preferredSkills: string[];
  minExperienceYears: number | null;
  maxExperienceYears: number | null;
  requiredExperienceDisplay: string;
  requiredQualification: string;
  minSalary: number | null;
  maxSalary: number | null;
  salaryDisplay: string;
  salaryCurrency: string;
  jobLocation: string;
  workMode: JobWorkMode;
  employmentType: JobEmploymentType;
  openingsCount: number | null;
  jobPostingDate: string;
  applicationDeadline: string;
  originalJobUrl: string | null;
  directApplicationUrl: string | null;
  dedupFingerprint: string;
  jobAvailability: JobAvailability;
  priority: JobPriority;
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ");
}

export function stripHtmlToText(rawHtml: string): string {
  const decoded = decodeHtmlEntities(rawHtml);
  return decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/?(p|div|section|article|h[1-6]|tr|br)\b[^>]*>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/li>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function canonicalizeJobUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const url = new URL(rawUrl.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    for (const key of Array.from(url.searchParams.keys())) {
      if (TRACKING_QUERY_PARAMS.has(key) || key.toLowerCase().startsWith("utm_")) {
        url.searchParams.delete(key);
      }
    }
    url.hash = "";
    const formatted = url.toString().replace(/\/+$/, "");
    return formatted;
  } catch {
    return null;
  }
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|pvt|private|limited|corp|corporation|technologies|tech)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "-");
}

export function computeDedupFingerprint(
  companyName: string,
  jobTitle: string,
  jobLocation: string,
): string {
  const c = normalizeToken(companyName) || "unknown-company";
  const t = normalizeToken(jobTitle) || "unknown-title";
  const l = normalizeToken(jobLocation || "not-disclosed") || "not-disclosed";
  return `${c}::${t}::${l}`;
}

export function detectSkillsFromText(text: string): string[] {
  const found: string[] = [];
  for (const skill of KNOWN_SKILLS) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(^|[^a-zA-Z0-9])${escaped}([^a-zA-Z0-9]|$)`, "i");
    if (regex.test(text)) {
      found.push(skill);
    }
  }
  return found;
}

export function inferWorkMode(text: string): JobWorkMode {
  if (/\b(remote|work from home|wfh|distributed)\b/i.test(text)) return "Remote";
  if (/\bhybrid\b/i.test(text)) return "Hybrid";
  if (/\b(on[- ]?site|in[- ]?office|work from office)\b/i.test(text)) return "Onsite";
  return "Not Disclosed";
}

export function inferEmploymentType(text: string): JobEmploymentType {
  if (/\bfull[- ]?time\b/i.test(text)) return "Full-time";
  if (/\b(contract|freelance|consultant)\b/i.test(text)) return "Contract";
  if (/\bpart[- ]?time\b/i.test(text)) return "Part-time";
  if (/\b(intern|internship)\b/i.test(text)) return "Internship";
  return "Not Disclosed";
}

export function extractExperienceRange(text: string): {
  minExperienceYears: number | null;
  maxExperienceYears: number | null;
  requiredExperienceDisplay: string;
} {
  const rangeMatch = text.match(/(\d{1,2})\s*(?:-|to|–)\s*(\d{1,2})\s*\+?\s*years?/i);
  if (rangeMatch?.[1] && rangeMatch[2]) {
    const min = Number(rangeMatch[1]);
    const max = Number(rangeMatch[2]);
    if (min <= max && max <= 40) {
      return {
        minExperienceYears: min,
        maxExperienceYears: max,
        requiredExperienceDisplay: `${min}–${max} years`,
      };
    }
  }

  const singleMatch = text.match(/(\d{1,2})\s*\+?\s*years?\s+(?:of\s+)?experience/i);
  if (singleMatch?.[1]) {
    const min = Number(singleMatch[1]);
    if (min <= 40) {
      return {
        minExperienceYears: min,
        maxExperienceYears: null,
        requiredExperienceDisplay: `${min}+ years`,
      };
    }
  }

  return {
    minExperienceYears: null,
    maxExperienceYears: null,
    requiredExperienceDisplay: "Not Disclosed",
  };
}

export function extractSalaryInfo(text: string): {
  minSalary: number | null;
  maxSalary: number | null;
  salaryDisplay: string;
  salaryCurrency: string;
} {
  const lpaMatch = text.match(/(\d{1,3}(?:\.\d+)?)\s*(?:-|to|–)\s*(\d{1,3}(?:\.\d+)?)\s*LPA/i);
  if (lpaMatch?.[1] && lpaMatch[2]) {
    const minLpa = Number(lpaMatch[1]);
    const maxLpa = Number(lpaMatch[2]);
    return {
      minSalary: Math.round(minLpa * 100_000),
      maxSalary: Math.round(maxLpa * 100_000),
      salaryDisplay: `${minLpa}–${maxLpa} LPA`,
      salaryCurrency: "INR",
    };
  }

  const usdMatch = text.match(
    /\$\s*(\d{2,3}(?:,\d{3})*)(?:\s*(?:-|to|–)\s*\$?\s*(\d{2,3}(?:,\d{3})*))?/i,
  );
  if (usdMatch?.[1]) {
    const min = Number(usdMatch[1].replace(/,/g, ""));
    const max = usdMatch[2] ? Number(usdMatch[2].replace(/,/g, "")) : null;
    if (min >= 10_000) {
      return {
        minSalary: min,
        maxSalary: max,
        salaryDisplay: max
          ? `$${min.toLocaleString()} - $${max.toLocaleString()}`
          : `$${min.toLocaleString()}`,
        salaryCurrency: "USD",
      };
    }
  }

  return {
    minSalary: null,
    maxSalary: null,
    salaryDisplay: "Not Disclosed",
    salaryCurrency: "Not Disclosed",
  };
}

export function extractResponsibilitiesFromText(text: string): string[] {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[-•*]\s+/.test(l))
    .map((l) => l.replace(/^[-•*]\s+/, "").trim())
    .filter((l) => l.length >= 12 && l.length <= 300);

  return Array.from(new Set(lines)).slice(0, 12);
}

export function extractQualificationFromText(text: string): string {
  const match = text.match(
    /(Bachelor'?s|B\.?Tech|B\.?E\.?|Master'?s|M\.?Tech|MCA|Computer Science|Engineering degree)[^\n.;]{0,80}/i,
  );
  return match?.[0]?.trim() || "Not Disclosed";
}

export function formatIsoDateOrNotDisclosed(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || raw === "") return "Not Disclosed";
  const date = typeof raw === "number" ? new Date(raw) : new Date(String(raw));
  if (Number.isNaN(date.getTime())) return "Not Disclosed";
  return date.toISOString().slice(0, 10);
}
