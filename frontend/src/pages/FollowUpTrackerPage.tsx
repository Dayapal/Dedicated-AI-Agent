import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  ApplicationDto,
  FollowUpDto,
  FollowUpMethod,
  ScheduledJobDto,
  SchedulerOverviewDto,
} from "@careerpilot/shared";
import {
  Activity,
  CheckCircle2,
  Clock,
  FileEdit,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { apiClient } from "../services/apiClient";

export function FollowUpTrackerPage() {
  const [followUps, setFollowUps] = useState<FollowUpDto[]>([]);
  const [applications, setApplications] = useState<ApplicationDto[]>([]);
  const [schedulerOverview, setSchedulerOverview] = useState<SchedulerOverviewDto | null>(null);

  const [selectedAppId, setSelectedAppId] = useState("");
  const [nextFollowUpDate, setNextFollowUpDate] = useState(() =>
    new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
  );
  const [followUpMethod, setFollowUpMethod] = useState<FollowUpMethod>("Email");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyScheduleKey, setBusyScheduleKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fuList, appList, schedOverview] = await Promise.all([
        apiClient.listFollowUps(),
        apiClient.listApplications(),
        apiClient.getSchedulerOverview(),
      ]);
      setFollowUps(fuList);
      setApplications(appList);
      setSchedulerOverview(schedOverview);
      if (appList.length > 0) {
        setSelectedAppId((prev) => prev || appList[0]!._id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load follow-ups and schedules.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateFollowUp = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedAppId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiClient.createFollowUp({
        applicationId: selectedAppId,
        nextFollowUpDate,
        followUpMethod,
        notes: notes.trim(),
      });
      setFollowUps((prev) => [created, ...prev]);
      setNotice(`${created.internalFollowUpId} scheduled for ${created.nextFollowUpDate}.`);
      setNotes("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create follow-up.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateDraft = async (fu: FollowUpDto) => {
    setBusyId(fu._id);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.generateFollowUpDraft(fu._id, {});
      setFollowUps((prev) => prev.map((row) => (row._id === updated._id ? updated : row)));
      setNotice(`${updated.internalFollowUpId} follow-up draft ready for manual review.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate follow-up draft.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCompleteFollowUp = async (fu: FollowUpDto) => {
    setBusyId(fu._id);
    setError(null);
    try {
      const updated = await apiClient.updateFollowUp(fu._id, { followUpStatus: "Completed" });
      setFollowUps((prev) => prev.map((row) => (row._id === updated._id ? updated : row)));
      setNotice(`${updated.internalFollowUpId} marked Completed.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update follow-up.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteFollowUp = async (fu: FollowUpDto) => {
    setBusyId(fu._id);
    setError(null);
    try {
      await apiClient.deleteFollowUp(fu._id);
      setFollowUps((prev) => prev.filter((row) => row._id !== fu._id));
      setNotice(`Removed ${fu.internalFollowUpId}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete follow-up.");
    } finally {
      setBusyId(null);
    }
  };

  const handleScheduleAction = async (
    sched: ScheduledJobDto,
    action: "pause" | "resume" | "trigger",
  ) => {
    setBusyScheduleKey(sched.taskKey);
    setError(null);
    setNotice(null);
    try {
      const updated =
        action === "pause"
          ? await apiClient.pauseSchedule(sched.taskKey)
          : action === "resume"
            ? await apiClient.resumeSchedule(sched.taskKey)
            : await apiClient.triggerSchedule(sched.taskKey);
      setNotice(
        `${updated.label}: ${updated.lastStatus}${updated.lastSummary ? ` — ${updated.lastSummary}` : ""}`,
      );
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Schedule operation failed.");
    } finally {
      setBusyScheduleKey(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Follow-up Tracker &amp; Background Schedules
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manages due follow-ups (automatically stopped on <strong>Rejected</strong> or{" "}
            <strong>Withdrawn</strong> applications) and persistent Redis/BullMQ +{" "}
            <code className="text-xs">node-cron</code> schedules.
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

      {schedulerOverview && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-brand-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Worker Health &amp; Recurring Schedules
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`rounded-full px-2.5 py-0.5 font-semibold ${
                  schedulerOverview.workerOnline
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                }`}
              >
                {schedulerOverview.workerOnline
                  ? "BullMQ Worker Online"
                  : `Worker Offline (${schedulerOverview.activeEngine})`}
              </span>
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-slate-700">
                Redis: {schedulerOverview.redisStatus}
              </span>
            </div>
          </div>

          {schedulerOverview.workerError && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {schedulerOverview.workerError}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4 md:grid-cols-7">
            <div className="rounded bg-slate-50 p-2">
              <div className="font-semibold text-slate-900">
                {schedulerOverview.dailySummary.totalJobs}
              </div>
              <div className="text-[10px] text-slate-500">Total Jobs</div>
            </div>
            <div className="rounded bg-slate-50 p-2">
              <div className="font-semibold text-slate-900">
                {schedulerOverview.dailySummary.newJobsLast24h}
              </div>
              <div className="text-[10px] text-slate-500">New 24h</div>
            </div>
            <div className="rounded bg-slate-50 p-2">
              <div className="font-semibold text-slate-900">
                {schedulerOverview.dailySummary.applicationsSubmitted}
              </div>
              <div className="text-[10px] text-slate-500">Applied</div>
            </div>
            <div className="rounded bg-slate-50 p-2">
              <div className="font-semibold text-slate-900">
                {schedulerOverview.dailySummary.interviewsScheduled}
              </div>
              <div className="text-[10px] text-slate-500">Interviews</div>
            </div>
            <div className="rounded bg-slate-50 p-2">
              <div className="font-semibold text-slate-900">
                {schedulerOverview.dailySummary.followUpsDue}
              </div>
              <div className="text-[10px] text-slate-500">Follow-ups Due</div>
            </div>
            <div className="rounded bg-slate-50 p-2">
              <div className="font-semibold text-slate-900">
                {schedulerOverview.dailySummary.followUpsStopped}
              </div>
              <div className="text-[10px] text-slate-500">Stopped</div>
            </div>
            <div className="rounded bg-slate-50 p-2">
              <div className="font-semibold text-slate-900">
                {schedulerOverview.dailySummary.sheetsConflicts}
              </div>
              <div className="text-[10px] text-slate-500">Sheets Conflicts</div>
            </div>
          </div>

          <div className="space-y-2">
            {schedulerOverview.schedules.map((sched) => {
              const busy = busyScheduleKey === sched.taskKey;
              return (
                <div
                  key={sched.taskKey}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{sched.label}</span>
                      <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                        {sched.cronExpression}
                      </span>
                      <span className="rounded bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                        {sched.paused ? "Paused" : sched.lastStatus}
                      </span>
                    </div>
                    {sched.lastSummary && (
                      <p className="mt-0.5 text-[11px] text-slate-600">{sched.lastSummary}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {sched.paused ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleScheduleAction(sched, "resume")}
                        className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <PlayCircle className="h-3 w-3" />
                        Resume
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleScheduleAction(sched, "pause")}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        <PauseCircle className="h-3 w-3" />
                        Pause
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleScheduleAction(sched, "trigger")}
                      className="inline-flex items-center gap-1 rounded bg-brand-600 px-2.5 py-1 font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                    >
                      Trigger Now
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <form
        onSubmit={(e) => void handleCreateFollowUp(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <Activity className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">Schedule Follow-up Reminder</h2>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="fu-app-select" className="block text-xs font-medium text-slate-700">
              Application
            </label>
            <select
              id="fu-app-select"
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
            <label htmlFor="fu-date" className="block text-xs font-medium text-slate-700">
              Next Follow-up Date
            </label>
            <input
              id="fu-date"
              type="date"
              value={nextFollowUpDate}
              onChange={(e) => setNextFollowUpDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="fu-method" className="block text-xs font-medium text-slate-700">
              Method
            </label>
            <select
              id="fu-method"
              value={followUpMethod}
              onChange={(e) => setFollowUpMethod(e.target.value as FollowUpMethod)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="Email">Email</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Portal">Portal</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            aria-label="Follow-up notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional context or last conversation notes..."
            className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <button
            type="submit"
            disabled={submitting || !selectedAppId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Clock className="h-3.5 w-3.5" />
            {submitting ? "Scheduling..." : "Schedule Follow-up"}
          </button>
        </div>
      </form>

      {followUps.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 shadow-sm">
          No follow-up reminders scheduled yet.
        </div>
      ) : (
        <div className="space-y-4">
          {followUps.map((fu) => {
            const busy = busyId === fu._id;
            const isStopped = fu.followUpStatus === "Stopped";
            return (
              <article
                key={fu._id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-800">
                        {fu.internalFollowUpId}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                        {fu.internalApplicationId}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isStopped
                            ? "bg-rose-100 text-rose-800"
                            : fu.followUpStatus === "Completed"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {fu.followUpStatus}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                        {fu.followUpMethod}
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-base font-semibold text-slate-900">
                      {fu.jobTitle} ({fu.companyName})
                    </h3>
                    <p className="text-xs text-slate-600">
                      Next Follow-up: <strong>{fu.nextFollowUpDate}</strong> • Recruiter:{" "}
                      {fu.recruiterName}
                      {fu.stopReason && (
                        <span className="ml-2 font-semibold text-rose-700">
                          • Stopped ({fu.stopReason})
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isStopped && fu.followUpStatus !== "Completed" && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleGenerateDraft(fu)}
                          className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                        >
                          <FileEdit className="h-3 w-3" />
                          Generate Follow-up Draft
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCompleteFollowUp(fu)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Mark Completed
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteFollowUp(fu)}
                      aria-label={`Delete ${fu.internalFollowUpId}`}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {fu.followUpDraft && (
                  <pre className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-xs leading-relaxed text-slate-800">
                    {fu.followUpDraft}
                  </pre>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
