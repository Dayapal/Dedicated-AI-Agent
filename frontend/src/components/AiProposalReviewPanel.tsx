import { useState } from "react";
import type { ResumeAiProposal, ResumeStructuredData } from "@careerpilot/shared";
import {
  AlertTriangle,
  Check,
  Edit3,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";

interface AiProposalReviewPanelProps {
  proposal: ResumeAiProposal;
  currentData: ResumeStructuredData;
  parsing: boolean;
  saving: boolean;
  onLoadIntoEditor: () => void;
  onAcceptProposal: () => void;
  onRejectProposal: () => void;
  onRetryParse: () => void;
}

function listAllSkills(skills: ResumeStructuredData["skillsByCategory"]): string[] {
  return [
    ...(skills.languages ?? []),
    ...skills.frontend,
    ...skills.backend,
    ...skills.database,
    ...(skills.tools ?? []),
    ...(skills.security ?? []),
    ...skills.deployment,
    ...skills.other,
  ];
}

export function AiProposalReviewPanel({
  proposal,
  currentData,
  parsing,
  saving,
  onLoadIntoEditor,
  onAcceptProposal,
  onRejectProposal,
  onRetryParse,
}: AiProposalReviewPanelProps) {
  const [showExcerpts, setShowExcerpts] = useState(false);

  if (proposal.status !== "Pending Review") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
        <span>
          Last AI proposal ({proposal.model}, {new Date(proposal.parsedAt).toLocaleString()}):{" "}
          <strong
            className={proposal.status === "Accepted" ? "text-emerald-700" : "text-slate-600"}
          >
            {proposal.status}
          </strong>
        </span>
        <button
          type="button"
          disabled={parsing}
          onClick={onRetryParse}
          className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${parsing ? "animate-spin" : ""}`} />
          Retry AI Parse
        </button>
      </div>
    );
  }

  const proposed = proposal.proposedStructuredData;
  const currentSkillsCount = listAllSkills(currentData.skillsByCategory).length;
  const proposedSkillsCount = listAllSkills(proposed.skillsByCategory).length;

  const comparisonRows: Array<{ label: string; current: string; proposedValue: string }> = [
    {
      label: "Full Name",
      current: currentData.personalDetails.fullName || "—",
      proposedValue: proposed.personalDetails.fullName || "—",
    },
    {
      label: "Email",
      current: currentData.personalDetails.email || "—",
      proposedValue: proposed.personalDetails.email || "—",
    },
    {
      label: "Phone",
      current: currentData.personalDetails.phone || "—",
      proposedValue: proposed.personalDetails.phone || "—",
    },
    {
      label: "Location",
      current: currentData.personalDetails.location || "—",
      proposedValue: proposed.personalDetails.location || "—",
    },
    {
      label: "Headline",
      current: currentData.personalDetails.headline || "—",
      proposedValue: proposed.personalDetails.headline || "—",
    },
    {
      label: "Professional Summary",
      current: currentData.personalDetails.summary || "—",
      proposedValue: proposed.personalDetails.summary || "—",
    },
    {
      label: "Skills Extracted",
      current: `${currentSkillsCount} skills`,
      proposedValue: `${proposedSkillsCount} skills`,
    },
    {
      label: "Employment Roles",
      current: `${currentData.professionalExperience.length} roles`,
      proposedValue: `${proposed.professionalExperience.length} roles`,
    },
    {
      label: "Personal / Academic Projects",
      current: `${currentData.projectsAndAchievements.length} projects`,
      proposedValue: `${proposed.projectsAndAchievements.length} projects`,
    },
    {
      label: "Qualifications & Certs",
      current: `${currentData.qualificationsAndCertifications.length} entries`,
      proposedValue: `${proposed.qualificationsAndCertifications.length} entries`,
    },
    {
      label: "Links",
      current:
        [currentData.links.githubUrl, currentData.links.linkedinUrl, currentData.links.portfolioUrl]
          .filter(Boolean)
          .join(" • ") || "—",
      proposedValue:
        [proposed.links.githubUrl, proposed.links.linkedinUrl, proposed.links.portfolioUrl]
          .filter(Boolean)
          .join(" • ") || "—",
    },
  ];

  return (
    <section
      aria-label="AI Resume Proposal Review"
      className="space-y-4 rounded-xl border border-indigo-200 bg-indigo-50/30 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              AI Structured Proposal Ready for Manual Review
            </h3>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
              Unapproved Proposal
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Provider: <strong>{proposal.provider}</strong> • Model: <code>{proposal.model}</code> •
            Prompt: <code>{proposal.promptVersion}</code>
            {proposal.usage && (
              <>
                {" "}
                • Tokens (provider-reported, not billing charges):{" "}
                {proposal.usage.inputTokens ?? "?"} in / {proposal.usage.outputTokens ?? "?"} out
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={parsing || saving}
            onClick={onLoadIntoEditor}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Load into Editor to Edit
          </button>
          <button
            type="button"
            disabled={parsing || saving}
            onClick={onAcceptProposal}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            Accept Proposal (Pending Approval)
          </button>
          <button
            type="button"
            disabled={parsing || saving}
            onClick={onRejectProposal}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Reject
          </button>
          <button
            type="button"
            disabled={parsing || saving}
            onClick={onRetryParse}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${parsing ? "animate-spin" : ""}`} />
            Retry
          </button>
        </div>
      </div>

      {proposal.unsupportedWarnings.length > 0 && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <div className="flex items-center gap-1.5 font-semibold">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            Unsupported / Ungrounded Items Filtered
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {proposal.unsupportedWarnings.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {proposal.missingInformation.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Missing Information Detected
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {proposal.missingInformation.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {proposal.ambiguousInformation.length > 0 && (
        <div className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs text-orange-800">
          <div className="flex items-center gap-1.5 font-semibold">
            <HelpCircle className="h-4 w-4 shrink-0" />
            Ambiguous Information Warnings
          </div>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {proposal.ambiguousInformation.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-2 font-semibold">Field</th>
              <th className="px-3 py-2 font-semibold">Current Saved Data</th>
              <th className="px-3 py-2 font-semibold">Proposed AI Output</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {comparisonRows.map((row) => {
              const changed = row.current !== row.proposedValue;
              return (
                <tr key={row.label} className={changed ? "bg-indigo-50/25" : ""}>
                  <td className="px-3 py-2 font-medium text-slate-700">{row.label}</td>
                  <td className="px-3 py-2 text-slate-500">{row.current}</td>
                  <td className="px-3 py-2 font-medium text-slate-900">{row.proposedValue}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
          <h4 className="font-semibold text-slate-800">
            Proposed Professional Employment ({proposed.professionalExperience.length})
          </h4>
          {proposed.professionalExperience.length === 0 ? (
            <p className="mt-1 text-slate-500">No formal employment entries detected.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {proposed.professionalExperience.map((exp, i) => (
                <li key={i} className="rounded bg-slate-50 p-2">
                  <div className="font-medium text-slate-900">
                    {exp.role} — {exp.company}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {exp.startDate || "?"} to {exp.isCurrent ? "Present" : exp.endDate || "?"}
                    {exp.dateAmbiguous && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">
                        Date Ambiguous
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
          <h4 className="font-semibold text-slate-800">
            Proposed Projects &amp; Education ({proposed.projectsAndAchievements.length} projects,{" "}
            {proposed.qualificationsAndCertifications.length} qualifications)
          </h4>
          {proposed.projectsAndAchievements.length === 0 &&
          proposed.qualificationsAndCertifications.length === 0 ? (
            <p className="mt-1 text-slate-500">No projects or qualifications detected.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {proposed.projectsAndAchievements.map((proj, i) => (
                <li key={`p-${i}`} className="rounded bg-slate-50 p-2">
                  <div className="font-medium text-slate-900">Project: {proj.name}</div>
                  {proj.description && (
                    <div className="text-[11px] text-slate-600">{proj.description}</div>
                  )}
                </li>
              ))}
              {proposed.qualificationsAndCertifications.map((q, i) => (
                <li key={`q-${i}`} className="rounded bg-slate-50 p-2">
                  <div className="font-medium text-slate-900">
                    {q.type === "certification" ? "Cert" : "Edu"}: {q.title}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {q.institution || "Institution not specified"} {q.year ? `(${q.year})` : ""}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {proposal.supportingExcerpts.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
          <button
            type="button"
            onClick={() => setShowExcerpts((prev) => !prev)}
            className="font-semibold text-indigo-700 hover:underline"
          >
            {showExcerpts ? "Hide" : "Show"} Supporting Resume Excerpts (
            {proposal.supportingExcerpts.length})
          </button>
          {showExcerpts && (
            <ul className="mt-2 space-y-1.5">
              {proposal.supportingExcerpts.map((item, idx) => (
                <li key={idx} className="rounded bg-slate-50 p-2">
                  <span className="font-semibold text-slate-700">
                    {item.section}.{item.field}:
                  </span>{" "}
                  <span className="italic text-slate-600">&ldquo;{item.excerpt}&rdquo;</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
