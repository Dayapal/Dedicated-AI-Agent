import { useEffect, useState } from "react";
import type { PreferencesDto, PreferencesInput } from "@careerpilot/shared";
import { Shield, ShieldAlert, ShieldCheck } from "lucide-react";
import { apiClient } from "../services/apiClient";
import { useSystemStore } from "../stores/useSystemStore";

type PermissionKey = keyof PreferencesInput["permissions"];

const PERMISSION_META: Array<{
  key: PermissionKey;
  title: string;
  description: string;
  risk: "safe" | "guarded" | "high";
}> = [
  {
    key: "readAnalyze",
    title: "Read & Analyze Jobs",
    description:
      "Allows scoring discovered jobs against your active approved resume and running read-only candidate lookups.",
    risk: "safe",
  },
  {
    key: "prepareApplication",
    title: "Prepare Application Packages",
    description:
      "Allows drafting cover letters and screening answers saved locally in Review Mode without external submission.",
    risk: "safe",
  },
  {
    key: "syncSheets",
    title: "Synchronize Google Sheets",
    description:
      "Allows pushing verified job, company, contact, and match data to your private Google Sheets tracker.",
    risk: "safe",
  },
  {
    key: "createGmailDraft",
    title: "Create Gmail Drafts (gmail.compose)",
    description:
      "Creates drafts inside your Gmail Drafts folder with your resume attached. Automatic sending is permanently disabled.",
    risk: "safe",
  },
  {
    key: "createWhatsappDraft",
    title: "Prepare WhatsApp Click-to-Chat Drafts",
    description:
      "Builds prefilled https://wa.me/... links using verified recruitment phone numbers. Never sends messages automatically.",
    risk: "safe",
  },
  {
    key: "fillForm",
    title: "Browser Form Fill Assistance",
    description:
      "Permits Playwright to fill form fields on allowlisted domains only, pausing immediately on login, OTP, CAPTCHA, or submit.",
    risk: "guarded",
  },
  {
    key: "submitApplication",
    title: "Programmatic Application Submission (Review Mode Gate)",
    description:
      "Disabled by default in Review Mode. Even when enabled, external submission also requires an explicit per-application approval record.",
    risk: "high",
  },
  {
    key: "runScheduledSearch",
    title: "Scheduled Background Discovery & Sync",
    description:
      "Allows scheduled background discovery and follow-up reminder jobs within configured daily caps.",
    risk: "guarded",
  },
];

export function AgentPermissionsPage() {
  const { emergencyStopActive, emergencyBusy, triggerEmergencyStop, resumeEmergencyStop } =
    useSystemStore();

  const [prefs, setPrefs] = useState<PreferencesDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<PermissionKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const loaded = await apiClient.getPreferences();
        if (active) setPrefs(loaded);
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load permissions.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleToggle = async (key: PermissionKey) => {
    if (!prefs) return;
    const nextValue = !prefs.permissions[key];
    setSavingKey(key);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.updatePermissions({ [key]: nextValue });
      setPrefs(updated);
      setNotice(`Updated "${key}" to ${nextValue ? "Enabled" : "Disabled"}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update backend permission.");
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Agent Permissions &amp; Review Mode Controls
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Backend middleware enforces these capability gates directly before execution — LLM prompts
          alone are never relied upon to block restricted actions.
        </p>
      </div>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start gap-3">
          {emergencyStopActive ? (
            <ShieldAlert className="mt-0.5 h-5 w-5 text-rose-600" />
          ) : (
            <ShieldCheck className="mt-0.5 h-5 w-5 text-emerald-600" />
          )}
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Global Emergency Stop &amp; Review Mode
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Current Status:{" "}
              <strong className={emergencyStopActive ? "text-rose-700" : "text-emerald-700"}>
                {emergencyStopActive
                  ? "EMERGENCY STOP ACTIVE (All automated/browser actions halted)"
                  : "Review Mode Ready"}
              </strong>
            </p>
          </div>
        </div>

        {emergencyStopActive ? (
          <button
            type="button"
            disabled={emergencyBusy}
            onClick={() => void resumeEmergencyStop()}
            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            Resume Operations
          </button>
        ) : (
          <button
            type="button"
            disabled={emergencyBusy}
            onClick={() => void triggerEmergencyStop()}
            className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            Trigger Emergency Stop
          </button>
        )}
      </section>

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

      {loading || !prefs ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading backend permission configuration...
        </div>
      ) : (
        <div className="space-y-3">
          {PERMISSION_META.map((item) => {
            const enabled = prefs.permissions[item.key];
            const busy = savingKey === item.key;
            return (
              <div
                key={item.key}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="max-w-2xl space-y-1">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-brand-600" />
                    <h2 className="text-sm font-semibold text-slate-900">{item.title}</h2>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        item.risk === "high"
                          ? "bg-rose-100 text-rose-800"
                          : item.risk === "guarded"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {item.risk}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{item.description}</p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={item.title}
                  disabled={busy}
                  onClick={() => void handleToggle(item.key)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    enabled
                      ? "bg-emerald-600 text-white hover:bg-emerald-700"
                      : "border border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {busy ? "Updating..." : enabled ? "Enabled" : "Disabled"}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
