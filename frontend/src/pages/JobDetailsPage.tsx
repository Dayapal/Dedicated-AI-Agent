import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import type {
  JobApplicationStatus,
  JobAvailability,
  JobDto,
  JobMatchDto,
  JobPriority,
} from "@careerpilot/shared";
import { ArrowLeft, ExternalLink, FileCheck2, RefreshCw, Save, Sparkles } from "lucide-react";
import { apiClient } from "../services/apiClient";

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

export function JobDetailsPage() {
  const { id: routeId } = useParams();
  const [searchParams] = useSearchParams();
  const targetId = routeId ?? searchParams.get("id");

  const [job, setJob] = useState<JobDto | null>(null);
  const [match, setMatch] = useState<JobMatchDto | null>(null);
  const [priority, setPriority] = useState<JobPriority>("Medium");
  const [applicationStatus, setApplicationStatus] = useState<JobApplicationStatus>("Discovered");
  const [jobAvailability, setJobAvailability] = useState<JobAvailability>("Needs Verification");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        let loaded: JobDto | null = null;
        if (targetId) {
          loaded = await apiClient.getJob(targetId);
        } else {
          const list = await apiClient.listJobs({ limit: 1, page: 1 });
          loaded = list.jobs[0] ?? null;
        }
        if (!active) return;
        setJob(loaded);
        if (loaded) {
          setPriority(loaded.priority);
          setApplicationStatus(loaded.applicationStatus);
          setJobAvailability(loaded.jobAvailability);
          setNotes(loaded.notes);
          try {
            const matchReport = await apiClient.getJobMatch(loaded._id);
            if (active) setMatch(matchReport);
          } catch {
            if (active) setMatch(null);
          }
        }
      } catch (err: unknown) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load job details.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [targetId]);

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!job) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.updateJob(job._id, {
        priority,
        applicationStatus,
        jobAvailability,
        notes,
      });
      setJob(updated);
      setNotice("Saved job updates.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save job updates.");
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    if (!job) return;
    setVerifying(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.verifyJobAvailability(job._id);
      setJob(res.job);
      setJobAvailability(res.job.jobAvailability);
      setNotice(`Availability check: ${res.job.jobAvailability} — ${res.reason}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Availability check failed.");
    } finally {
      setVerifying(false);
    }
  };

  const handleEvaluateMatch = async () => {
    if (!job) return;
    setEvaluating(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiClient.evaluateJobMatch(job._id);
      setMatch(result);
      if (job.applicationStatus === "Discovered") {
        setJob({ ...job, applicationStatus: "Analyzed" });
        setApplicationStatus("Analyzed");
      }
      const scoreText = result.overallScore !== null ? `${result.overallScore}/100` : "Unknown";
      setNotice(`Evaluated compatibility: ${scoreText} (${result.classification}).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to evaluate job match.");
    } finally {
      setEvaluating(false);
    }
  };

  const handlePrepareApplication = async () => {
    if (!job) return;
    setPreparing(true);
    setError(null);
    setNotice(null);
    try {
      const prepared = await apiClient.prepareApplication(job._id);
      if (prepared.applicationStatus === "Ready for Review") {
        setJob({ ...job, applicationStatus: "Ready for Review" });
        setApplicationStatus("Ready for Review");
      }
      setNotice(
        `Prepared ${prepared.internalApplicationId} (${prepared.applicationStatus}). Open Application Queue to review & approve.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to prepare application package.");
    } finally {
      setPreparing(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
        Loading job details...
      </div>
    );
  }

  if (!job) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">No Job Selected</h1>
        <p className="mt-1 text-xs text-slate-500">
          Discover or import a job first, or select one from All Jobs.
        </p>
        <div className="mt-4 flex justify-center gap-3">
          <Link to="/jobs" className="text-sm font-medium text-brand-600 hover:underline">
            Go to All Jobs
          </Link>
          <Link to="/job-search" className="text-sm font-medium text-brand-600 hover:underline">
            Go to Job Search
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/jobs"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to All Jobs
        </Link>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={preparing}
            onClick={() => void handlePrepareApplication()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            {preparing ? "Preparing..." : "Prepare Application"}
          </button>
          <button
            type="button"
            disabled={evaluating}
            onClick={() => void handleEvaluateMatch()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {evaluating ? "Evaluating..." : match ? "Re-evaluate Match" : "Evaluate Match"}
          </button>
          <button
            type="button"
            disabled={verifying}
            onClick={() => void handleVerify()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${verifying ? "animate-spin" : ""}`} />
            Verify Availability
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
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                {job.internalJobId}
              </span>
              <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700">
                {job.jobSource}
              </span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {job.jobAvailability}
              </span>
            </div>
            <h1 className="mt-2 text-2xl font-bold text-slate-900">{job.jobTitle}</h1>
            <p className="mt-1 text-sm text-slate-600">
              <strong>{job.companyName}</strong> • {job.jobLocation} • {job.workMode} •{" "}
              {job.employmentType}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {job.originalJobUrl !== "Not Available" && (
              <a
                href={job.originalJobUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Original Posting
              </a>
            )}
            {job.directApplicationUrl !== "Not Available" &&
              job.directApplicationUrl !== job.originalJobUrl && (
                <a
                  href={job.directApplicationUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Apply Link
                </a>
              )}
          </div>
        </div>

        <dl className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["External Job ID", job.externalJobId],
            ["Salary", `${job.salaryDisplay} (${job.salaryCurrency})`],
            ["Experience Required", job.requiredExperienceDisplay],
            ["Qualification", job.requiredQualification],
            ["Posting Date", job.jobPostingDate],
            ["Deadline", job.applicationDeadline],
            ["Date Discovered", new Date(job.dateDiscovered).toLocaleDateString()],
            [
              "Last Verified",
              job.lastVerifiedAt ? new Date(job.lastVerifiedAt).toLocaleString() : "Not Verified",
            ],
            ["Careers Page", job.companyCareersPage],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <dt className="font-medium text-slate-500">{label}</dt>
              <dd className="mt-1 break-all font-semibold text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>

        {job.requiredSkills.length > 0 && (
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Detected Skills</h2>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {job.requiredSkills.map((skill) => (
                <span
                  key={skill}
                  className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700"
                >
                  {skill}
                </span>
              ))}
            </div>
          </div>
        )}

        {job.jobResponsibilities.length > 0 && (
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Extracted Responsibilities</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-700">
              {job.jobResponsibilities.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <h2 className="text-sm font-semibold text-slate-900">Job Description</h2>
          <pre className="mt-2 max-h-96 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 font-sans text-xs leading-relaxed text-slate-800">
            {job.jobDescription || "No job description text available."}
          </pre>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Explainable Compatibility Analysis
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Internal CareerPilot AI compatibility score, not an employer ATS score. Missing or Not
              Disclosed fields are treated neutrally without penalty.
            </p>
          </div>
          {match && (
            <div className="flex items-center gap-2">
              <span className="rounded-lg bg-slate-900 px-3 py-1 text-sm font-bold text-white">
                {match.overallScore !== null ? `${match.overallScore} / 100` : "Unknown"}
              </span>
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800">
                {match.classification}
              </span>
            </div>
          )}
        </div>

        {!match ? (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-600">
            This job has not been evaluated against your active approved resume yet. Click{" "}
            <strong>Evaluate Match</strong> above to compute an explainable weighted breakdown.
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Resume Version:{" "}
                <strong className="text-slate-700">{match.resumeVersionLabel}</strong>
              </span>
              <span>Evaluated: {new Date(match.evaluatedAt).toLocaleString()}</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {match.componentDetails.map((comp) => (
                <div
                  key={comp.key}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold text-slate-800">
                    <span>{comp.label}</span>
                    <span>{comp.weight}%</span>
                  </div>
                  <div className="mt-1.5 text-sm font-bold text-slate-900">
                    {comp.score !== null ? `${comp.score}%` : "Neutral (Unknown)"}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-slate-600">{comp.reason}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                <h3 className="text-xs font-semibold text-emerald-900">
                  Matched Skills ({match.matchedSkills.length})
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {match.matchedSkills.length > 0 ? (
                    match.matchedSkills.map((s) => (
                      <span
                        key={s}
                        className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800"
                      >
                        {s}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">None detected</span>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <h3 className="text-xs font-semibold text-amber-900">
                  Missing Skills ({match.missingSkills.length})
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {match.missingSkills.length > 0 ? (
                    match.missingSkills.map((s) => (
                      <span
                        key={s}
                        className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-medium text-amber-900"
                      >
                        {s}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">No missing skills detected</span>
                  )}
                </div>
              </div>
            </div>

            {match.relevantProjects.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-800">
                  Relevant Projects (Separate from Paid Employment)
                </h3>
                <ul className="mt-2 space-y-1.5 text-xs text-slate-700">
                  {match.relevantProjects.map((proj) => (
                    <li
                      key={proj.name}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                    >
                      <strong>{proj.name}</strong> — {proj.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-800">
                  Mandatory Eligibility Checks
                </h3>
                <ul className="mt-2 space-y-1 text-xs">
                  {match.mandatoryChecks.map((chk) => (
                    <li key={chk.criterion} className="flex items-start gap-2 text-slate-700">
                      <span
                        className={`mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          chk.status === "passed"
                            ? "bg-emerald-100 text-emerald-800"
                            : chk.status === "failed"
                              ? "bg-rose-100 text-rose-800"
                              : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {chk.status}
                      </span>
                      <span>
                        <strong>{chk.criterion}:</strong> {chk.detail}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-800">
                  Eligibility Concerns & Neutral Unknowns
                </h3>
                {match.eligibilityConcerns.length > 0 ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-rose-700">
                    {match.eligibilityConcerns.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-emerald-700">
                    No mandatory eligibility concerns.
                  </p>
                )}
                {match.neutralUnknownFields.length > 0 && (
                  <div className="mt-3">
                    <div className="text-[11px] font-medium text-slate-500">
                      Treated Neutrally (Zero Penalty):
                    </div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[11px] text-slate-600">
                      {match.neutralUnknownFields.map((u, i) => (
                        <li key={i}>{u}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-3">
                <h3 className="text-xs font-semibold text-slate-800">
                  Strengths & Reasons to Apply
                </h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-700">
                  {[...match.profileStrengths, ...match.reasonsToApply].map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-slate-200 p-3">
                <h3 className="text-xs font-semibold text-slate-800">Gaps & Reasons to Skip</h3>
                {match.reasonsToSkip.length > 0 ? (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-700">
                    {match.reasonsToSkip.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">No major concerns identified.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <form
        onSubmit={(e) => void handleSave(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h2 className="text-base font-semibold text-slate-900">Editable Tracking Fields</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="detail-priority" className="block text-xs font-medium text-slate-700">
              Priority
            </label>
            <select
              id="detail-priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as JobPriority)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
          <div>
            <label htmlFor="detail-status" className="block text-xs font-medium text-slate-700">
              Application Status
            </label>
            <select
              id="detail-status"
              value={applicationStatus}
              onChange={(e) => setApplicationStatus(e.target.value as JobApplicationStatus)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="detail-availability"
              className="block text-xs font-medium text-slate-700"
            >
              Job Availability
            </label>
            <select
              id="detail-availability"
              value={jobAvailability}
              onChange={(e) => setJobAvailability(e.target.value as JobAvailability)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              {AVAILABILITIES.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="detail-notes" className="block text-xs font-medium text-slate-700">
            Notes
          </label>
          <textarea
            id="detail-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Personal notes for this role..."
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </form>
    </div>
  );
}
