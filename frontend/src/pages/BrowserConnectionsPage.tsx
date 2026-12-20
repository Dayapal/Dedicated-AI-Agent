import { useCallback, useEffect, useState } from "react";
import type {
  BrowserAction,
  BrowserNavigationCheckResult,
  BrowserPlatform,
  BrowserSessionDto,
} from "@careerpilot/shared";
import {
  CheckCircle2,
  Globe,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { apiClient } from "../services/apiClient";
import { useSystemStore } from "../stores/useSystemStore";

const ALL_ACTIONS: Array<{ value: BrowserAction; label: string }> = [
  { value: "view_posting", label: "View Posting" },
  { value: "fill_form", label: "Fill Form Fields" },
  { value: "upload_resume", label: "Upload Approved Resume" },
  { value: "submit_with_approval", label: "Submit (With Explicit Approval Only)" },
];

export function BrowserConnectionsPage() {
  const emergencyStopActive = useSystemStore((s) => s.emergencyStopActive);

  const [sessions, setSessions] = useState<BrowserSessionDto[]>([]);
  const [domainDrafts, setDomainDrafts] = useState<Record<string, string>>({});
  const [actionDrafts, setActionDrafts] = useState<Record<string, BrowserAction[]>>({});
  const [testUrls, setTestUrls] = useState<Record<string, string>>({});
  const [navResults, setNavResults] = useState<Record<string, BrowserNavigationCheckResult>>({});

  const [loading, setLoading] = useState(true);
  const [busyPlatform, setBusyPlatform] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const syncDraftsFromSessions = (list: BrowserSessionDto[]) => {
    const domainsMap: Record<string, string> = {};
    const actionsMap: Record<string, BrowserAction[]> = {};
    const urlsMap: Record<string, string> = {};
    for (const s of list) {
      domainsMap[s.provider] = s.allowedDomains.join(", ");
      actionsMap[s.provider] = s.permittedActions;
      urlsMap[s.provider] = s.defaultLoginUrl;
    }
    setDomainDrafts(domainsMap);
    setActionDrafts(actionsMap);
    setTestUrls((prev) => ({ ...urlsMap, ...prev }));
  };

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listBrowserSessions();
      setSessions(list);
      syncDraftsFromSessions(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load browser sessions.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const parseDomains = (raw: string): string[] =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const handleAuthorize = async (platform: BrowserPlatform) => {
    setBusyPlatform(platform);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.authorizeBrowser(platform, {
        allowedDomains: parseDomains(domainDrafts[platform] ?? ""),
        permittedActions: actionDrafts[platform],
        headless: false,
      });
      setSessions((prev) => prev.map((s) => (s.provider === platform ? updated : s)));
      setNotice(
        `Launched dedicated Playwright window for ${updated.label}. Log in manually, then click "Verify & Close Window".`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to authorize browser profile.");
    } finally {
      setBusyPlatform(null);
    }
  };

  const handleVerifyClose = async (platform: BrowserPlatform) => {
    setBusyPlatform(platform);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.verifyBrowserSession(platform, {
        closeWindow: true,
        markStatus: "Connected",
      });
      setSessions((prev) => prev.map((s) => (s.provider === platform ? updated : s)));
      setNotice(`Session verified and window closed for ${updated.label}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to verify browser session.");
    } finally {
      setBusyPlatform(null);
    }
  };

  const handleSavePolicy = async (platform: BrowserPlatform) => {
    setBusyPlatform(platform);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.updateBrowserPolicy(platform, {
        allowedDomains: parseDomains(domainDrafts[platform] ?? ""),
        permittedActions: actionDrafts[platform] ?? ["view_posting"],
      });
      setSessions((prev) => prev.map((s) => (s.provider === platform ? updated : s)));
      setNotice(`Saved allowlist & action policy for ${updated.label}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update domain policy.");
    } finally {
      setBusyPlatform(null);
    }
  };

  const handleTestNavigation = async (platform: BrowserPlatform) => {
    const url = (testUrls[platform] ?? "").trim();
    if (!url) return;
    setBusyPlatform(platform);
    setError(null);
    try {
      const result = await apiClient.checkBrowserNavigation(platform, { url });
      setNavResults((prev) => ({ ...prev, [platform]: result }));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Domain guard check failed.");
    } finally {
      setBusyPlatform(null);
    }
  };

  const handleRevoke = async (platform: BrowserPlatform) => {
    setBusyPlatform(platform);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.revokeBrowserSession(platform);
      setSessions((prev) => prev.map((s) => (s.provider === platform ? updated : s)));
      setNotice(`Revoked permissions and wiped local browser profile for ${updated.label}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to revoke browser session.");
    } finally {
      setBusyPlatform(null);
    }
  };

  const toggleAction = (platform: BrowserPlatform, action: BrowserAction) => {
    setActionDrafts((prev) => {
      const current = prev[platform] ?? [];
      const exists = current.includes(action);
      return {
        ...prev,
        [platform]: exists ? current.filter((a) => a !== action) : [...current, action],
      };
    });
  };

  const statusBadge = (status: BrowserSessionDto["status"]) => {
    if (status === "Connected") return "bg-emerald-50 text-emerald-700";
    if (status === "Paused") return "bg-amber-50 text-amber-800";
    if (status === "Expired") return "bg-rose-50 text-rose-700";
    return "bg-slate-100 text-slate-700";
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Browser Connections &amp; Domain Allowlists
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Dedicated Playwright persistent profiles isolated from your personal browser. Cookies
            and session tokens stay strictly on local disk and are never shared with Gemini or
            Sheets.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSessions()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Profiles
        </button>
      </div>

      {emergencyStopActive && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <strong>Emergency Stop Active:</strong> All Playwright launches are blocked until you
          click Resume Operations in the top bar.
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

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading dedicated browser profiles...
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {sessions.map((session) => {
            const busy = busyPlatform === session.provider;
            const navCheck = navResults[session.provider];
            return (
              <section
                key={session.provider}
                className="flex flex-col justify-between space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <Globe className="h-4 w-4 text-brand-600" />
                        <h2 className="text-base font-semibold text-slate-900">{session.label}</h2>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {session.profilePath}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {session.isActiveContextOpen && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                          Window Open
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadge(
                          session.status,
                        )}`}
                      >
                        {session.status}
                      </span>
                    </div>
                  </div>

                  <p className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    {session.policyNote}
                  </p>

                  <div>
                    <label
                      htmlFor={`domains-${session.provider}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Allowed Domains (exact hostnames, comma-separated)
                    </label>
                    <input
                      id={`domains-${session.provider}`}
                      type="text"
                      value={domainDrafts[session.provider] ?? ""}
                      onChange={(e) =>
                        setDomainDrafts((prev) => ({ ...prev, [session.provider]: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-700">
                      Permitted Actions
                    </span>
                    <div className="mt-1.5 grid gap-1.5 sm:grid-cols-2">
                      {ALL_ACTIONS.map((action) => (
                        <label
                          key={action.value}
                          className="inline-flex items-center gap-1.5 text-xs text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={(actionDrafts[session.provider] ?? []).includes(action.value)}
                            onChange={() => toggleAction(session.provider, action.value)}
                            className="rounded border-slate-300 text-brand-600"
                          />
                          {action.label}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <label
                      htmlFor={`test-url-${session.provider}`}
                      className="block text-[11px] font-semibold text-slate-700"
                    >
                      Test Domain Allowlist Guard
                    </label>
                    <div className="flex gap-2">
                      <input
                        id={`test-url-${session.provider}`}
                        type="url"
                        value={testUrls[session.provider] ?? ""}
                        onChange={(e) =>
                          setTestUrls((prev) => ({ ...prev, [session.provider]: e.target.value }))
                        }
                        placeholder="https://..."
                        className="flex-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTestNavigation(session.provider)}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        Check URL
                      </button>
                    </div>
                    {navCheck && (
                      <div
                        className={`flex items-start gap-1.5 text-[11px] ${
                          navCheck.allowed ? "text-emerald-700" : "text-rose-700"
                        }`}
                      >
                        {navCheck.allowed ? (
                          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>
                          <strong>{navCheck.pauseReason}:</strong> {navCheck.detail}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy || emergencyStopActive}
                      onClick={() => void handleAuthorize(session.provider)}
                      className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      <Play className="h-3 w-3" />
                      Launch Login
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleVerifyClose(session.provider)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      Verify &amp; Close
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSavePolicy(session.provider)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Save Policy
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRevoke(session.provider)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                    Revoke &amp; Wipe
                  </button>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
