import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { ApplicationDto, InterviewDto, InterviewMode } from "@careerpilot/shared";
import { CalendarClock, CheckCircle2, ExternalLink, RefreshCw, Trash2 } from "lucide-react";
import { apiClient } from "../services/apiClient";

export function InterviewTrackerPage() {
  const [interviews, setInterviews] = useState<InterviewDto[]>([]);
  const [applications, setApplications] = useState<ApplicationDto[]>([]);

  const [selectedAppId, setSelectedAppId] = useState("");
  const [interviewDate, setInterviewDate] = useState(() =>
    new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
  );
  const [interviewTime, setInterviewTime] = useState("11:00");
  const [timeZone, setTimeZone] = useState("IST");
  const [interviewMode, setInterviewMode] = useState<InterviewMode>("Video");
  const [interviewRound, setInterviewRound] = useState("Technical Round 1");
  const [meetingLink, setMeetingLink] = useState("");
  const [locationOrAddress, setLocationOrAddress] = useState("");

  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ivList, appList] = await Promise.all([
        apiClient.listInterviews(),
        apiClient.listApplications(),
      ]);
      setInterviews(ivList);
      setApplications(appList);
      if (appList.length > 0) {
        setSelectedAppId((prev) => prev || appList[0]!._id);
      }
      const nextFeedback: Record<string, string> = {};
      for (const iv of ivList) {
        nextFeedback[iv._id] = iv.feedback;
      }
      setFeedbackDrafts(nextFeedback);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load interviews.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleScheduleInterview = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedAppId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiClient.createInterview({
        applicationId: selectedAppId,
        interviewDate,
        interviewTime,
        timeZone,
        interviewMode,
        interviewRound: interviewRound.trim() || "Technical Round 1",
        meetingLink: meetingLink.trim() || undefined,
        locationOrAddress: locationOrAddress.trim(),
        generatePrepTopics: true,
      });
      setInterviews((prev) => [created, ...prev]);
      setFeedbackDrafts((prev) => ({ ...prev, [created._id]: created.feedback }));
      setNotice(
        `${created.internalInterviewId} scheduled for ${created.interviewDate} with ${created.preparationTopics.length} prep topic(s).`,
      );
      setMeetingLink("");
      setLocationOrAddress("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to schedule interview.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateInterview = async (
    iv: InterviewDto,
    updates: Parameters<typeof apiClient.updateInterview>[1],
  ) => {
    setBusyId(iv._id);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.updateInterview(iv._id, updates);
      setInterviews((prev) => prev.map((row) => (row._id === updated._id ? updated : row)));
      setNotice(`${updated.internalInterviewId} updated (${updated.interviewStatus}).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update interview.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteInterview = async (iv: InterviewDto) => {
    setBusyId(iv._id);
    setError(null);
    try {
      await apiClient.deleteInterview(iv._id);
      setInterviews((prev) => prev.filter((row) => row._id !== iv._id));
      setNotice(`Deleted ${iv.internalInterviewId}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete interview.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Interview Tracker ({interviews.length})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tracks scheduled rounds, generates verified resume-grounded preparation topics, and
            synchronizes with the Google Sheets <strong>Interview Tracker</strong> worksheet.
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
        onSubmit={(e) => void handleScheduleInterview(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <CalendarClock className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">Schedule Interview Round</h2>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="iv-app-select" className="block text-xs font-medium text-slate-700">
              Application
            </label>
            <select
              id="iv-app-select"
              value={selectedAppId}
              onChange={(e) => setSelectedAppId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              {applications.length === 0 ? (
                <option value="">No applications prepared yet</option>
              ) : (
                applications.map((a) => (
                  <option key={a._id} value={a._id}>
                    {a.internalApplicationId} — {a.jobTitle} ({a.companyName})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="iv-round" className="block text-xs font-medium text-slate-700">
              Interview Round
            </label>
            <input
              id="iv-round"
              type="text"
              value={interviewRound}
              onChange={(e) => setInterviewRound(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="iv-mode" className="block text-xs font-medium text-slate-700">
              Mode
            </label>
            <select
              id="iv-mode"
              value={interviewMode}
              onChange={(e) => setInterviewMode(e.target.value as InterviewMode)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="Video">Video</option>
              <option value="Phone">Phone</option>
              <option value="Onsite">Onsite</option>
            </select>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <div>
            <label htmlFor="iv-date" className="block text-xs font-medium text-slate-700">
              Date
            </label>
            <input
              id="iv-date"
              type="date"
              value={interviewDate}
              onChange={(e) => setInterviewDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="iv-time" className="block text-xs font-medium text-slate-700">
              Time
            </label>
            <input
              id="iv-time"
              type="text"
              value={interviewTime}
              onChange={(e) => setInterviewTime(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="iv-tz" className="block text-xs font-medium text-slate-700">
              Time Zone
            </label>
            <input
              id="iv-tz"
              type="text"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="iv-link" className="block text-xs font-medium text-slate-700">
              Meeting Link (optional)
            </label>
            <input
              id="iv-link"
              type="url"
              value={meetingLink}
              onChange={(e) => setMeetingLink(e.target.value)}
              placeholder="https://meet.example.com/room"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !selectedAppId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            {submitting ? "Scheduling..." : "Schedule Interview"}
          </button>
        </div>
      </form>

      {interviews.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 shadow-sm">
          No interviews scheduled yet.
        </div>
      ) : (
        <div className="space-y-4">
          {interviews.map((iv) => {
            const busy = busyId === iv._id;
            return (
              <article
                key={iv._id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-800">
                        {iv.internalInterviewId}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                        {iv.internalApplicationId}
                      </span>
                      <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-xs font-semibold text-purple-800">
                        {iv.interviewStatus}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                        {iv.interviewMode}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                      {iv.interviewRound} — {iv.jobTitle} ({iv.companyName})
                    </h3>
                    <p className="text-xs text-slate-600">
                      When: <strong>{iv.interviewDate}</strong> at {iv.interviewTime} ({iv.timeZone}
                      ) • Recruiter: {iv.recruiterName}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {iv.meetingLink && (
                      <a
                        href={iv.meetingLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Join Link
                      </a>
                    )}
                    {iv.interviewStatus !== "Completed" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void handleUpdateInterview(iv, { interviewStatus: "Completed" })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        Mark Completed
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteInterview(iv)}
                      aria-label={`Delete ${iv.internalInterviewId}`}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {iv.preparationTopics.length > 0 && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <h4 className="text-xs font-semibold text-slate-800">Preparation Topics</h4>
                    <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-700">
                      {iv.preparationTopics.map((topic, idx) => (
                        <li key={`${iv._id}-topic-${idx}`}>{topic}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    aria-label={`Feedback for ${iv.internalInterviewId}`}
                    type="text"
                    value={feedbackDrafts[iv._id] ?? ""}
                    onChange={(e) =>
                      setFeedbackDrafts((prev) => ({ ...prev, [iv._id]: e.target.value }))
                    }
                    placeholder="Add round notes / interviewer feedback..."
                    className="min-w-[220px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleUpdateInterview(iv, {
                        feedback: feedbackDrafts[iv._id] ?? "",
                      })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Save Feedback
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
