import { Link } from "react-router-dom";
import type { ModuleReadiness } from "@careerpilot/shared";
import { ArrowLeft, Layers } from "lucide-react";

export function PhasePlaceholderPage({ module }: { module: ModuleReadiness }) {
  return (
    <div className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
          <Layers className="h-3.5 w-3.5" />
          Scheduled for Phase {module.targetPhase}
        </span>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
          Not Yet Implemented
        </span>
      </div>

      <h1 className="mt-4 text-2xl font-bold text-slate-900">{module.title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{module.summary}</p>

      <div className="mt-6 rounded-lg border border-slate-100 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
        Per CareerPilot AI&apos;s phase-gated engineering rules, this module is intentionally
        scaffolded as a route without mock buttons or simulated backend actions. It will be built
        with real database models, Zod validation, and tests in{" "}
        <strong>Phase {module.targetPhase}</strong>.
      </div>

      <div className="mt-6">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to System Dashboard
        </Link>
      </div>
    </div>
  );
}
