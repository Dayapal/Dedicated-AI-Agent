import { Link } from "react-router-dom";
import { CheckCircle2, Clock, Database, Server, ShieldCheck, Wrench } from "lucide-react";
import { useSystemStore } from "../stores/useSystemStore";

export function DashboardPage() {
  const { health, overview, loading, error, lastCheckedAt } = useSystemStore();

  const statusBadge = (status: string | undefined) => {
    if (status === "connected") {
      return (
        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
          Connected
        </span>
      );
    }
    if (status === "disconnected") {
      return (
        <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
          Disconnected
        </span>
      );
    }
    return (
      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
        Not Configured (Future Phase)
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            CareerPilot AI — System Foundation
          </h1>
          <p className="text-sm text-slate-600">
            Phase 13 active: Deterministic 14-agent Orchestrator state machine, persistent{" "}
            <code className="text-xs">agentRuns</code>, explicit human approval gates, sanitized
            audit logs, and <code className="text-xs">Agent Activity Logs</code> Sheets sync are
            live.
          </p>
        </div>
        {lastCheckedAt && (
          <p className="text-xs text-slate-500">
            Last checked: {new Date(lastCheckedAt).toLocaleTimeString()}
          </p>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          <strong>Backend connection error:</strong> {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              API Server
            </span>
            <Server className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-lg font-semibold text-slate-900">
            {loading ? "Checking..." : health ? health.service : "Unavailable"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Environment: {health?.environment ?? "unknown"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              MongoDB Status
            </span>
            <Database className="h-4 w-4 text-brand-600" />
          </div>
          <div className="mt-2">{statusBadge(health?.database.status)}</div>
          <p className="mt-2 text-xs text-slate-500">
            Database: {health?.database.name ?? "Not connected"}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Operating Mode
            </span>
            <ShieldCheck className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-lg font-semibold text-slate-900">{overview.operatingMode}</p>
          <p className="mt-1 text-xs text-slate-500">Phase {overview.currentPhase} of 16</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Backend Uptime
            </span>
            <Clock className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 text-lg font-semibold text-slate-900">
            {health ? `${health.uptimeSeconds}s` : "—"}
          </p>
          <p className="mt-1 text-xs text-slate-500">Strict Zod env & error handling active</p>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <Wrench className="h-4 w-4 text-slate-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Integration Readiness (Honest Phased State)
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Phase 3 Gemini AI status and upcoming Phase 5 / Phase 14 integrations.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5">
            <span className="text-sm font-medium text-slate-700">Gemini AI (Phase 3)</span>
            {statusBadge(health?.integrations.gemini)}
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5">
            <span className="text-sm font-medium text-slate-700">Google OAuth (Phase 5)</span>
            {statusBadge(health?.integrations.googleOAuth)}
          </div>
          <div className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5">
            <span className="text-sm font-medium text-slate-700">Redis / BullMQ (Phase 14)</span>
            {statusBadge(health?.integrations.redis)}
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">Planned Application Modules (20)</h2>
        <p className="mt-1 text-xs text-slate-500">
          Every route is registered and clearly indicates its implementation phase.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {overview.modules.map((mod) => (
            <Link
              key={mod.id}
              to={mod.path}
              className="group rounded-lg border border-slate-200 p-3.5 transition hover:border-brand-500 hover:bg-brand-50/30"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 group-hover:text-brand-700">
                  {mod.title}
                </span>
                {mod.status === "active" ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                    <CheckCircle2 className="h-3 w-3" />
                    Active
                  </span>
                ) : (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    Phase {mod.targetPhase}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{mod.summary}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
