import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import type { SheetSyncConflictDto, SheetsStatusDto } from "@careerpilot/shared";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  RefreshCw,
  ShieldCheck,
  Unlink,
} from "lucide-react";
import { apiClient } from "../services/apiClient";

export function GoogleSheetsPage() {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState<SheetsStatusDto | null>(null);
  const [conflicts, setConflicts] = useState<SheetSyncConflictDto[]>([]);
  const [spreadsheetIdInput, setSpreadsheetIdInput] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    searchParams.get("oauth") === "connected"
      ? "Google OAuth connected successfully. Tokens are encrypted at rest with AES-256-GCM."
      : null,
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [s, c] = await Promise.all([
        apiClient.getSheetsStatus(),
        apiClient.listSheetsConflicts(),
      ]);
      setStatus(s);
      setConflicts(c);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load Google Sheets status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleConnectGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      const { authUrl } = await apiClient.getGoogleAuthUrl();
      window.location.assign(authUrl);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate Google OAuth URL.");
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiClient.disconnectGoogle();
      setNotice("Disconnected Google integration and removed encrypted tokens.");
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to disconnect Google integration.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSpreadsheet = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiClient.createTrackerSpreadsheet();
      setNotice(
        `Created "${created.spreadsheetTitle}" (${created.spreadsheetId}) with all 10 formatted tabs.`,
      );
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create Google Spreadsheet.");
    } finally {
      setBusy(false);
    }
  };

  const handleConnectExisting = async (event: FormEvent) => {
    event.preventDefault();
    if (!spreadsheetIdInput.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const connected = await apiClient.connectExistingSpreadsheet(spreadsheetIdInput.trim());
      setSpreadsheetIdInput("");
      setNotice(
        `Connected spreadsheet "${connected.spreadsheetTitle}" (${connected.spreadsheetId}).`,
      );
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to connect spreadsheet.");
    } finally {
      setBusy(false);
    }
  };

  const handleSyncNow = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.syncSheetsNow();
      setNotice(
        `Sync complete: ${res.pushedCreated} created, ${res.pushedUpdated} updated, ${res.pulledUpdates} pulled from Sheet, ${res.conflictsDetected} conflicts detected.`,
      );
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Google Sheets sync failed.");
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleResolveConflict = async (id: string, resolution: "keep_mongo" | "accept_sheet") => {
    setBusy(true);
    setError(null);
    try {
      await apiClient.resolveSheetsConflict(id, { resolution });
      setNotice(
        resolution === "keep_mongo"
          ? "Resolved conflict keeping MongoDB values. Run Sync Now to push to Sheets."
          : "Resolved conflict accepting Sheet edits into MongoDB.",
      );
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to resolve conflict.");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !status) {
    return (
      <div className="mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
        Loading Google Sheets integration status...
      </div>
    );
  }

  const isConnected = status?.integrationStatus === "Connected";
  const isExpired = status?.integrationStatus === "Expired";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Google Sheets Integration
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Connect Google OAuth 2.0 (least-privilege scopes), create your private 10-tab tracker, and
          synchronize MongoDB jobs with formula-injection protection.
        </p>
      </div>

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

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-brand-600" />
              <h2 className="text-base font-semibold text-slate-900">
                1. Google OAuth 2.0 Connection
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  isConnected
                    ? "bg-emerald-50 text-emerald-700"
                    : isExpired
                      ? "bg-rose-50 text-rose-700"
                      : "bg-slate-100 text-slate-700"
                }`}
              >
                {status?.integrationStatus ?? "Disconnected"}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Requested scopes: <code>spreadsheets</code>, <code>drive.file</code>,{" "}
              <code>gmail.compose</code>. Tokens are encrypted with AES-256-GCM on the backend.
            </p>
            {!status?.oauthConfigured && (
              <p className="mt-1 text-xs text-amber-700">
                Configure <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in{" "}
                <code>backend/.env</code> to authorize a live Google account.
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || !status?.oauthConfigured}
              onClick={() => void handleConnectGoogle()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Link2 className="h-3.5 w-3.5" />
              {isConnected ? "Reconnect Google" : "Connect Google Account"}
            </button>
            {isConnected && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDisconnect()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
              >
                <Unlink className="h-3.5 w-3.5" />
                Disconnect
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">
            2. Personal Job Application Tracker Spreadsheet
          </h2>
        </div>

        {status?.spreadsheet ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-4 text-xs">
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                {status.spreadsheet.spreadsheetTitle}
              </div>
              <p className="mt-1 text-slate-600">
                Spreadsheet ID: <code>{status.spreadsheet.spreadsheetId}</code> • Connected:{" "}
                {new Date(status.spreadsheet.connectedAt).toLocaleString()}
              </p>
            </div>
            <a
              href={status.spreadsheet.spreadsheetUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 font-medium text-brand-700 ring-1 ring-slate-200 hover:bg-slate-50"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in Google Sheets
            </a>
          </div>
        ) : (
          <p className="text-xs text-slate-600">
            No spreadsheet connected yet. Create a brand-new 10-tab workbook or connect an existing
            Spreadsheet ID.
          </p>
        )}

        <div className="flex flex-wrap items-end justify-between gap-4 border-t border-slate-100 pt-4">
          <button
            type="button"
            disabled={busy || !isConnected}
            onClick={() => void handleCreateSpreadsheet()}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Create Spreadsheet (10 Tabs)
          </button>

          <form
            onSubmit={(e) => void handleConnectExisting(e)}
            className="flex flex-1 gap-2 sm:max-w-md"
          >
            <input
              type="text"
              value={spreadsheetIdInput}
              onChange={(e) => setSpreadsheetIdInput(e.target.value)}
              placeholder="Existing Spreadsheet ID"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={busy || !isConnected || !spreadsheetIdInput.trim()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Connect ID
            </button>
          </form>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">3. Synchronization Health</h2>
            <p className="mt-1 text-xs text-slate-600">
              Last Sync:{" "}
              {status?.lastSyncedAt ? new Date(status.lastSyncedAt).toLocaleString() : "Never"} •
              Synced Rows: <strong>{status?.syncedRecordsCount ?? 0}</strong> • Pending:{" "}
              <strong>{status?.pendingCount ?? 0}</strong> • Failed:{" "}
              <strong className={status?.failedCount ? "text-rose-700" : ""}>
                {status?.failedCount ?? 0}
              </strong>
            </p>
          </div>

          <button
            type="button"
            disabled={busy || !isConnected || !status?.spreadsheet}
            onClick={() => void handleSyncNow()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
            Sync Now
          </button>
        </div>

        {conflicts.length > 0 && (
          <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4" />
              2-Way Sync Conflicts ({conflicts.length})
            </div>
            {conflicts.map((conflict) => (
              <div
                key={conflict._id}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-200 bg-white p-3"
              >
                <div>
                  <div className="font-semibold text-slate-900">{conflict.entityInternalId}</div>
                  <div className="text-slate-600">
                    Mongo: {JSON.stringify(conflict.mongoValues)} | Sheet:{" "}
                    {JSON.stringify(conflict.sheetValues)}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolveConflict(conflict._id, "keep_mongo")}
                    className="rounded border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Keep MongoDB
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolveConflict(conflict._id, "accept_sheet")}
                    className="rounded bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-700"
                  >
                    Accept Sheet Edit
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {status && status.recentJobs.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Attempts</th>
                  <th className="px-3 py-2">Created</th>
                  <th className="px-3 py-2">Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {status.recentJobs.map((job) => (
                  <tr key={job._id}>
                    <td className="px-3 py-2 font-medium text-slate-800">{job.jobType}</td>
                    <td className="px-3 py-2">{job.status}</td>
                    <td className="px-3 py-2">
                      {job.attemptCount}/{job.maxAttempts}
                    </td>
                    <td className="px-3 py-2 text-slate-500">
                      {new Date(job.createdAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-rose-700">{job.lastError ?? "—"}</td>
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
