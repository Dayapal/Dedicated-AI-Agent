import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { ApplicationDto } from "@careerpilot/shared";
import { CheckCircle2, ExternalLink, RefreshCw } from "lucide-react";
import { apiClient } from "../services/apiClient";

const SUBMITTED_STATUSES = new Set([
  "Applied",
  "Interview Scheduled",
  "Rejected",
  "Offer Received",
  "Follow-up Pending",
  "Withdrawn",
]);

export function AppliedJobsPage() {
  const [applications, setApplications] = useState<ApplicationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadApplied = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const all = await apiClient.listApplications();
      setApplications(all.filter((a) => SUBMITTED_STATUSES.has(a.applicationStatus)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load applied jobs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApplied();
  }, [loadApplied]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Applied Jobs ({applications.length})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Confirmed submissions with verified receipts or explicit user confirmation, synchronized
            to the Applied Jobs tab in Google Sheets.
          </p>
        </div>

        <div className="flex gap-2">
          <Link
            to="/applications/queue"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Application Queue
          </Link>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadApplied()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading submitted applications...
        </div>
      ) : applications.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">No Confirmed Applications Yet</h2>
          <p className="mt-1 text-xs text-slate-500">
            Review prepared packages in the{" "}
            <Link to="/applications/queue" className="font-medium text-brand-600 hover:underline">
              Application Queue
            </Link>{" "}
            before marking them Applied or submitting via authorized browser assistance.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {applications.map((app) => {
            const url =
              app.directApplicationUrl !== "Not Available"
                ? app.directApplicationUrl
                : app.originalJobUrl;
            return (
              <article
                key={app._id}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                        {app.internalApplicationId}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                        {app.internalJobId}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" />
                        {app.applicationStatus} ({app.applicationConfirmation})
                      </span>
                    </div>
                    <h2 className="text-base font-semibold text-slate-900">
                      <Link to={`/jobs/details?id=${app.jobId}`} className="hover:text-brand-600">
                        {app.jobTitle}
                      </Link>{" "}
                      <span className="text-sm font-normal text-slate-600">
                        at <strong>{app.companyName}</strong>
                      </span>
                    </h2>
                    <p className="text-xs text-slate-600">
                      Applied:{" "}
                      <strong>
                        {app.appliedAt ? new Date(app.appliedAt).toLocaleDateString() : "Pending"}
                      </strong>{" "}
                      • Resume: <strong>{app.resumeVersionLabel}</strong> • Mode:{" "}
                      {app.submissionMode} • Outcome: {app.finalOutcome}
                    </p>
                    {app.notes && (
                      <p className="text-xs text-slate-500">Notes / Receipt: {app.notes}</p>
                    )}
                  </div>

                  {url !== "Not Available" && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Posting
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
