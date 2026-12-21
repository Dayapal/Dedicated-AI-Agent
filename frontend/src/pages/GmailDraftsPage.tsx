import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type { CommunicationDraftDto, JobDto } from "@careerpilot/shared";
import { CheckCircle2, Mail, Paperclip, RefreshCw, Send, Trash2 } from "lucide-react";
import { apiClient } from "../services/apiClient";

export function GmailDraftsPage() {
  const [drafts, setDrafts] = useState<CommunicationDraftDto[]>([]);
  const [jobs, setJobs] = useState<JobDto[]>([]);

  const [selectedJobId, setSelectedJobId] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [customSubject, setCustomSubject] = useState("");
  const [attachResume, setAttachResume] = useState(true);
  const [createInGmail, setCreateInGmail] = useState(true);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [draftList, jobsRes] = await Promise.all([
        apiClient.listGmailDrafts(),
        apiClient.listJobs({ limit: 50, page: 1 }),
      ]);
      setDrafts(draftList);
      setJobs(jobsRes.jobs);
      if (jobsRes.jobs.length > 0) {
        setSelectedJobId((prev) => prev || jobsRes.jobs[0]!._id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load Gmail drafts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleGenerate = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedJobId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiClient.generateGmailDraft(selectedJobId, {
        recipientEmail: recipientEmail.trim() || undefined,
        customSubject: customSubject.trim() || undefined,
        attachResume,
        createInGmail,
      });
      setDrafts((prev) => [created, ...prev]);
      setNotice(
        `${created.internalDraftId}: ${created.draftStatus}${created.gmailDraftId ? ` (Gmail ID: ${created.gmailDraftId})` : ""}. Sent status remains "${created.sentStatus}".`,
      );
      setRecipientEmail("");
      setCustomSubject("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate Gmail draft.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePushRemote = async (draft: CommunicationDraftDto) => {
    setBusyId(draft._id);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.pushGmailDraftRemote(draft._id);
      setDrafts((prev) => prev.map((d) => (d._id === updated._id ? updated : d)));
      setNotice(`${updated.internalDraftId} created in Gmail Drafts (${updated.gmailDraftId}).`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to push draft to Gmail.");
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkSent = async (draft: CommunicationDraftDto) => {
    setBusyId(draft._id);
    setError(null);
    setNotice(null);
    try {
      const nextStatus = draft.sentStatus === "Not Sent" ? "User Marked Sent" : "Not Sent";
      const updated = await apiClient.updateDraftStatus(draft._id, { sentStatus: nextStatus });
      setDrafts((prev) => prev.map((d) => (d._id === updated._id ? updated : d)));
      setNotice(`${updated.internalDraftId} updated to "${updated.sentStatus}".`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update draft status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (draft: CommunicationDraftDto) => {
    setBusyId(draft._id);
    setError(null);
    try {
      await apiClient.deleteDraft(draft._id);
      setDrafts((prev) => prev.filter((d) => d._id !== draft._id));
      setNotice(`Removed ${draft.internalDraftId}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete draft.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Gmail Drafts ({drafts.length})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Creates Gmail Drafts via least-privilege <code className="text-xs">gmail.compose</code>{" "}
            with your approved PDF resume attached. Emails are <strong>never</strong> sent
            automatically.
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
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <span>{error}</span>
          {/oauth|google|expired|connected|scope/i.test(error) && (
            <Link
              to="/integrations/google-sheets"
              className="rounded bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-800"
            >
              Reconnect Google OAuth
            </Link>
          )}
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
        onSubmit={(e) => void handleGenerate(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <Mail className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">Generate New Gmail Draft</h2>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="gmail-job-select" className="block text-xs font-medium text-slate-700">
              Target Job
            </label>
            <select
              id="gmail-job-select"
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              {jobs.length === 0 ? (
                <option value="">No jobs available — discover/import first</option>
              ) : (
                jobs.map((j) => (
                  <option key={j._id} value={j._id}>
                    {j.internalJobId} — {j.jobTitle} ({j.companyName})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="gmail-recipient" className="block text-xs font-medium text-slate-700">
              Verified Recipient Email (optional if HR contact linked)
            </label>
            <input
              id="gmail-recipient"
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="recruiting@company.com"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="gmail-subject" className="block text-xs font-medium text-slate-700">
              Custom Subject (optional)
            </label>
            <input
              id="gmail-subject"
              type="text"
              value={customSubject}
              onChange={(e) => setCustomSubject(e.target.value)}
              placeholder="Defaults to role + internal job ID"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={attachResume}
                onChange={(e) => setAttachResume(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Attach Active Approved PDF Resume
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={createInGmail}
                onChange={(e) => setCreateInGmail(e.target.checked)}
                className="rounded border-slate-300 text-brand-600"
              />
              Create Draft Directly in Gmail (`gmail.compose`)
            </label>
          </div>

          <button
            type="submit"
            disabled={submitting || !selectedJobId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Mail className="h-3.5 w-3.5" />
            {submitting ? "Generating..." : "Create Gmail Draft"}
          </button>
        </div>
      </form>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading Gmail drafts...
        </div>
      ) : drafts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">No Gmail Drafts Yet</h2>
          <p className="mt-1 text-xs text-slate-500">
            Select a job above and click <strong>Create Gmail Draft</strong> to compose a draft with
            your approved resume attached.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {drafts.map((draft) => {
            const busy = busyId === draft._id;
            return (
              <article
                key={draft._id}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700">
                        {draft.internalDraftId}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                        {draft.internalJobId}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          draft.draftStatus === "Created in Gmail"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {draft.draftStatus}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          draft.sentStatus === "User Marked Sent"
                            ? "bg-indigo-100 text-indigo-800"
                            : "bg-slate-200 text-slate-700"
                        }`}
                      >
                        {draft.sentStatus}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-semibold text-slate-900">{draft.subject}</h3>
                    <p className="text-xs text-slate-600">
                      To: <strong>{draft.recipientAddressOrPhone}</strong> ({draft.recruiterName}) •{" "}
                      {draft.jobTitle} at {draft.companyName}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                      {draft.resumeAttached && (
                        <span className="inline-flex items-center gap-1">
                          <Paperclip className="h-3 w-3" />
                          Attached: {draft.resumeVersionLabel}
                        </span>
                      )}
                      {draft.gmailDraftId && <span>Gmail Draft ID: {draft.gmailDraftId}</span>}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {draft.draftStatus !== "Created in Gmail" && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePushRemote(draft)}
                        className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" />
                        Push to Gmail
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleMarkSent(draft)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {draft.sentStatus === "Not Sent" ? "Mark Sent Manually" : "Mark Not Sent"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(draft)}
                      aria-label={`Delete ${draft.internalDraftId}`}
                      className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <pre className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-xs leading-relaxed text-slate-800">
                  {draft.bodyText}
                </pre>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
