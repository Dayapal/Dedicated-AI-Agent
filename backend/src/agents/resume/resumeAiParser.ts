import { Type, type Schema } from "@google/genai";
import {
  aiResumeExtractionPayloadSchema,
  type AiExecutionMeta,
  type AiResumeExtractionPayload,
  type ResumeAiProposal,
  type ResumeStructuredData,
} from "@careerpilot/shared";
import { aiService, AiService } from "../../integrations/ai/aiExecutor.js";
import {
  getResumeExtractionPrompt,
  sanitizeUntrustedText,
  wrapUntrustedResumeText,
} from "../../integrations/ai/promptManager.js";
import { AiServiceError } from "../../integrations/ai/types.js";

const RESUME_GEMINI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    personalDetails: {
      type: Type.OBJECT,
      properties: {
        fullName: { type: Type.STRING, nullable: true },
        email: { type: Type.STRING, nullable: true },
        phone: { type: Type.STRING, nullable: true },
        location: { type: Type.STRING, nullable: true },
        headline: { type: Type.STRING, nullable: true },
        summary: { type: Type.STRING, nullable: true },
      },
      required: ["fullName", "email", "phone", "location", "headline", "summary"],
    },
    skillsByCategory: {
      type: Type.OBJECT,
      properties: {
        languages: { type: Type.ARRAY, items: { type: Type.STRING } },
        frontend: { type: Type.ARRAY, items: { type: Type.STRING } },
        backend: { type: Type.ARRAY, items: { type: Type.STRING } },
        database: { type: Type.ARRAY, items: { type: Type.STRING } },
        tools: { type: Type.ARRAY, items: { type: Type.STRING } },
        security: { type: Type.ARRAY, items: { type: Type.STRING } },
        deployment: { type: Type.ARRAY, items: { type: Type.STRING } },
        other: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: [
        "languages",
        "frontend",
        "backend",
        "database",
        "tools",
        "security",
        "deployment",
        "other",
      ],
    },
    professionalExperience: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          company: { type: Type.STRING },
          role: { type: Type.STRING },
          location: { type: Type.STRING, nullable: true },
          startDate: { type: Type.STRING, nullable: true },
          endDate: { type: Type.STRING, nullable: true },
          isCurrent: { type: Type.BOOLEAN },
          highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
          evidenceExcerpt: { type: Type.STRING, nullable: true },
          dateAmbiguous: { type: Type.BOOLEAN },
        },
        required: [
          "company",
          "role",
          "location",
          "startDate",
          "endDate",
          "isCurrent",
          "highlights",
          "evidenceExcerpt",
          "dateAmbiguous",
        ],
      },
    },
    projectsAndAchievements: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          roleOrContext: { type: Type.STRING, nullable: true },
          description: { type: Type.STRING, nullable: true },
          technologies: { type: Type.ARRAY, items: { type: Type.STRING } },
          highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
          url: { type: Type.STRING, nullable: true },
          evidenceExcerpt: { type: Type.STRING, nullable: true },
        },
        required: [
          "name",
          "roleOrContext",
          "description",
          "technologies",
          "highlights",
          "url",
          "evidenceExcerpt",
        ],
      },
    },
    qualificationsAndCertifications: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          institution: { type: Type.STRING, nullable: true },
          year: { type: Type.STRING, nullable: true },
          type: { type: Type.STRING, enum: ["qualification", "certification"] },
          evidenceExcerpt: { type: Type.STRING, nullable: true },
        },
        required: ["title", "institution", "year", "type", "evidenceExcerpt"],
      },
    },
    links: {
      type: Type.OBJECT,
      properties: {
        portfolioUrl: { type: Type.STRING, nullable: true },
        linkedinUrl: { type: Type.STRING, nullable: true },
        githubUrl: { type: Type.STRING, nullable: true },
        otherUrls: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ["portfolioUrl", "linkedinUrl", "githubUrl", "otherUrls"],
    },
    missingInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
    ambiguousInformation: { type: Type.ARRAY, items: { type: Type.STRING } },
    supportingExcerpts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          section: { type: Type.STRING },
          field: { type: Type.STRING },
          excerpt: { type: Type.STRING },
        },
        required: ["section", "field", "excerpt"],
      },
    },
  },
  required: [
    "personalDetails",
    "skillsByCategory",
    "professionalExperience",
    "projectsAndAchievements",
    "qualificationsAndCertifications",
    "links",
    "missingInformation",
    "ambiguousInformation",
    "supportingExcerpts",
  ],
};

function hasSourceTokenMatch(
  sourceLower: string,
  candidateText: string | null | undefined,
): boolean {
  if (!candidateText || !candidateText.trim()) return false;
  const cleaned = candidateText.trim().toLowerCase();
  if (sourceLower.includes(cleaned)) return true;

  const tokens = cleaned
    .split(/[^a-z0-9+.#]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

  if (tokens.length === 0) return false;
  const matched = tokens.filter((token) => sourceLower.includes(token));
  return matched.length >= Math.max(1, Math.ceil(tokens.length * 0.4));
}

function isUrlGrounded(sourceLower: string, url: string | null | undefined): boolean {
  if (!url || !url.trim()) return true;
  const normalized = url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/\/+$/, "");
  if (!normalized) return true;
  if (sourceLower.includes(normalized)) return true;
  const segments = normalized.split("/").filter((s) => s.length >= 3);
  return segments.some((seg) => sourceLower.includes(seg));
}

function uniqueStrings(items: string[]): string[] {
  return Array.from(new Set(items.map((item) => item.trim()).filter(Boolean)));
}

export function normalizeAndVerifyAiPayload(
  payload: AiResumeExtractionPayload,
  rawResumeText: string,
): {
  proposedStructuredData: ResumeStructuredData;
  missingInformation: string[];
  ambiguousInformation: string[];
  unsupportedWarnings: string[];
} {
  const sourceLower = rawResumeText.toLowerCase();
  const unsupportedWarnings: string[] = [];
  const ambiguousInformation = [...payload.ambiguousInformation];
  const missingInformation = [...payload.missingInformation];

  const verifiedExperience = [];
  for (const exp of payload.professionalExperience) {
    const supported =
      hasSourceTokenMatch(sourceLower, exp.company) || hasSourceTokenMatch(sourceLower, exp.role);

    if (!supported) {
      unsupportedWarnings.push(
        `Excluded unsupported professional experience not evidenced in resume text: "${exp.role}" at "${exp.company}".`,
      );
      continue;
    }

    if (/^(personal|academic|college|university|self|hobby|learning)\b/i.test(exp.company.trim())) {
      ambiguousInformation.push(
        `Employment entry "${exp.role}" (${exp.company}) may be a personal/academic project; verify it is paid employment.`,
      );
    }

    const startDate = exp.startDate?.trim() ?? "";
    const endDate = exp.endDate?.trim() ?? "";
    const missingDates = !startDate || (!exp.isCurrent && !endDate);
    const dateAmbiguous = exp.dateAmbiguous || missingDates;

    if (missingDates) {
      ambiguousInformation.push(
        `Employment dates for "${exp.role}" at "${exp.company}" are incomplete or ambiguous; duration was not estimated.`,
      );
    }

    verifiedExperience.push({
      company: exp.company.trim(),
      role: exp.role.trim(),
      location: exp.location?.trim() ?? "",
      startDate,
      endDate,
      isCurrent: exp.isCurrent,
      highlights: uniqueStrings(exp.highlights),
      ...(exp.evidenceExcerpt ? { evidenceExcerpt: exp.evidenceExcerpt.trim() } : {}),
      ...(dateAmbiguous ? { dateAmbiguous: true } : {}),
    });
  }

  const verifiedProjects = payload.projectsAndAchievements.map((proj) => ({
    name: proj.name.trim(),
    roleOrContext: proj.roleOrContext?.trim() || "Personal / Academic Project",
    ...(proj.description ? { description: proj.description.trim() } : {}),
    technologies: uniqueStrings(proj.technologies),
    highlights: uniqueStrings(proj.highlights),
    url: isUrlGrounded(sourceLower, proj.url) ? (proj.url?.trim() ?? "") : "",
    ...(proj.evidenceExcerpt ? { evidenceExcerpt: proj.evidenceExcerpt.trim() } : {}),
  }));

  const verifiedQualifications = [];
  for (const qual of payload.qualificationsAndCertifications) {
    const supported =
      hasSourceTokenMatch(sourceLower, qual.title) ||
      hasSourceTokenMatch(sourceLower, qual.institution);
    if (!supported) {
      unsupportedWarnings.push(
        `Excluded unsupported ${qual.type} not found in resume text: "${qual.title}"${qual.institution ? ` (${qual.institution})` : ""}.`,
      );
      continue;
    }

    verifiedQualifications.push({
      title: qual.title.trim(),
      institution: qual.institution?.trim() ?? "",
      year: qual.year?.trim() ?? "",
      type: qual.type,
      ...(qual.evidenceExcerpt ? { evidenceExcerpt: qual.evidenceExcerpt.trim() } : {}),
    });
  }

  const verifyLink = (label: string, url: string | null): string => {
    if (!url || !url.trim()) return "";
    if (!isUrlGrounded(sourceLower, url)) {
      unsupportedWarnings.push(`Excluded ungrounded ${label} URL not present in resume text.`);
      return "";
    }
    return url.trim();
  };

  const emailRaw = payload.personalDetails.email?.trim() ?? "";
  const verifiedEmail =
    emailRaw && !sourceLower.includes(emailRaw.toLowerCase())
      ? (() => {
          unsupportedWarnings.push("Excluded email address not evidenced in resume text.");
          return "";
        })()
      : emailRaw;

  const proposedStructuredData: ResumeStructuredData = {
    personalDetails: {
      fullName: payload.personalDetails.fullName?.trim() ?? "",
      email: verifiedEmail,
      phone: payload.personalDetails.phone?.trim() ?? "",
      location: payload.personalDetails.location?.trim() ?? "",
      headline: payload.personalDetails.headline?.trim() ?? "",
      ...(payload.personalDetails.summary
        ? { summary: payload.personalDetails.summary.trim() }
        : {}),
    },
    skillsByCategory: {
      languages: uniqueStrings(payload.skillsByCategory.languages),
      frontend: uniqueStrings(payload.skillsByCategory.frontend),
      backend: uniqueStrings(payload.skillsByCategory.backend),
      database: uniqueStrings(payload.skillsByCategory.database),
      tools: uniqueStrings(payload.skillsByCategory.tools),
      security: uniqueStrings(payload.skillsByCategory.security),
      deployment: uniqueStrings(payload.skillsByCategory.deployment),
      other: uniqueStrings(payload.skillsByCategory.other),
    },
    professionalExperience: verifiedExperience,
    projectsAndAchievements: verifiedProjects,
    qualificationsAndCertifications: verifiedQualifications,
    links: {
      portfolioUrl: verifyLink("portfolio", payload.links.portfolioUrl),
      linkedinUrl: verifyLink("LinkedIn", payload.links.linkedinUrl),
      githubUrl: verifyLink("GitHub", payload.links.githubUrl),
      otherUrls: payload.links.otherUrls
        .map((u) => u.trim())
        .filter((u) => Boolean(u) && isUrlGrounded(sourceLower, u)),
    },
  };

  if (!proposedStructuredData.personalDetails.fullName) {
    missingInformation.push("Candidate full name was not found in the resume.");
  }
  if (!proposedStructuredData.personalDetails.email) {
    missingInformation.push("Email address was not found in the resume.");
  }
  if (proposedStructuredData.qualificationsAndCertifications.length === 0) {
    missingInformation.push(
      "No verified education qualifications or certifications were detected.",
    );
  }

  return {
    proposedStructuredData,
    missingInformation: uniqueStrings(missingInformation),
    ambiguousInformation: uniqueStrings(ambiguousInformation),
    unsupportedWarnings: uniqueStrings(unsupportedWarnings),
  };
}

export async function parseResumeWithAi(
  extractedRawText: string,
  service: AiService = aiService,
): Promise<{ proposal: ResumeAiProposal; executionMeta: AiExecutionMeta }> {
  if (!extractedRawText || extractedRawText.trim().length === 0) {
    throw new AiServiceError({
      statusCode: 400,
      category: "EMPTY_RESUME_TEXT",
      message:
        "No readable text was extracted from this PDF. AI parsing requires selectable text; please review or fill fields manually.",
      retryable: false,
    });
  }

  const sanitized = sanitizeUntrustedText(extractedRawText);
  const { wrappedContent } = wrapUntrustedResumeText(sanitized);
  const prompt = getResumeExtractionPrompt();

  const { data, meta } = await service.executeStructured({
    operationName: "resume.parse",
    promptVersion: prompt.version,
    systemInstruction: prompt.systemInstruction,
    contents: wrappedContent,
    schema: aiResumeExtractionPayloadSchema,
    responseSchema: RESUME_GEMINI_RESPONSE_SCHEMA,
    temperature: 0.1,
  });

  const verified = normalizeAndVerifyAiPayload(data, sanitized);

  const proposal: ResumeAiProposal = {
    status: "Pending Review",
    proposedStructuredData: verified.proposedStructuredData,
    missingInformation: verified.missingInformation,
    ambiguousInformation: verified.ambiguousInformation,
    unsupportedWarnings: verified.unsupportedWarnings,
    supportingExcerpts: data.supportingExcerpts.slice(0, 25),
    promptVersion: prompt.version,
    provider: meta.provider,
    model: meta.model,
    parsedAt: meta.timestamp,
    usage: meta.usage,
    requestId: meta.requestId,
  };

  return { proposal, executionMeta: meta };
}
