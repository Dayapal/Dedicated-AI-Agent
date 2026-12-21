import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AgentRunDto, ApprovalDto, AuditLogDto } from "@careerpilot/shared";
import {
  Activity,
  CheckCircle2,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { apiClient } from "../services/apiClient";
import { useSystemStore } from "../stores/useSystemStore";

function statusBadgeClass(status: AgentRunDto["executionStatus"]): string {
  switch (status) {
    case "Completed":
      return "bg-emerald-100 text-emerald-800";
    case "Paused":
      return "bg-amber-100 text-amber-800";
    case "Aborted":
    case "Failed":
      return "bg-rose-100 text-rose-800";
    default:
      return "bg-blue-100 text-blue-800";
  }
}

export function ExecutionLogsPage() {
  const emergencyStopActive = useSystemStore((state) => state.emergencyStopActive);

  const [runs, setRuns] = useState<AgentRunDto[]>([]);
  const [approvals, setApprovals] = useState<ApprovalDto[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogDto[]>([]);

  const [taskName, setTaskName] = useState("Full Pipeline Run");
  const [greenhouseBoardsRaw, setGreenhouseBoardsRaw] = useState("");
  const [leverSitesRaw, setLeverSitesRaw] = useState("");
  const [manualAlertText, setManualAlertText] = useState("");
  const [maxAppsToPrepare, setMaxAppsToPrepare] = useState(3);
  const [createGmailDrafts, setCreateGmailDrafts] = useState(false);
  const [createWhatsappDrafts, setCreateWhatsappDrafts] = useState(false);
  const [syncSheets, setSyncSheets] = useState(true);

  const [auditOutcomeFilter, setAuditOutcomeFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [runList, approvalList, auditList] = await Promise.all([
        apiClient.listAgentRuns(25),
        apiClient.listApprovals(),
        apiClient.listAuditLogs({
          outcome: auditOutcomeFilter || undefined,
          limit: 50,
        }),
      ]);
      setRuns(runList);
      setApprovals(approvalList);
      setAuditLogs(auditList);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load orchestrator execution logs.");
    } finally {
      setLoading(false);
    }
  }, [auditOutcomeFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRunOrchestrator = async (event: FormEvent) => {
    event.preventDefault();
    setRunning(true);
    setError(null);
    setNotice(null);
    try {
      const greenhouseBoards = greenhouseBoardsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const leverSites = leverSitesRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const createdRun = await apiClient.runOrchestrator({
        taskName: taskName.trim() || "Full Pipeline Run",
        greenhouseBoards,
        leverSites,
        manualAlertText: manualAlertText.trim() || undefined,
        maxApplicationsToPrepare: maxAppsToPrepare,
        createGmailDrafts,
        createWhatsappDrafts,
        syncSheets,
      });
      setRuns((prev) => [createdRun, ...prev]);
      setNotice(
        `${createdRun.executionId} finished with status "${createdRun.executionStatus}" (${createdRun.steps.length} stages recorded).`,
      );
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Orchestrator run failed.");
    } finally {
      setRunning(false);
    }
  };

  const handleApprovalDecision = async (
    approval: ApprovalDto,
    decision: "Approved" | "Rejected",
  ) => {
    setBusyApprovalId(approval._id);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.decideApproval(approval._id, {
        decision,
        decisionNotes: `${decision} manually via Execution Logs UI.`,
      });
      setApprovals((prev) => prev.map((a) => (a._id === updated._id ? updated : a)));
      setNotice(`${approval.actionType} (${approval.targetEntityId}) marked ${updated.status}.`);
      const refreshedLogs = await apiClient.listAuditLogs({
        outcome: auditOutcomeFilter || undefined,
        limit: 50,
      });
      setAuditLogs(refreshedLogs);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record approval decision.");
    } finally {
      setBusyApprovalId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Execution Logs &amp; Agent Orchestrator
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Coordinates the 14 CareerPilot AI agents end-to-end with Review Mode human approval
            pauses, sanitized error tracking, and security audit history.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {emergencyStopActive && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          Emergency Stop is active. Orchestrator runs are blocked until resumed.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      <form
        onSubmit={(e) => void handleRunOrchestrator(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <Activity className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">Trigger Orchestrator Pipeline</h2>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="orch-task-name" className="block text-xs font-medium text-slate-700">
              Task Name
            </label>
            <input
              id="orch-task-name"
              type="text"
              value={taskName}
              onChange={(e) => setTaskName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="orch-gh-boards" className="block text-xs font-medium text-slate-700">
              Greenhouse Board Tokens (comma-separated)
            </label>
            <input
              id="orch-gh-boards"
              type="text"
              value={greenhouseBoardsRaw}
              onChange={(e) => setGreenhouseBoardsRaw(e.target.value)}
              placeholder="e.g. stripe, figma"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="orch-lever-sites" className="block text-xs font-medium text-slate-700">
              Lever Company Handles (comma-separated)
            </label>
            <input
              id="orch-lever-sites"
              type="text"
              value={leverSitesRaw}
              onChange={(e) => setLeverSitesRaw(e.target.value)}
              placeholder="e.g. mistral, vercel"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <div className="md:col-span-3">
            <label htmlFor="orch-alert-text" className="block text-xs font-medium text-slate-700">
              Optional Job Alert Text / Email Snippet
            </label>
            <textarea
              id="orch-alert-text"
              rows={2}
              value={manualAlertText}
              onChange={(e) => setManualAlertText(e.target.value)}
              placeholder="Optional job alert digest text to ingest..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="orch-max-prep" className="block text-xs font-medium text-slate-700">
              Max Applications to Prepare
            </label>
            <input
              id="orch-max-prep"
              type="number"
              min={0}
              max={50}
              value={maxAppsToPrepare}
              onChange={(e) => setMaxAppsToPrepare(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={createGmailDrafts}
                onChange={(e) => setCreateGmailDrafts(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Create Gmail Drafts (Never Sent)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={createWhatsappDrafts}
                onChange={(e) => setCreateWhatsappDrafts(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Create WhatsApp Links (Verified Only)
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={syncSheets}
                onChange={(e) => setSyncSheets(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Sync Google Sheets + Activity Logs
            </label>
          </div>

          <button
            type="submit"
            disabled={running || emergencyStopActive}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? "Running Pipeline..." : "Run Orchestrator"}
          </button>
        </div>
      </form>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <ShieldCheck className="h-4 w-4 text-amber-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Human Approval Gates ({approvals.length})
          </h2>
        </div>

        {approvals.length === 0 ? (
          <p className="text-xs text-slate-500">
            No approval records yet. Prepared applications paused in Review Mode appear here.
          </p>
        ) : (
          <div className="space-y-2">
            {approvals.map((appItem) => {
              const busy = busyApprovalId === appItem._id;
              return (
                <div
                  key={appItem._id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{appItem.actionType}</span> •{" "}
                    <span className="font-mono text-slate-600">{appItem.targetEntityId}</span>{" "}
                    <span
                      className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        appItem.status === "Approved"
                          ? "bg-emerald-100 text-emerald-800"
                          : appItem.status === "Rejected"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {appItem.status}
                    </span>
                  </div>

                  {appItem.status === "Pending" && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleApprovalDecision(appItem, "Approved")}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleApprovalDecision(appItem, "Rejected")}
                        className="inline-flex items-center gap-1 rounded bg-rose-600 px-2.5 py-1 font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        <XCircle className="h-3 w-3" />
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Orchestrator Run History ({runs.length})
        </h2>

        {runs.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 shadow-sm">
            No orchestrator runs recorded yet. Trigger a pipeline run above.
          </div>
        ) : (
          <div className="space-y-4">
            {runs.map((run) => (
              <article
                key={run._id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-800">
                        {run.executionId}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(run.executionStatus)}`}
                      >
                        {run.executionStatus}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                        {run.triggerType} • {run.platform}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                        Sheets: {run.sheetsSyncStatus}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-semibold text-slate-900">{run.taskName}</h3>
                  </div>

                  <div className="text-right text-[11px] text-slate-500">
                    <div>Started: {new Date(run.startTime).toLocaleString()}</div>
                    {run.endTime && <div>Ended: {new Date(run.endTime).toLocaleString()}</div>}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4 md:grid-cols-7">
                  <div className="rounded bg-slate-50 p-2">
                    <div className="font-semibold text-slate-900">{run.metrics.jobsDiscovered}</div>
                    <div className="text-[10px] text-slate-500">Discovered</div>
                  </div>
                  <div className="rounded bg-slate-50 p-2">
                    <div className="font-semibold text-slate-900">
                      {run.metrics.companiesResearched}
                    </div>
                    <div className="text-[10px] text-slate-500">Researched</div>
                  </div>
                  <div className="rounded bg-slate-50 p-2">
                    <div className="font-semibold text-slate-900">{run.metrics.jobsAnalyzed}</div>
                    <div className="text-[10px] text-slate-500">Matched</div>
                  </div>
                  <div className="rounded bg-slate-50 p-2">
                    <div className="font-semibold text-slate-900">
                      {run.metrics.applicationsPrepared}
                    </div>
                    <div className="text-[10px] text-slate-500">Prepared</div>
                  </div>
                  <div className="rounded bg-slate-50 p-2">
                    <div className="font-semibold text-slate-900">
                      {run.metrics.emailDraftsCreated}
                    </div>
                    <div className="text-[10px] text-slate-500">Gmail Drafts</div>
                  </div>
                  <div className="rounded bg-slate-50 p-2">
                    <div className="font-semibold text-slate-900">
                      {run.metrics.whatsappDraftsCreated}
                    </div>
                    <div className="text-[10px] text-slate-500">WhatsApp</div>
                  </div>
                  <div className="rounded bg-slate-50 p-2">
                    <div className="font-semibold text-slate-900">
                      {run.pendingApprovalIds.length}
                    </div>
                    <div className="text-[10px] text-slate-500">Pending Approvals</div>
                  </div>
                </div>

                {run.sanitizedErrorSummary && (
                  <p className="rounded bg-rose-50 px-3 py-1.5 text-xs text-rose-700">
                    Sanitized Errors: {run.sanitizedErrorSummary}
                  </p>
                )}

                <ul className="space-y-1 text-xs text-slate-700">
                  {run.steps.map((s, idx) => (
                    <li
                      key={`${run._id}-step-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-100 px-2.5 py-1.5"
                    >
                      <span>
                        <strong className="text-slate-900">{s.step}</strong> ({s.agentName}):{" "}
                        {s.summary}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                        {s.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <h2 className="text-base font-semibold text-slate-900">
            Security &amp; Action Audit Trail ({auditLogs.length})
          </h2>

          <select
            aria-label="Filter audit outcome"
            value={auditOutcomeFilter}
            onChange={(e) => setAuditOutcomeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
          >
            <option value="">All Outcomes</option>
            <option value="Allowed">Allowed</option>
            <option value="Blocked">Blocked</option>
            <option value="Success">Success</option>
            <option value="Error">Error</option>
          </select>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500">No audit entries recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Resource</th>
                  <th className="py-2">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((entry) => (
                  <tr key={entry._id}>
                    <td className="py-1.5 pr-3 text-slate-500">
                      {new Date(entry.timestamp).toLocaleString()}
                    </td>
                    <td className="py-1.5 pr-3 font-medium text-slate-800">{entry.actor}</td>
                    <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-700">
                      {entry.action}
                    </td>
                    <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-600">
                      {entry.resourceType}:{entry.resourceId}
                    </td>
                    <td className="py-1.5 font-semibold text-slate-700">{entry.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
