import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type {
  JobApplicationStatus,
  JobAvailability,
  JobDto,
  JobPriority,
  JobSource,
  JobWorkMode,
  MatchClassification,
} from "@careerpilot/shared";
import { ExternalLink, FileCheck2, RefreshCw, Search, Sparkles, Trash2 } from "lucide-react";
import { apiClient } from "../services/apiClient";

const SOURCES: JobSource[] = [
  "Greenhouse",
  "Lever",
  "CareerPage",
  "JobAlert",
  "ManualImport",
  "LinkedIn",
  "Naukri",
  "Instahyre",
  "WorkIndia",
  "GoogleJobs",
];

const STATUSES: JobApplicationStatus[] = [
  "Discovered",
  "Analyzed",
  "Ready for Review",
  "Applied",
  "Interview Scheduled",
  "Rejected",
  "Offer Received",
  "Follow-up Pending",
  "Withdrawn",
];

const AVAILABILITIES: JobAvailability[] = ["Active", "Closed", "Expired", "Needs Verification"];
const CLASSIFICATIONS: MatchClassification[] = [
  "Strong Match",
  "Moderate Match",
  "Low Match",
  "Needs More Information",
  "Mandatory Requirement Not Met",
];

function matchBadgeStyle(classification: MatchClassification): string {
  switch (classification) {
    case "Strong Match":
      return "bg-emerald-100 text-emerald-800";
    case "Moderate Match":
      return "bg-amber-100 text-amber-800";
    case "Low Match":
      return "bg-rose-100 text-rose-800";
    case "Mandatory Requirement Not Met":
      return "bg-red-100 text-red-900";
    case "Needs More Information":
    default:
      return "bg-slate-200 text-slate-700";
  }
}

export function AllJobsPage() {
  const [jobs, setJobs] = useState<JobDto[]>([]);
  const [meta, setMeta] = useState({ page: 1, limit: 20, total: 0, totalPages: 1 });
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<JobSource | "">("");
  const [status, setStatus] = useState<JobApplicationStatus | "">("");
  const [availability, setAvailability] = useState<JobAvailability | "">("");
  const [workMode, setWorkMode] = useState<JobWorkMode | "">("");
  const [classification, setClassification] = useState<MatchClassification | "">("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [batchEvaluating, setBatchEvaluating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listJobs({
        page,
        limit: 20,
        search: search.trim() || undefined,
        source: source || undefined,
        status: status || undefined,
        availability: availability || undefined,
        workMode: workMode || undefined,
        classification: classification || undefined,
      });
      setJobs(res.jobs);
      setMeta(res.meta);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load jobs.");
    } finally {
      setLoading(false);
    }
  }, [page, search, source, status, availability, workMode, classification]);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const handleVerifyAvailability = async (job: JobDto) => {
    setBusyId(job._id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.verifyJobAvailability(job._id);
      setJobs((prev) => prev.map((j) => (j._id === res.job._id ? res.job : j)));
      setNotice(`${res.job.internalJobId}: ${res.job.jobAvailability} (${res.reason})`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Availability check failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickPatch = async (
    jobId: string,
    patch: { priority?: JobPriority; applicationStatus?: JobApplicationStatus },
  ) => {
    setBusyId(jobId);
    setError(null);
    try {
      const updated = await apiClient.updateJob(jobId, patch);
      setJobs((prev) => prev.map((j) => (j._id === updated._id ? updated : j)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update job.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (job: JobDto) => {
    setBusyId(job._id);
    setError(null);
    try {
      await apiClient.deleteJob(job._id);
      setNotice(`Removed ${job.internalJobId} (${job.jobTitle}).`);
      await loadJobs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete job.");
    } finally {
      setBusyId(null);
    }
  };

  const handleEvaluateSingle = async (job: JobDto) => {
    setBusyId(job._id);
    setError(null);
    setNotice(null);
    try {
      const match = await apiClient.evaluateJobMatch(job._id);
      const scoreText = match.overallScore !== null ? `${match.overallScore}%` : "Unknown";
      setNotice(
        `${job.internalJobId}: ${scoreText} (${match.classification}) against ${match.resumeVersionLabel}.`,
      );
      await loadJobs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to evaluate job match.");
    } finally {
      setBusyId(null);
    }
  };

  const handleBatchEvaluate = async () => {
    setBatchEvaluating(true);
    setError(null);
    setNotice(null);
    try {
      const summary = await apiClient.evaluateBatchMatches({ onlyUnscored: true, limit: 25 });
      setNotice(
        `Batch match complete: evaluated ${summary.evaluated}, skipped ${summary.skipped}, failed ${summary.failed}.`,
      );
      await loadJobs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Batch match evaluation failed.");
    } finally {
      setBatchEvaluating(false);
    }
  };

  const handlePrepareApplication = async (job: JobDto) => {
    setBusyId(job._id);
    setError(null);
    setNotice(null);
    try {
      const app = await apiClient.prepareApplication(job._id);
      setNotice(
        `Prepared ${app.internalApplicationId} for ${job.internalJobId} (${app.applicationStatus}). Review in Application Queue.`,
      );
      await loadJobs();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to prepare application.");
    } finally {
      setBusyId(null);
    }
  };

  const availabilityBadge = (val: JobAvailability) => {
    if (val === "Active") return "bg-emerald-50 text-emerald-700";
    if (val === "Closed" || val === "Expired") return "bg-rose-50 text-rose-700";
    return "bg-amber-50 text-amber-700";
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            All Jobs ({meta.total})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Normalized, deduplicated job database. Missing fields are recorded honestly as Not
            Disclosed, Not Available, or Needs Verification.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={batchEvaluating}
            onClick={() => void handleBatchEvaluate()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3.5 py-2 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {batchEvaluating ? "Scoring Unscored..." : "Evaluate Unscored"}
          </button>
          <Link
            to="/job-search"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-brand-700"
          >
            Discover / Import Jobs
          </Link>
        </div>
      </div>

      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        Match scores are internal CareerPilot AI compatibility scores derived strictly from your
        active approved resume and verified profile — never an employer ATS score.
      </p>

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

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 lg:grid-cols-7">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            placeholder="Search title, company, skill, ID..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm"
          />
        </div>

        <select
          aria-label="Filter by source"
          value={source}
          onChange={(e) => {
            setPage(1);
            setSource(e.target.value as JobSource | "");
          }}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
        >
          <option value="">All Sources</option>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            setPage(1);
            setStatus(e.target.value as JobApplicationStatus | "");
          }}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
        >
          <option value="">All Statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by availability"
          value={availability}
          onChange={(e) => {
            setPage(1);
            setAvailability(e.target.value as JobAvailability | "");
          }}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
        >
          <option value="">All Availability</option>
          {AVAILABILITIES.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by work mode"
          value={workMode}
          onChange={(e) => {
            setPage(1);
            setWorkMode(e.target.value as JobWorkMode | "");
          }}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
        >
          <option value="">All Work Modes</option>
          <option value="Remote">Remote</option>
          <option value="Hybrid">Hybrid</option>
          <option value="Onsite">Onsite</option>
          <option value="Not Disclosed">Not Disclosed</option>
        </select>

        <select
          aria-label="Filter by match classification"
          value={classification}
          onChange={(e) => {
            setPage(1);
            setClassification(e.target.value as MatchClassification | "");
          }}
          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
        >
          <option value="">All Match Tiers</option>
          {CLASSIFICATIONS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading jobs...
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">No Matching Jobs Found</h2>
          <p className="mt-1 text-xs text-slate-500">
            Discover jobs from Greenhouse/Lever or import a job alert or URL on the Job Search page.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <article
              key={job._id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                      {job.internalJobId}
                    </span>
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                      {job.jobSource}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${availabilityBadge(
                        job.jobAvailability,
                      )}`}
                    >
                      {job.jobAvailability}
                    </span>
                    {job.matchSummary && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${matchBadgeStyle(
                          job.matchSummary.classification,
                        )}`}
                      >
                        {job.matchSummary.overallScore !== null
                          ? `${job.matchSummary.overallScore}%`
                          : "Unknown"}{" "}
                        • {job.matchSummary.classification}
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-slate-900">
                    <Link to={`/jobs/details?id=${job._id}`} className="hover:text-brand-600">
                      {job.jobTitle}
                    </Link>
                  </h2>
                  <p className="text-xs text-slate-600">
                    <strong>{job.companyName}</strong> • {job.jobLocation} • {job.workMode} •{" "}
                    Salary: {job.salaryDisplay} • Exp: {job.requiredExperienceDisplay}
                  </p>
                  {job.requiredSkills.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {job.requiredSkills.slice(0, 6).map((skill) => (
                        <span
                          key={skill}
                          className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700"
                        >
                          {skill}
                        </span>
                      ))}
                      {job.requiredSkills.length > 6 && (
                        <span className="text-[11px] text-slate-500">
                          +{job.requiredSkills.length - 6} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Priority for ${job.internalJobId}`}
                    disabled={busyId === job._id}
                    value={job.priority}
                    onChange={(e) =>
                      void handleQuickPatch(job._id, { priority: e.target.value as JobPriority })
                    }
                    className="rounded border border-slate-300 px-2 py-1 text-xs"
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>

                  <select
                    aria-label={`Status for ${job.internalJobId}`}
                    disabled={busyId === job._id}
                    value={job.applicationStatus}
                    onChange={(e) =>
                      void handleQuickPatch(job._id, {
                        applicationStatus: e.target.value as JobApplicationStatus,
                      })
                    }
                    className="rounded border border-slate-300 px-2 py-1 text-xs"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={busyId === job._id}
                    onClick={() => void handlePrepareApplication(job)}
                    className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <FileCheck2 className="h-3 w-3" />
                    Prepare
                  </button>

                  <button
                    type="button"
                    disabled={busyId === job._id}
                    onClick={() => void handleEvaluateSingle(job)}
                    className="inline-flex items-center gap-1 rounded border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50"
                  >
                    <Sparkles className="h-3 w-3" />
                    {job.matchSummary ? "Re-score" : "Score"}
                  </button>

                  <button
                    type="button"
                    disabled={busyId === job._id}
                    onClick={() => void handleVerifyAvailability(job)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${busyId === job._id ? "animate-spin" : ""}`} />
                    Verify
                  </button>

                  {job.originalJobUrl !== "Not Available" && (
                    <a
                      href={job.originalJobUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Open
                    </a>
                  )}

                  <Link
                    to={`/jobs/details?id=${job._id}`}
                    className="rounded bg-brand-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-brand-700"
                  >
                    Details
                  </Link>

                  <button
                    type="button"
                    disabled={busyId === job._id}
                    onClick={() => void handleDelete(job)}
                    aria-label={`Delete ${job.internalJobId}`}
                    className="rounded border border-rose-200 p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {meta.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>
            Page {meta.page} of {meta.totalPages} ({meta.total} total)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 bg-white px-3 py-1 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 bg-white px-3 py-1 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
