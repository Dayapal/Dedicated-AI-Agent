import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { ContactVerificationStatus, RecruiterContactDto } from "@careerpilot/shared";
import {
  AlertTriangle,
  CheckCircle2,
  PlusCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";
import { apiClient } from "../services/apiClient";
import { parseCommaList } from "../utils/commaList";

export function HrContactsPage() {
  const [contacts, setContacts] = useState<RecruiterContactDto[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ContactVerificationStatus | "">("");

  const [companyName, setCompanyName] = useState("");
  const [recruiterName, setRecruiterName] = useState("");
  const [designation, setDesignation] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [profileUrl, setProfileUrl] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [jobIds, setJobIds] = useState("");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listContacts({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
      });
      setContacts(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load HR contacts.");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const handleAddContact = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await apiClient.createOrUpdateContact({
        companyName: companyName.trim(),
        recruiterName: recruiterName.trim() || "Needs Verification",
        designation: designation.trim() || "Not Disclosed",
        officialRecruitmentEmail: email.trim() || undefined,
        publicRecruitmentPhone: phone.trim(),
        recruiterProfileUrl: profileUrl.trim() || undefined,
        contactSourceUrl: sourceUrl.trim() || undefined,
        associatedJobIds: parseCommaList(jobIds),
        verificationStatus: "User Supplied",
        notes: notes.trim(),
      });
      setCompanyName("");
      setRecruiterName("");
      setDesignation("");
      setEmail("");
      setPhone("");
      setProfileUrl("");
      setSourceUrl("");
      setJobIds("");
      setNotes("");
      setNotice(
        `Contact ${res.contact.internalContactId} (${res.contact.companyName}) ${res.outcome}.`,
      );
      await loadContacts();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save contact.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyStatus = async (
    contact: RecruiterContactDto,
    verificationStatus: ContactVerificationStatus,
  ) => {
    setBusyId(contact._id);
    setError(null);
    try {
      const updated = await apiClient.verifyContact(contact._id, { verificationStatus });
      setContacts((prev) => prev.map((c) => (c._id === updated._id ? updated : c)));
      setNotice(`Updated ${updated.internalContactId} to ${updated.verificationStatus}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update verification status.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (contact: RecruiterContactDto) => {
    setBusyId(contact._id);
    setError(null);
    try {
      await apiClient.deleteContact(contact._id);
      setNotice(`Deleted ${contact.internalContactId}.`);
      await loadContacts();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete contact.");
    } finally {
      setBusyId(null);
    }
  };

  const badge = (status: ContactVerificationStatus) => {
    if (status === "Verified") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
          <ShieldCheck className="h-3 w-3" />
          Verified
        </span>
      );
    }
    if (status === "Flagged") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-700">
          <ShieldAlert className="h-3 w-3" />
          Flagged
        </span>
      );
    }
    if (status === "User Supplied") {
      return (
        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
          User Supplied
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-700">
        <AlertTriangle className="h-3 w-3" />
        Needs Verification
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          HR &amp; Recruiter Contacts
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Store deduplicated, intentionally published or user-supplied recruitment contacts.
          Unverified phone numbers remain blank and emails are never guessed.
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
        onSubmit={(e) => void handleAddContact(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Add Verified / Supplied Contact
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="hrc-company" className="block text-xs font-medium text-slate-700">
              Company Name *
            </label>
            <input
              id="hrc-company"
              required
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Acme Systems"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hrc-name" className="block text-xs font-medium text-slate-700">
              Recruiter Name
            </label>
            <input
              id="hrc-name"
              type="text"
              value={recruiterName}
              onChange={(e) => setRecruiterName(e.target.value)}
              placeholder="e.g. Riya Verma"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hrc-designation" className="block text-xs font-medium text-slate-700">
              Designation
            </label>
            <input
              id="hrc-designation"
              type="text"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              placeholder="e.g. Technical Recruiter"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="hrc-email" className="block text-xs font-medium text-slate-700">
              Official Recruitment Email
            </label>
            <input
              id="hrc-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="careers@acme.com"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hrc-phone" className="block text-xs font-medium text-slate-700">
              Public Recruitment Phone (leave blank if unverified)
            </label>
            <input
              id="hrc-phone"
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Blank if unverified"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hrc-jobs" className="block text-xs font-medium text-slate-700">
              Associated Job IDs (comma-separated)
            </label>
            <input
              id="hrc-jobs"
              type="text"
              value={jobIds}
              onChange={(e) => setJobIds(e.target.value)}
              placeholder="JOB-2026-0001"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="hrc-profile-url" className="block text-xs font-medium text-slate-700">
              Recruiter Profile URL
            </label>
            <input
              id="hrc-profile-url"
              type="url"
              value={profileUrl}
              onChange={(e) => setProfileUrl(e.target.value)}
              placeholder="https://linkedin.com/in/..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hrc-source-url" className="block text-xs font-medium text-slate-700">
              Contact Source URL
            </label>
            <input
              id="hrc-source-url"
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://acme.com/careers"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="hrc-notes" className="block text-xs font-medium text-slate-700">
              Notes
            </label>
            <input
              id="hrc-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Source context..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <PlusCircle className="h-4 w-4" />
            {submitting ? "Saving Contact..." : "Save HR Contact"}
          </button>
        </div>
      </form>

      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by recruiter, company, or email..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          aria-label="Filter contacts by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ContactVerificationStatus | "")}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="Verified">Verified</option>
          <option value="User Supplied">User Supplied</option>
          <option value="Needs Verification">Needs Verification</option>
          <option value="Flagged">Flagged</option>
        </select>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading HR contacts...
        </div>
      ) : contacts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">No HR Contacts Recorded</h2>
          <p className="mt-1 text-xs text-slate-500">
            Add a verified or user-supplied recruitment contact above, or run Company Research on a
            company website.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {contacts.map((contact) => (
            <article
              key={contact._id}
              className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                      {contact.internalContactId}
                    </span>
                    {badge(contact.verificationStatus)}
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-slate-900">
                    {contact.recruiterName} — {contact.companyName}
                  </h2>
                  <p className="text-xs text-slate-600">
                    {contact.designation} • Email:{" "}
                    <strong>{contact.officialRecruitmentEmail}</strong> • Phone:{" "}
                    <strong>{contact.publicRecruitmentPhone || "Blank (Unverified)"}</strong>
                  </p>
                  {contact.associatedJobIds.length > 0 && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Associated Jobs: {contact.associatedJobIds.join(", ")}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === contact._id || contact.verificationStatus === "Verified"}
                    onClick={() => void handleVerifyStatus(contact, "Verified")}
                    className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    Mark Verified
                  </button>
                  <button
                    type="button"
                    disabled={busyId === contact._id || contact.verificationStatus === "Flagged"}
                    onClick={() => void handleVerifyStatus(contact, "Flagged")}
                    className="inline-flex items-center gap-1 rounded border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <ShieldAlert className="h-3 w-3" />
                    Flag
                  </button>
                  <button
                    type="button"
                    disabled={busyId === contact._id}
                    onClick={() => void handleDelete(contact)}
                    aria-label={`Delete ${contact.internalContactId}`}
                    className="rounded border border-rose-200 p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {contact.suspiciousFlags.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
                  {contact.suspiciousFlags.join(" • ")}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
