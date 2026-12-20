import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { CommunicationDraftDto, JobDto } from "@careerpilot/shared";
import { CheckCircle2, ExternalLink, MessageSquare, RefreshCw, Trash2 } from "lucide-react";
import { apiClient } from "../services/apiClient";

export function WhatsAppDraftsPage() {
  const [drafts, setDrafts] = useState<CommunicationDraftDto[]>([]);
  const [jobs, setJobs] = useState<JobDto[]>([]);

  const [selectedJobId, setSelectedJobId] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [customMessage, setCustomMessage] = useState("");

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
        apiClient.listWhatsappDrafts(),
        apiClient.listJobs({ limit: 50, page: 1 }),
      ]);
      setDrafts(draftList);
      setJobs(jobsRes.jobs);
      if (jobsRes.jobs.length > 0) {
        setSelectedJobId((prev) => prev || jobsRes.jobs[0]!._id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load WhatsApp drafts.");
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
      const created = await apiClient.generateWhatsappDraft(selectedJobId, {
        recipientPhone: recipientPhone.trim() || undefined,
        customMessage: customMessage.trim() || undefined,
      });
      setDrafts((prev) => [created, ...prev]);
      setNotice(
        `${created.internalDraftId} ready to open via official wa.me link. Sent status remains "${created.sentStatus}".`,
      );
      setRecipientPhone("");
      setCustomMessage("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate WhatsApp draft.");
    } finally {
      setSubmitting(false);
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
      setError(err instanceof Error ? err.message : "Failed to update WhatsApp sent status.");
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
      setError(err instanceof Error ? err.message : "Failed to delete WhatsApp draft.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            WhatsApp Drafts ({drafts.length})
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Generates official <code className="text-xs">https://wa.me/...</code> click-to-chat
            links from verified or explicitly supplied recruitment phone numbers only. Messages are{" "}
            <strong>never</strong> sent automatically.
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
        onSubmit={(e) => void handleGenerate(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
          <MessageSquare className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Generate WhatsApp Click-to-Chat
          </h2>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label
              htmlFor="whatsapp-job-select"
              className="block text-xs font-medium text-slate-700"
            >
              Target Job
            </label>
            <select
              id="whatsapp-job-select"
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
            <label htmlFor="whatsapp-phone" className="block text-xs font-medium text-slate-700">
              Verified Recruitment Phone (optional if verified HR contact linked)
            </label>
            <input
              id="whatsapp-phone"
              type="tel"
              value={recipientPhone}
              onChange={(e) => setRecipientPhone(e.target.value)}
              placeholder="+1 415 555 0199"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="whatsapp-message" className="block text-xs font-medium text-slate-700">
            Custom Outreach Message (optional — defaults to approved profile + resume summary)
          </label>
          <textarea
            id="whatsapp-message"
            rows={3}
            value={customMessage}
            onChange={(e) => setCustomMessage(e.target.value)}
            placeholder="Optional personalized note grounded in your approved resume..."
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting || !selectedJobId}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            {submitting ? "Generating..." : "Generate WhatsApp Draft"}
          </button>
        </div>
      </form>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading WhatsApp drafts...
        </div>
      ) : drafts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">No WhatsApp Drafts Yet</h2>
          <p className="mt-1 text-xs text-slate-500">
            Select a job with a verified HR phone number above (or supply a verified number) and
            click <strong>Generate WhatsApp Draft</strong>.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {drafts.map((draft) => {
            const busy = busyId === draft._id;
            const validWaUrl =
              draft.whatsappClickToChatUrl &&
              draft.whatsappClickToChatUrl.startsWith("https://wa.me/")
                ? draft.whatsappClickToChatUrl
                : null;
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
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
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
                    <h3 className="mt-2 text-base font-semibold text-slate-900">
                      {draft.jobTitle} at {draft.companyName}
                    </h3>
                    <p className="text-xs text-slate-600">
                      Verified Number: <strong>{draft.recipientAddressOrPhone}</strong> (
                      {draft.recruiterName})
                    </p>
                    {validWaUrl && (
                      <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                        {validWaUrl}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {validWaUrl && (
                      <a
                        href={validWaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open in WhatsApp
                      </a>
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
