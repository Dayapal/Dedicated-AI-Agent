import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AiStatusDto, ResumeDto, ResumeStructuredData } from "@careerpilot/shared";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FileText,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { apiClient } from "../services/apiClient";
import { AiProposalReviewPanel } from "../components/AiProposalReviewPanel";
import { SkillsCategoryInputs } from "../components/SkillsCategoryInputs";
import { formatCommaList, parseCommaList } from "../utils/commaList";

const MAX_PDF_BYTES = 5 * 1024 * 1024;

function formatLines(items: string[]): string {
  return items.join("\n");
}

function parseLines(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function ResumeManagerPage() {
  const [resumes, setResumes] = useState<ResumeDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draftVersionLabel, setDraftVersionLabel] = useState("");
  const [draftStructured, setDraftStructured] = useState<ResumeStructuredData | null>(null);
  const [viewTab, setViewTab] = useState<"structured" | "raw">("structured");

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadLabel, setUploadLabel] = useState("");
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parsingAi, setParsingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<AiStatusDto | null>(null);
  const [loadedProposalIntoEditor, setLoadedProposalIntoEditor] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectedResume = resumes.find((r) => r._id === selectedId) ?? null;

  const selectResume = useCallback((resume: ResumeDto | null) => {
    setAiError(null);
    setLoadedProposalIntoEditor(false);
    if (!resume) {
      setSelectedId(null);
      setDraftVersionLabel("");
      setDraftStructured(null);
      return;
    }
    setSelectedId(resume._id);
    setDraftVersionLabel(resume.versionLabel);
    setDraftStructured(structuredClone(resume.structuredData));
  }, []);

  const loadResumes = useCallback(
    async (preferredId?: string) => {
      setLoading(true);
      setError(null);
      try {
        const [list, status] = await Promise.all([
          apiClient.listResumes(),
          apiClient.getAiStatus().catch(() => null),
        ]);
        setResumes(list);
        if (status) {
          setAiStatus(status);
        }
        const target =
          (preferredId ? list.find((r) => r._id === preferredId) : undefined) ??
          list.find((r) => r.isActiveApproved) ??
          list[0] ??
          null;
        selectResume(target);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to load resumes.");
      } finally {
        setLoading(false);
      }
    },
    [selectResume],
  );

  useEffect(() => {
    void loadResumes();
  }, [loadResumes]);

  const handleUpload = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!selectedFile) {
      setError("Please select a PDF resume file to upload.");
      return;
    }
    if (selectedFile.size > MAX_PDF_BYTES) {
      setError("Resume PDF exceeds the 5 MB size limit.");
      return;
    }

    setUploading(true);
    try {
      const created = await apiClient.uploadResume(selectedFile, uploadLabel);
      setSelectedFile(null);
      setUploadLabel("");
      const inputEl = document.getElementById("resume-file-input") as HTMLInputElement | null;
      if (inputEl) inputEl.value = "";
      setNotice(`Uploaded "${created.versionLabel}" and extracted local text for your review.`);
      await loadResumes(created._id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to upload resume.");
    } finally {
      setUploading(false);
    }
  };

  const handleUpdate = async (statusOverride?: ResumeDto["verificationStatus"]) => {
    if (!selectedResume || !draftStructured) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.updateResume(selectedResume._id, {
        versionLabel: draftVersionLabel.trim() || selectedResume.versionLabel,
        structuredData: draftStructured,
        ...(statusOverride ? { verificationStatus: statusOverride } : {}),
      });
      setResumes((prev) => prev.map((r) => (r._id === updated._id ? updated : r)));
      selectResume(updated);
      setNotice(
        statusOverride === "Approved"
          ? `Resume "${updated.versionLabel}" verified and marked Approved.`
          : statusOverride === "Archived"
            ? `Resume "${updated.versionLabel}" archived.`
            : `Saved edits to "${updated.versionLabel}".`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update resume.");
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async () => {
    if (!selectedResume) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const activated = await apiClient.activateResume(selectedResume._id);
      await loadResumes(activated._id);
      setNotice(`"${activated.versionLabel}" is now your single Active Approved Resume.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to activate resume.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedResume) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const deletedLabel = selectedResume.versionLabel;
      await apiClient.deleteResume(selectedResume._id);
      setNotice(`Deleted resume version "${deletedLabel}".`);
      await loadResumes();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete resume.");
    } finally {
      setSaving(false);
    }
  };

  const handleParseWithAi = async () => {
    if (!selectedResume) return;
    setParsingAi(true);
    setAiError(null);
    setError(null);
    setNotice(null);
    try {
      const result = await apiClient.parseResumeWithAi(selectedResume._id);
      setResumes((prev) => prev.map((r) => (r._id === result.resume._id ? result.resume : r)));
      selectResume(result.resume);
      setNotice(
        `AI proposal generated for "${result.resume.versionLabel}". Existing saved data and approval status were preserved until you review and accept.`,
      );
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : "AI resume parsing failed.");
    } finally {
      setParsingAi(false);
    }
  };

  const handleLoadProposalIntoEditor = () => {
    if (!selectedResume?.aiProposal) return;
    setDraftStructured(structuredClone(selectedResume.aiProposal.proposedStructuredData));
    setLoadedProposalIntoEditor(true);
    setViewTab("structured");
    setNotice(
      "Loaded AI proposal into the Structured Fields editor below. Edit any field, then click Accept Proposal or Save Edits.",
    );
  };

  const handleAcceptProposal = async () => {
    if (!selectedResume?.aiProposal) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payloadStructured =
        loadedProposalIntoEditor && draftStructured
          ? draftStructured
          : selectedResume.aiProposal.proposedStructuredData;
      const updated = await apiClient.acceptResumeAiProposal(selectedResume._id, {
        versionLabel: draftVersionLabel.trim() || selectedResume.versionLabel,
        structuredData: payloadStructured,
      });
      setResumes((prev) => prev.map((r) => (r._id === updated._id ? updated : r)));
      selectResume(updated);
      setNotice(
        `Applied AI proposal to "${updated.versionLabel}". Status is Pending Review — click Mark Approved or Set Active Approved when ready.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to accept AI proposal.");
    } finally {
      setSaving(false);
    }
  };

  const handleRejectProposal = async () => {
    if (!selectedResume?.aiProposal) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.rejectResumeAiProposal(selectedResume._id);
      setResumes((prev) => prev.map((r) => (r._id === updated._id ? updated : r)));
      selectResume(updated);
      setNotice(
        `Rejected AI proposal for "${updated.versionLabel}". Existing resume data unchanged.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to reject AI proposal.");
    } finally {
      setSaving(false);
    }
  };

  const statusBadge = (resume: ResumeDto) => {
    if (resume.isActiveApproved) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
          <ShieldCheck className="h-3 w-3" />
          Active Approved
        </span>
      );
    }
    if (resume.verificationStatus === "Approved") {
      return (
        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
          Approved
        </span>
      );
    }
    if (resume.verificationStatus === "Archived") {
      return (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
          Archived
        </span>
      );
    }
    return (
      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
        Pending Review
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Resume Manager</h1>
        <p className="mt-1 text-sm text-slate-600">
          Upload PDF resumes, verify locally extracted text, edit structured details without
          fabrication, and approve one active resume version.
        </p>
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
        onSubmit={(e) => void handleUpload(e)}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Upload className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">Upload New Resume Version</h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Strictly validated by MIME type, <code>%PDF-</code> magic bytes, and 5 MB max file size.
          Text is extracted locally in Node.js.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="resume-file-input" className="block text-xs font-medium text-slate-700">
              PDF File *
            </label>
            <input
              id="resume-file-input"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="mt-1 block w-full text-sm text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-brand-700 hover:file:bg-brand-100"
            />
          </div>

          <div>
            <label
              htmlFor="resume-version-label"
              className="block text-xs font-medium text-slate-700"
            >
              Version Label (optional)
            </label>
            <input
              id="resume-version-label"
              type="text"
              value={uploadLabel}
              onChange={(e) => setUploadLabel(e.target.value)}
              placeholder="e.g. v1-fullstack-node"
              maxLength={80}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={uploading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {uploading ? "Extracting PDF..." : "Upload & Extract PDF"}
            </button>
          </div>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-12">
        <section className="space-y-3 lg:col-span-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="text-sm font-semibold text-slate-900">
              Resume Versions ({resumes.length})
            </h2>

            {loading ? (
              <p className="mt-4 text-xs text-slate-500">Loading resume versions...</p>
            ) : resumes.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                No resume versions uploaded yet. Upload a PDF above to get started.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {resumes.map((resume) => {
                  const isSelected = resume._id === selectedId;
                  return (
                    <li key={resume._id}>
                      <button
                        type="button"
                        onClick={() => selectResume(resume)}
                        className={`w-full rounded-lg border p-3 text-left transition ${
                          isSelected
                            ? "border-brand-500 bg-brand-50/40"
                            : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {resume.versionLabel}
                          </span>
                          {statusBadge(resume)}
                        </div>
                        <p className="mt-1 truncate text-xs text-slate-500">{resume.fileName}</p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {Math.max(1, Math.round(resume.fileSizeBytes / 1024))} KB •{" "}
                          {new Date(resume.createdAt).toLocaleDateString()}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        <section className="lg:col-span-8">
          {!selectedResume || !draftStructured ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
              <FileText className="mx-auto h-8 w-8 text-slate-400" />
              <h2 className="mt-3 text-base font-semibold text-slate-900">
                Select or Upload a Resume
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Uploaded resumes start in Pending Review until you verify extracted details and
                approve an active version.
              </p>
            </div>
          ) : (
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-semibold text-slate-900">
                      {selectedResume.versionLabel}
                    </h2>
                    {statusBadge(selectedResume)}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    File: {selectedResume.fileName} • SHA-256:{" "}
                    <code>{selectedResume.fileSha256.slice(0, 12)}</code> • Parse Source:{" "}
                    {selectedResume.parseSource}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleUpdate()}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Save Edits
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleUpdate("Approved")}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Mark Approved
                  </button>
                  <button
                    type="button"
                    disabled={saving || selectedResume.isActiveApproved}
                    onClick={() => void handleActivate()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {selectedResume.isActiveApproved ? "Active Resume" : "Set Active Approved"}
                  </button>
                  <button
                    type="button"
                    disabled={saving || selectedResume.isActiveApproved}
                    onClick={() => void handleUpdate("Archived")}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Archive
                  </button>
                  <button
                    type="button"
                    disabled={saving || selectedResume.isActiveApproved}
                    onClick={() => void handleDelete()}
                    title={
                      selectedResume.isActiveApproved
                        ? "Activate another resume version before deleting this one."
                        : "Delete resume version"
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {selectedResume.extractionWarning && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{selectedResume.extractionWarning}</span>
                </div>
              )}

              <div className="space-y-2 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    <span className="font-semibold text-slate-900">
                      Gemini AI Structured Parsing
                    </span>
                    {aiStatus ? (
                      aiStatus.ready ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                          Enabled ({aiStatus.model})
                        </span>
                      ) : !aiStatus.aiEnabled ? (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          AI Disabled
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          Not Configured (Missing API Key)
                        </span>
                      )
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                        Checking AI Status...
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={
                      parsingAi ||
                      saving ||
                      !aiStatus?.ready ||
                      selectedResume.extractedRawText.trim().length === 0
                    }
                    onClick={() => void handleParseWithAi()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Sparkles className={`h-3.5 w-3.5 ${parsingAi ? "animate-pulse" : ""}`} />
                    {parsingAi ? "Parsing with AI..." : "Parse with AI"}
                  </button>
                </div>
                <p className="text-slate-600">
                  {aiStatus?.externalDisclosure ??
                    "AI parsing sends only locally extracted resume text to Google Gemini via the backend. Local deterministic parsing remains available without an API key."}
                </p>
                {selectedResume.extractedRawText.trim().length === 0 && (
                  <p className="text-amber-800">
                    No selectable text is available in this PDF; AI text parsing is disabled.
                  </p>
                )}
                {aiError && (
                  <div
                    role="alert"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800"
                  >
                    <span>{aiError}</span>
                    <button
                      type="button"
                      disabled={parsingAi}
                      onClick={() => void handleParseWithAi()}
                      className="inline-flex items-center gap-1 rounded border border-rose-300 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Retry Parsing
                    </button>
                  </div>
                )}
              </div>

              {selectedResume.aiProposal && draftStructured && (
                <AiProposalReviewPanel
                  proposal={selectedResume.aiProposal}
                  currentData={selectedResume.structuredData}
                  parsing={parsingAi}
                  saving={saving}
                  onLoadIntoEditor={handleLoadProposalIntoEditor}
                  onAcceptProposal={() => void handleAcceptProposal()}
                  onRejectProposal={() => void handleRejectProposal()}
                  onRetryParse={() => void handleParseWithAi()}
                />
              )}

              <div className="flex border-b border-slate-200 text-sm">
                <button
                  type="button"
                  onClick={() => setViewTab("structured")}
                  className={`border-b-2 px-4 py-2 font-medium ${
                    viewTab === "structured"
                      ? "border-brand-600 text-brand-600"
                      : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
                >
                  Structured Fields
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab("raw")}
                  className={`border-b-2 px-4 py-2 font-medium ${
                    viewTab === "raw"
                      ? "border-brand-600 text-brand-600"
                      : "border-transparent text-slate-500 hover:text-slate-700"
                  }`}
                >
                  Extracted Raw Text
                </button>
              </div>

              {viewTab === "raw" ? (
                <div>
                  <p className="mb-2 text-xs text-slate-500">
                    Verbatim text extracted locally from the PDF file:
                  </p>
                  <textarea
                    readOnly
                    rows={16}
                    value={selectedResume.extractedRawText}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800"
                  />
                </div>
              ) : (
                <div className="space-y-6">
                  <div>
                    <label
                      htmlFor="edit-version-label"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Version Label
                    </label>
                    <input
                      id="edit-version-label"
                      type="text"
                      value={draftVersionLabel}
                      onChange={(e) => setDraftVersionLabel(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                    />
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Personal Details</h3>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      {(
                        [
                          ["fullName", "Full Name"],
                          ["email", "Email"],
                          ["phone", "Phone"],
                          ["location", "Location"],
                          ["headline", "Headline"],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field}>
                          <label className="block text-xs font-medium text-slate-700">
                            {label}
                          </label>
                          <input
                            type="text"
                            value={draftStructured.personalDetails[field]}
                            onChange={(e) =>
                              setDraftStructured({
                                ...draftStructured,
                                personalDetails: {
                                  ...draftStructured.personalDetails,
                                  [field]: e.target.value,
                                },
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
                          />
                        </div>
                      ))}
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-slate-700">
                          Professional Summary
                        </label>
                        <textarea
                          rows={2}
                          value={draftStructured.personalDetails.summary ?? ""}
                          onChange={(e) =>
                            setDraftStructured({
                              ...draftStructured,
                              personalDetails: {
                                ...draftStructured.personalDetails,
                                summary: e.target.value,
                              },
                            })
                          }
                          placeholder="Brief summary supported by resume text"
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-slate-900">
                      Categorized Skills
                    </h3>
                    <SkillsCategoryInputs
                      idPrefix="resume"
                      skills={draftStructured.skillsByCategory}
                      onChange={(skillsByCategory) =>
                        setDraftStructured({ ...draftStructured, skillsByCategory })
                      }
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Professional Employment Experience
                        </h3>
                        <p className="text-xs text-slate-500">
                          Paid/formal employment only. Keep personal or academic projects separate
                          below.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftStructured({
                            ...draftStructured,
                            professionalExperience: [
                              ...draftStructured.professionalExperience,
                              {
                                company: "",
                                role: "",
                                location: "",
                                startDate: "",
                                endDate: "",
                                isCurrent: false,
                                highlights: [],
                              },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Role
                      </button>
                    </div>

                    <div className="mt-3 space-y-3">
                      {draftStructured.professionalExperience.map((item, idx) => (
                        <div
                          key={idx}
                          className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3"
                        >
                          <div className="grid gap-2 sm:grid-cols-3">
                            <input
                              type="text"
                              placeholder="Role / Title"
                              value={item.role}
                              onChange={(e) => {
                                const next = [...draftStructured.professionalExperience];
                                next[idx] = { ...item, role: e.target.value };
                                setDraftStructured({
                                  ...draftStructured,
                                  professionalExperience: next,
                                });
                              }}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Company"
                              value={item.company}
                              onChange={(e) => {
                                const next = [...draftStructured.professionalExperience];
                                next[idx] = { ...item, company: e.target.value };
                                setDraftStructured({
                                  ...draftStructured,
                                  professionalExperience: next,
                                });
                              }}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                            />
                            <div className="flex gap-2">
                              <input
                                type="text"
                                placeholder="Start – End"
                                value={
                                  item.endDate
                                    ? `${item.startDate} - ${item.endDate}`
                                    : item.startDate
                                }
                                onChange={(e) => {
                                  const [start = "", end = ""] = e.target.value
                                    .split("-")
                                    .map((s) => s.trim());
                                  const next = [...draftStructured.professionalExperience];
                                  next[idx] = { ...item, startDate: start, endDate: end };
                                  setDraftStructured({
                                    ...draftStructured,
                                    professionalExperience: next,
                                  });
                                }}
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftStructured({
                                    ...draftStructured,
                                    professionalExperience:
                                      draftStructured.professionalExperience.filter(
                                        (_, i) => i !== idx,
                                      ),
                                  })
                                }
                                className="rounded border border-rose-200 px-2 text-xs text-rose-600 hover:bg-rose-50"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                          <textarea
                            rows={2}
                            placeholder="Highlights (one bullet per line)"
                            value={formatLines(item.highlights)}
                            onChange={(e) => {
                              const next = [...draftStructured.professionalExperience];
                              next[idx] = { ...item, highlights: parseLines(e.target.value) };
                              setDraftStructured({
                                ...draftStructured,
                                professionalExperience: next,
                              });
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Personal &amp; Academic Projects
                        </h3>
                        <p className="text-xs text-slate-500">
                          Tracked distinctly from professional work experience.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftStructured({
                            ...draftStructured,
                            projectsAndAchievements: [
                              ...draftStructured.projectsAndAchievements,
                              {
                                name: "",
                                roleOrContext: "Personal Project",
                                technologies: [],
                                highlights: [],
                                url: "",
                              },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Project
                      </button>
                    </div>

                    <div className="mt-3 space-y-3">
                      {draftStructured.projectsAndAchievements.map((proj, idx) => (
                        <div
                          key={idx}
                          className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3"
                        >
                          <div className="grid gap-2 sm:grid-cols-3">
                            <input
                              type="text"
                              placeholder="Project Name"
                              value={proj.name}
                              onChange={(e) => {
                                const next = [...draftStructured.projectsAndAchievements];
                                next[idx] = { ...proj, name: e.target.value };
                                setDraftStructured({
                                  ...draftStructured,
                                  projectsAndAchievements: next,
                                });
                              }}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Technologies (comma-separated)"
                              value={formatCommaList(proj.technologies)}
                              onChange={(e) => {
                                const next = [...draftStructured.projectsAndAchievements];
                                next[idx] = {
                                  ...proj,
                                  technologies: parseCommaList(e.target.value),
                                };
                                setDraftStructured({
                                  ...draftStructured,
                                  projectsAndAchievements: next,
                                });
                              }}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                            />
                            <div className="flex gap-2">
                              <input
                                type="text"
                                placeholder="Project URL"
                                value={proj.url}
                                onChange={(e) => {
                                  const next = [...draftStructured.projectsAndAchievements];
                                  next[idx] = { ...proj, url: e.target.value };
                                  setDraftStructured({
                                    ...draftStructured,
                                    projectsAndAchievements: next,
                                  });
                                }}
                                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftStructured({
                                    ...draftStructured,
                                    projectsAndAchievements:
                                      draftStructured.projectsAndAchievements.filter(
                                        (_, i) => i !== idx,
                                      ),
                                  })
                                }
                                className="rounded border border-rose-200 px-2 text-xs text-rose-600 hover:bg-rose-50"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            placeholder="Project Description"
                            value={proj.description ?? ""}
                            onChange={(e) => {
                              const next = [...draftStructured.projectsAndAchievements];
                              next[idx] = { ...proj, description: e.target.value };
                              setDraftStructured({
                                ...draftStructured,
                                projectsAndAchievements: next,
                              });
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                          />
                          <textarea
                            rows={2}
                            placeholder="Project highlights (one per line)"
                            value={formatLines(proj.highlights)}
                            onChange={(e) => {
                              const next = [...draftStructured.projectsAndAchievements];
                              next[idx] = { ...proj, highlights: parseLines(e.target.value) };
                              setDraftStructured({
                                ...draftStructured,
                                projectsAndAchievements: next,
                              });
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Qualifications &amp; Certifications
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftStructured({
                            ...draftStructured,
                            qualificationsAndCertifications: [
                              ...draftStructured.qualificationsAndCertifications,
                              { title: "", institution: "", year: "", type: "qualification" },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Entry
                      </button>
                    </div>
                    <div className="mt-3 space-y-2">
                      {draftStructured.qualificationsAndCertifications.map((q, idx) => (
                        <div key={idx} className="grid gap-2 sm:grid-cols-5">
                          <input
                            type="text"
                            placeholder="Degree / Certificate"
                            value={q.title}
                            onChange={(e) => {
                              const next = [...draftStructured.qualificationsAndCertifications];
                              next[idx] = { ...q, title: e.target.value };
                              setDraftStructured({
                                ...draftStructured,
                                qualificationsAndCertifications: next,
                              });
                            }}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs sm:col-span-2"
                          />
                          <input
                            type="text"
                            placeholder="Institution"
                            value={q.institution}
                            onChange={(e) => {
                              const next = [...draftStructured.qualificationsAndCertifications];
                              next[idx] = { ...q, institution: e.target.value };
                              setDraftStructured({
                                ...draftStructured,
                                qualificationsAndCertifications: next,
                              });
                            }}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs"
                          />
                          <input
                            type="text"
                            placeholder="Year"
                            value={q.year}
                            onChange={(e) => {
                              const next = [...draftStructured.qualificationsAndCertifications];
                              next[idx] = { ...q, year: e.target.value };
                              setDraftStructured({
                                ...draftStructured,
                                qualificationsAndCertifications: next,
                              });
                            }}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs"
                          />
                          <div className="flex gap-1">
                            <select
                              value={q.type}
                              onChange={(e) => {
                                const next = [...draftStructured.qualificationsAndCertifications];
                                next[idx] = {
                                  ...q,
                                  type: e.target.value as "qualification" | "certification",
                                };
                                setDraftStructured({
                                  ...draftStructured,
                                  qualificationsAndCertifications: next,
                                });
                              }}
                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                            >
                              <option value="qualification">Qualification</option>
                              <option value="certification">Certification</option>
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftStructured({
                                  ...draftStructured,
                                  qualificationsAndCertifications:
                                    draftStructured.qualificationsAndCertifications.filter(
                                      (_, i) => i !== idx,
                                    ),
                                })
                              }
                              className="rounded border border-rose-200 px-2 text-xs text-rose-600 hover:bg-rose-50"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">Links</h3>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      {(
                        [
                          ["portfolioUrl", "Portfolio URL"],
                          ["linkedinUrl", "LinkedIn URL"],
                          ["githubUrl", "GitHub URL"],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field}>
                          <label className="block text-xs font-medium text-slate-700">
                            {label}
                          </label>
                          <input
                            type="text"
                            value={draftStructured.links[field]}
                            onChange={(e) =>
                              setDraftStructured({
                                ...draftStructured,
                                links: { ...draftStructured.links, [field]: e.target.value },
                              })
                            }
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                          />
                        </div>
                      ))}
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Other URLs (comma-separated)
                        </label>
                        <input
                          type="text"
                          value={formatCommaList(draftStructured.links.otherUrls)}
                          onChange={(e) =>
                            setDraftStructured({
                              ...draftStructured,
                              links: {
                                ...draftStructured.links,
                                otherUrls: parseCommaList(e.target.value),
                              },
                            })
                          }
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
