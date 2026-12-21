import type { CategorizedSkills } from "@careerpilot/shared";
import { formatCommaList, parseCommaList } from "../utils/commaList";

const SKILL_CATEGORIES: Array<{
  key: keyof CategorizedSkills;
  label: string;
  placeholder: string;
}> = [
  {
    key: "languages",
    label: "Programming Languages",
    placeholder: "TypeScript, JavaScript, Python",
  },
  { key: "frontend", label: "Frontend", placeholder: "React, Next.js, Tailwind CSS" },
  { key: "backend", label: "Backend", placeholder: "Node.js, Express, Zod" },
  { key: "database", label: "Database", placeholder: "MongoDB, PostgreSQL, Redis" },
  { key: "tools", label: "Development Tools", placeholder: "Git, Vite, Vitest, Playwright" },
  { key: "security", label: "Security", placeholder: "OAuth 2.0, JWT, Zod, Helmet" },
  { key: "deployment", label: "Deployment & DevOps", placeholder: "Docker, AWS, GitHub Actions" },
  { key: "other", label: "Other", placeholder: "REST, Agile, Microservices" },
];

interface SkillsCategoryInputsProps {
  skills: CategorizedSkills;
  onChange: (next: CategorizedSkills) => void;
  idPrefix: string;
}

export function SkillsCategoryInputs({ skills, onChange, idPrefix }: SkillsCategoryInputsProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {SKILL_CATEGORIES.map(({ key, label, placeholder }) => {
        const inputId = `${idPrefix}-skills-${key}`;
        return (
          <div key={key}>
            <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
              {label}
            </label>
            <input
              id={inputId}
              type="text"
              value={formatCommaList(skills[key] ?? [])}
              onChange={(e) =>
                onChange({
                  ...skills,
                  [key]: parseCommaList(e.target.value),
                })
              }
              placeholder={placeholder}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>
        );
      })}
    </div>
  );
}
