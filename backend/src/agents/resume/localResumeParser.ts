import type { ResumeStructuredData } from "@careerpilot/shared";

type CoreSkillCategory = "frontend" | "backend" | "database" | "deployment" | "other";

const SKILL_CATALOG: Record<CoreSkillCategory, string[]> = {
  frontend: [
    "React",
    "React.js",
    "Next.js",
    "TypeScript",
    "JavaScript",
    "Tailwind CSS",
    "HTML",
    "CSS",
    "Redux",
    "Zustand",
    "Vite",
    "Vue",
    "Angular",
  ],
  backend: [
    "Node.js",
    "Express",
    "Express.js",
    "NestJS",
    "REST",
    "GraphQL",
    "Python",
    "FastAPI",
    "Java",
    "Spring Boot",
    "BullMQ",
    "Zod",
    "Playwright",
  ],
  database: ["MongoDB", "Mongoose", "MySQL", "PostgreSQL", "Redis", "SQLite", "Prisma", "DynamoDB"],
  deployment: [
    "Docker",
    "Kubernetes",
    "AWS",
    "GCP",
    "Vercel",
    "GitHub Actions",
    "CI/CD",
    "Nginx",
    "Linux",
    "Git",
  ],
  other: ["Vitest", "Jest", "Agile", "Microservices", "OAuth", "WebSockets"],
};

const SECTION_PATTERNS = {
  experience:
    /^(work\s+experience|professional\s+experience|employment(\s+history)?|experience)\s*:?$/i,
  projects:
    /^(projects?|personal\s+projects|academic\s+projects|key\s+projects|achievements?)\s*:?$/i,
  education: /^(education|qualifications?|certifications?|academic\s+background)\s*:?$/i,
  skills: /^(skills|technical\s+skills|technologies|core\s+competencies)\s*:?$/i,
};

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function detectSkills(text: string): ResumeStructuredData["skillsByCategory"] {
  const result: Record<CoreSkillCategory, string[]> = {
    frontend: [],
    backend: [],
    database: [],
    deployment: [],
    other: [],
  };

  for (const [category, skills] of Object.entries(SKILL_CATALOG) as Array<
    [CoreSkillCategory, string[]]
  >) {
    for (const skill of skills) {
      const pattern = new RegExp(`(^|[^a-zA-Z0-9])${escapeRegex(skill)}([^a-zA-Z0-9]|$)`, "i");
      if (pattern.test(text)) {
        result[category].push(skill);
      }
    }
  }

  return result;
}

function extractUrls(text: string): {
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  otherUrls: string[];
} {
  const matches = text.match(/https?:\/\/[^\s)>,]+/gi) ?? [];
  const unique = Array.from(new Set(matches.map((u) => u.replace(/[.,;]+$/, ""))));

  let linkedinUrl = "";
  let githubUrl = "";
  let portfolioUrl = "";
  const otherUrls: string[] = [];

  for (const url of unique) {
    const lower = url.toLowerCase();
    if (!linkedinUrl && lower.includes("linkedin.com")) {
      linkedinUrl = url;
    } else if (!githubUrl && lower.includes("github.com")) {
      githubUrl = url;
    } else if (!portfolioUrl) {
      portfolioUrl = url;
    } else {
      otherUrls.push(url);
    }
  }

  return { linkedinUrl, githubUrl, portfolioUrl, otherUrls };
}

type SectionKey = "header" | "experience" | "projects" | "education" | "skills";

function splitIntoSections(lines: string[]): Record<SectionKey, string[]> {
  const sections: Record<SectionKey, string[]> = {
    header: [],
    experience: [],
    projects: [],
    education: [],
    skills: [],
  };

  let current: SectionKey = "header";
  for (const line of lines) {
    if (SECTION_PATTERNS.experience.test(line)) {
      current = "experience";
      continue;
    }
    if (SECTION_PATTERNS.projects.test(line)) {
      current = "projects";
      continue;
    }
    if (SECTION_PATTERNS.education.test(line)) {
      current = "education";
      continue;
    }
    if (SECTION_PATTERNS.skills.test(line)) {
      current = "skills";
      continue;
    }
    sections[current].push(line);
  }
  return sections;
}

function parseExperienceLines(lines: string[]): ResumeStructuredData["professionalExperience"] {
  if (lines.length === 0) return [];
  const entries: ResumeStructuredData["professionalExperience"] = [];
  let current: ResumeStructuredData["professionalExperience"][number] | null = null;

  for (const line of lines) {
    const isBullet = /^[•\-*]\s+/.test(line);
    if (
      !isBullet &&
      (line.includes("|") || line.includes(" - ") || /\b(20\d{2}|19\d{2})\b/.test(line))
    ) {
      if (current) entries.push(current);
      const parts = line
        .split(/\s*[|–-]\s*/)
        .map((p) => p.trim())
        .filter(Boolean);
      current = {
        role: parts[0] ?? line,
        company: parts[1] ?? "",
        location: "",
        startDate: "",
        endDate: "",
        isCurrent: /present|current/i.test(line),
        highlights: [],
      };
    } else if (current) {
      current.highlights.push(line.replace(/^[•\-*]\s+/, "").trim());
    }
  }
  if (current) entries.push(current);
  return entries;
}

function parseProjectLines(lines: string[]): ResumeStructuredData["projectsAndAchievements"] {
  if (lines.length === 0) return [];
  const projects: ResumeStructuredData["projectsAndAchievements"] = [];
  let current: ResumeStructuredData["projectsAndAchievements"][number] | null = null;

  for (const line of lines) {
    const isBullet = /^[•\-*]\s+/.test(line);
    if (!isBullet) {
      if (current) projects.push(current);
      const urlMatch = line.match(/https?:\/\/\S+/i);
      current = {
        name: line.replace(/https?:\/\/\S+/gi, "").trim(),
        roleOrContext: "Personal / Academic Project",
        technologies: [],
        highlights: [],
        url: urlMatch?.[0] ?? "",
      };
    } else if (current) {
      current.highlights.push(line.replace(/^[•\-*]\s+/, "").trim());
    }
  }
  if (current) projects.push(current);
  return projects;
}

function parseEducationLines(
  lines: string[],
): ResumeStructuredData["qualificationsAndCertifications"] {
  return lines.map((line) => ({
    title: line.replace(/^[•\-*]\s+/, "").trim(),
    institution: "",
    year: line.match(/\b(19|20)\d{2}\b/)?.[0] ?? "",
    type: /certif|aws|google|azure|coursera|udemy/i.test(line)
      ? ("certification" as const)
      : ("qualification" as const),
  }));
}

/**
 * Deterministic zero-fabrication local parser for extracted resume text.
 * Never invents qualifications or merges projects into professional experience.
 */
export function parseResumeTextLocally(rawText: string): ResumeStructuredData {
  const lines = rawText
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const email = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0] ?? "";
  const phone =
    rawText
      .match(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3,5}\)?[\s-]?)?\d{3,5}[\s-]?\d{4,5}/)?.[0]
      ?.trim() ?? "";

  const links = extractUrls(rawText);
  const sections = splitIntoSections(lines);

  const firstHeaderLine = sections.header.find(
    (line) => !line.includes("@") && !/https?:\/\//i.test(line) && !/^\+?\d[\d\s-]{6,}$/.test(line),
  );

  return {
    personalDetails: {
      fullName: firstHeaderLine ?? "",
      email,
      phone,
      location: "",
      headline: "",
    },
    skillsByCategory: detectSkills(rawText),
    professionalExperience: parseExperienceLines(sections.experience),
    projectsAndAchievements: parseProjectLines(sections.projects),
    qualificationsAndCertifications: parseEducationLines(sections.education),
    links,
  };
}
