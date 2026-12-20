import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type {
  ApplicationDto,
  ApplicationQueueStatus,
  BrowserFormFillResult,
} from "@careerpilot/shared";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Globe,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { apiClient } from "../services/apiClient";

const STATUS_FILTERS: Array<{ label: string; value: ApplicationQueueStatus | "" }> = [
  { label: "All", value: "" },
  { label: "Needs Clarification", value: "Needs Clarification" },
  { label: "Ready for Review", value: "Ready for Review" },
  { label: "Applied", value: "Applied" },
];

export function ApplicationQueuePage() {
  const [applications, setApplications] = useState<ApplicationDto[]>([]);
  const [statusFilter, setStatusFilter] = useState<ApplicationQueueStatus | "">("");
  const [coverDrafts, setCoverDrafts] = useState<Record<string, string>>({});
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, Record<string, string>>>({});
  const [notesDrafts, setNotesDrafts] = useState<Record<string, string>>({});
  const [fillTargetUrls, setFillTargetUrls] = useState<Record<string, string>>({});
  const [fillPlatforms, setFillPlatforms] = useState<
    Record<string, "browser_mock" | "browser_ats">
  >({});
  const [fillResults, setFillResults] = useState<Record<string, BrowserFormFillResult>>({});

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const hydrateDrafts = (list: ApplicationDto[]) => {
    const covers: Record<string, string> = {};
    const answers: Record<string, Record<string, string>> = {};
    const notes: Record<string, string> = {};
    for (const app of list) {
      covers[app._id] = app.coverLetterText;
      notes[app._id] = app.notes;
      const perQuestion: Record<string, string> = {};
      for (const item of app.screeningAnswers) {
        perQuestion[item.question] = item.answer;
      }
      answers[app._id] = perQuestion;
    }
    setCoverDrafts(covers);
    setAnswerDrafts(answers);
    setNotesDrafts(notes);
  };

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listApplications(
        statusFilter ? { status: statusFilter } : undefined,
      );
      setApplications(list);
      hydrateDrafts(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load application queue.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  const replaceInList = (updated: ApplicationDto) => {
    setApplications((prev) => prev.map((a) => (a._id === updated._id ? updated : a)));
    setCoverDrafts((prev) => ({ ...prev, [updated._id]: updated.coverLetterText }));
    setNotesDrafts((prev) => ({ ...prev, [updated._id]: updated.notes }));
    const perQuestion: Record<string, string> = {};
    for (const item of updated.screeningAnswers) {
      perQuestion[item.question] = item.answer;
    }
    setAnswerDrafts((prev) => ({ ...prev, [updated._id]: perQuestion }));
  };

  const handleSaveClarifications = async (event: FormEvent, app: ApplicationDto) => {
    event.preventDefault();
    setBusyId(app._id);
    setError(null);
    setNotice(null);
    try {
      const perQuestion = answerDrafts[app._id] ?? {};
      const submittedAnswers = Object.entries(perQuestion)
        .filter(([, ans]) => ans.trim().length > 0)
        .map(([question, answer]) => ({ question, answer: answer.trim() }));

      const updated = await apiClient.clarifyApplication(app._id, {
        answers: submittedAnswers,
        coverLetterText: coverDrafts[app._id],
        notes: notesDrafts[app._id],
      });
      replaceInList(updated);
      setNotice(
        `${updated.internalApplicationId} updated — status is now "${updated.applicationStatus}".`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save clarifications.");
    } finally {
      setBusyId(null);
    }
  };

  const handleApprove = async (app: ApplicationDto) => {
    setBusyId(app._id);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.approveApplication(app._id, {
        decisionNotes: "Approved manually via Application Queue.",
      });
      replaceInList(updated);
      setNotice(
        `${updated.internalApplicationId} approved for ${updated.submissionMode} (no external submission triggered automatically).`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to approve application package.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmSubmitted = async (app: ApplicationDto) => {
    setBusyId(app._id);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.confirmApplicationSubmitted(app._id, {
        submissionMode: "ManualHandoff",
        confirmationNotes: "Confirmed submitted manually by user.",
      });
      replaceInList(updated);
      setNotice(`${updated.internalApplicationId} recorded as Applied (User Confirmed).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record submission confirmation.");
    } finally {
      setBusyId(null);
    }
  };

  const handleBrowserFill = async (app: ApplicationDto, submit: boolean) => {
    setBusyId(app._id);
    setError(null);
    setNotice(null);
    try {
      const platform = fillPlatforms[app._id] ?? "browser_mock";
      const customUrl = (fillTargetUrls[app._id] ?? "").trim();
      const result = await apiClient.fillBrowserForm(app._id, {
        platform,
        targetUrl: customUrl || undefined,
        submit,
        headless: true,
      });
      setFillResults((prev) => ({ ...prev, [app._id]: result }));
      setNotice(`${app.internalApplicationId}: ${result.status} (${result.detail})`);
      if (result.submitted) {
        await loadApplications();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Playwright form fill failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (app: ApplicationDto) => {
    setBusyId(app._id);
    setError(null);
    try {
      await apiClient.deleteApplication(app._id);
      setNotice(`Removed ${app.internalApplicationId}.`);
      await loadApplications();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete application.");
    } finally {
      setBusyId(null);
    }
  };

  const statusPill = (status: ApplicationQueueStatus) => {
    if (status === "Applied") return "bg-emerald-100 text-emerald-800";
    if (status === "Ready for Review") return "bg-amber-100 text-amber-800";
    if (status === "Needs Clarification") return "bg-rose-100 text-rose-800";
    return "bg-slate-100 text-slate-700";
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Application Queue ({applications.length})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Review tailored cover letters and verified screening answers before granting approval.
            No external application is ever submitted automatically without explicit confirmation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/jobs"
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Browse All Jobs
          </Link>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadApplications()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUS_FILTERS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => setStatusFilter(item.value)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              statusFilter === item.value
                ? "bg-brand-600 text-white"
                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </button>
        ))}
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

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading prepared application packages...
        </div>
      ) : applications.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">No Prepared Applications Yet</h2>
          <p className="mt-1 text-xs text-slate-500">
            Open any job on All Jobs or Job Details and click <strong>Prepare Application</strong>{" "}
            to generate a tailored cover letter and verified screening answers.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {applications.map((app) => {
            const busy = busyId === app._id;
            const hasUnanswered = app.unansweredQuestions.length > 0;
            const targetUrl =
              app.directApplicationUrl !== "Not Available"
                ? app.directApplicationUrl
                : app.originalJobUrl;

            return (
              <form
                key={app._id}
                onSubmit={(e) => void handleSaveClarifications(e, app)}
                className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                        {app.internalApplicationId}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                        {app.internalJobId}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusPill(
                          app.applicationStatus,
                        )}`}
                      >
                        {app.applicationStatus}
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                        Cover Letter: {app.coverLetterStatus}
                      </span>
                      {app.approvalStatus === "Approved" && (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                          Package Approved
                        </span>
                      )}
                    </div>
                    <h2 className="mt-2 text-lg font-semibold text-slate-900">
                      <Link to={`/jobs/details?id=${app.jobId}`} className="hover:text-brand-600">
                        {app.jobTitle}
                      </Link>{" "}
                      <span className="text-sm font-normal text-slate-600">
                        at <strong>{app.companyName}</strong>
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500">
                      Resume Version: <strong>{app.resumeVersionLabel}</strong> • Mode:{" "}
                      {app.submissionMode} • Confirmation: {app.applicationConfirmation}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {targetUrl !== "Not Available" && (
                      <a
                        href={targetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Posting
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(app)}
                      aria-label={`Delete ${app.internalApplicationId}`}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {hasUnanswered && (
                  <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <strong>Clarification Required:</strong> {app.unansweredQuestions.length}{" "}
                      required screening question(s) have no verified answer in your profile or
                      approved resume. Supply answers below and click{" "}
                      <strong>Save Answers &amp; Draft</strong> before approval.
                    </div>
                  </div>
                )}

                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                    Screening Questions ({app.screeningAnswers.length})
                  </h3>
                  <div className="mt-2 space-y-2.5">
                    {app.screeningAnswers.map((item) => {
                      const draftVal = answerDrafts[app._id]?.[item.question] ?? "";
                      const needsInput = item.status === "Needs Clarification";
                      return (
                        <div
                          key={item.question}
                          className={`rounded-lg border p-3 ${
                            needsInput
                              ? "border-rose-200 bg-rose-50/40"
                              : "border-slate-200 bg-slate-50"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label
                              htmlFor={`q-${app._id}-${item.key}`}
                              className="text-xs font-semibold text-slate-900"
                            >
                              {item.question}
                            </label>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                needsInput
                                  ? "bg-rose-100 text-rose-800"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {item.status} • {item.sourceFact}
                            </span>
                          </div>
                          <input
                            id={`q-${app._id}-${item.key}`}
                            type="text"
                            value={draftVal}
                            onChange={(e) =>
                              setAnswerDrafts((prev) => ({
                                ...prev,
                                [app._id]: {
                                  ...(prev[app._id] ?? {}),
                                  [item.question]: e.target.value,
                                },
                              }))
                            }
                            placeholder={
                              needsInput ? "Enter your verified answer for this question..." : ""
                            }
                            className="mt-1.5 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={`cover-${app._id}`}
                    className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
                  >
                    Tailored Cover Letter (Editable)
                  </label>
                  <textarea
                    id={`cover-${app._id}`}
                    rows={7}
                    value={coverDrafts[app._id] ?? ""}
                    onChange={(e) =>
                      setCoverDrafts((prev) => ({ ...prev, [app._id]: e.target.value }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 font-sans text-xs leading-relaxed"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`notes-${app._id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Review Notes
                  </label>
                  <input
                    id={`notes-${app._id}`}
                    type="text"
                    value={notesDrafts[app._id] ?? ""}
                    onChange={(e) =>
                      setNotesDrafts((prev) => ({ ...prev, [app._id]: e.target.value }))
                    }
                    placeholder="Personal checklist or manual handoff notes..."
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Globe className="h-3.5 w-3.5 text-brand-600" />
                      Playwright Form Fill Assistant
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Browser platform for ${app.internalApplicationId}`}
                        value={fillPlatforms[app._id] ?? "browser_mock"}
                        onChange={(e) =>
                          setFillPlatforms((prev) => ({
                            ...prev,
                            [app._id]: e.target.value as "browser_mock" | "browser_ats",
                          }))
                        }
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="browser_mock">Local Mock Portal</option>
                        <option value="browser_ats">Permitted ATS</option>
                      </select>
                      <button
                        type="button"
                        disabled={busy || hasUnanswered || app.applicationStatus === "Applied"}
                        onClick={() => void handleBrowserFill(app, false)}
                        className="rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-50"
                      >
                        Fill Form (Review Pause)
                      </button>
                      <button
                        type="button"
                        disabled={
                          busy ||
                          hasUnanswered ||
                          app.applicationStatus === "Applied" ||
                          app.approvalStatus !== "Approved"
                        }
                        onClick={() => void handleBrowserFill(app, true)}
                        className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        Submit via Browser
                      </button>
                    </div>
                  </div>
                  <input
                    type="url"
                    value={fillTargetUrls[app._id] ?? ""}
                    onChange={(e) =>
                      setFillTargetUrls((prev) => ({ ...prev, [app._id]: e.target.value }))
                    }
                    placeholder={
                      targetUrl !== "Not Available"
                        ? `Target URL override (default: ${targetUrl})`
                        : "Enter allowlisted target URL (e.g. http://localhost:4100/jobs/demo-role/apply)"
                    }
                    className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                  />
                  {fillResults[app._id] && (
                    <div className="rounded border border-slate-200 bg-white p-2.5 text-xs text-slate-700 space-y-1">
                      <div>
                        <strong>{fillResults[app._id]!.status}</strong> (
                        {fillResults[app._id]!.pauseReason}) — {fillResults[app._id]!.detail}
                      </div>
                      {fillResults[app._id]!.unknownFields.length > 0 && (
                        <div className="text-rose-700">
                          Unknown fields paused: {fillResults[app._id]!.unknownFields.join(", ")}
                        </div>
                      )}
                      {fillResults[app._id]!.validationErrors.length > 0 && (
                        <div className="text-rose-700">
                          Validation errors: {fillResults[app._id]!.validationErrors.join("; ")}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Answers &amp; Draft
                  </button>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy || hasUnanswered || app.applicationStatus === "Applied"}
                      onClick={() => void handleApprove(app)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      <FileCheck2 className="h-3.5 w-3.5" />
                      Approve Review Package
                    </button>

                    {app.applicationStatus !== "Applied" && (
                      <button
                        type="button"
                        disabled={busy || hasUnanswered}
                        onClick={() => void handleConfirmSubmitted(app)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirm Submitted (Applied)
                      </button>
                    )}
                  </div>
                </div>
              </form>
            );
          })}
        </div>
      )}
    </div>
  );
}
