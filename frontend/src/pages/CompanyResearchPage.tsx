import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { CompanyDto, CompanyVerificationStatus } from "@careerpilot/shared";
import {
  AlertTriangle,
  Building2,
  ExternalLink,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { apiClient } from "../services/apiClient";

export function CompanyResearchPage() {
  const [companies, setCompanies] = useState<CompanyDto[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<CompanyVerificationStatus | "">("");

  const [companyName, setCompanyName] = useState("");
  const [officialWebsite, setOfficialWebsite] = useState("");
  const [careersPage, setCareersPage] = useState("");
  const [linkedinPage, setLinkedinPage] = useState("");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listCompanies({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
      });
      setCompanies(list);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load companies.");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  const handleResearchSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const created = await apiClient.createOrResearchCompany({
        companyName: companyName.trim(),
        officialWebsite: officialWebsite.trim() || undefined,
        careersPage: careersPage.trim() || undefined,
        linkedinPage: linkedinPage.trim() || undefined,
        notes: notes.trim() || undefined,
        runPublicResearch: true,
      });
      setCompanyName("");
      setOfficialWebsite("");
      setCareersPage("");
      setLinkedinPage("");
      setNotes("");
      setNotice(
        `Researched ${created.companyName} (${created.internalCompanyId}) — Status: ${created.verificationStatus}.`,
      );
      await loadCompanies();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Company research failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReResearch = async (company: CompanyDto) => {
    setBusyId(company._id);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiClient.researchCompanyById(company._id);
      setCompanies((prev) => prev.map((c) => (c._id === updated._id ? updated : c)));
      setNotice(`Re-verified ${updated.companyName} — Status: ${updated.verificationStatus}.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Company re-research failed.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (company: CompanyDto) => {
    setBusyId(company._id);
    setError(null);
    try {
      await apiClient.deleteCompany(company._id);
      setNotice(`Removed ${company.companyName} (${company.internalCompanyId}).`);
      await loadCompanies();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to delete company.");
    } finally {
      setBusyId(null);
    }
  };

  const statusBadge = (status: CompanyVerificationStatus) => {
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
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Company Research</h1>
        <p className="mt-1 text-sm text-slate-600">
          Verify public company websites, extract JSON-LD metadata and published careers emails, and
          detect suspicious employer signals without scraping restricted portals.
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
        onSubmit={(e) => void handleResearchSubmit(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">Research Public Company</h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="cmp-name" className="block text-xs font-medium text-slate-700">
              Company Name *
            </label>
            <input
              id="cmp-name"
              required
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Acme Systems"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="cmp-website" className="block text-xs font-medium text-slate-700">
              Official Website (optional)
            </label>
            <input
              id="cmp-website"
              type="url"
              value={officialWebsite}
              onChange={(e) => setOfficialWebsite(e.target.value)}
              placeholder="https://acme.example.com"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="cmp-careers" className="block text-xs font-medium text-slate-700">
              Careers Page (optional)
            </label>
            <input
              id="cmp-careers"
              type="url"
              value={careersPage}
              onChange={(e) => setCareersPage(e.target.value)}
              placeholder="https://acme.example.com/careers"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="cmp-linkedin" className="block text-xs font-medium text-slate-700">
              LinkedIn Page URL (reference only)
            </label>
            <input
              id="cmp-linkedin"
              type="url"
              value={linkedinPage}
              onChange={(e) => setLinkedinPage(e.target.value)}
              placeholder="https://linkedin.com/company/acme"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1">
            <label htmlFor="cmp-notes" className="block text-xs font-medium text-slate-700">
              Notes (optional)
            </label>
            <input
              id="cmp-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Research notes..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Building2 className="h-4 w-4" />
            {submitting ? "Researching..." : "Run Company Research"}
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
            placeholder="Filter companies by name..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          aria-label="Filter by verification status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as CompanyVerificationStatus | "")}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
        >
          <option value="">All Verification Statuses</option>
          <option value="Verified">Verified</option>
          <option value="Needs Verification">Needs Verification</option>
          <option value="Flagged">Flagged</option>
        </select>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
          Loading researched companies...
        </div>
      ) : companies.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">No Researched Companies Yet</h2>
          <p className="mt-1 text-xs text-slate-500">
            Add a company above to run public research and suspicious-employer verification.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {companies.map((company) => (
            <article
              key={company._id}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                      {company.internalCompanyId}
                    </span>
                    {statusBadge(company.verificationStatus)}
                    <span className="rounded bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                      Openings: {company.relevantOpeningsCount}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-base font-semibold text-slate-900">
                    {company.companyName}
                  </h2>
                  <p className="text-xs text-slate-600">
                    Industry: {company.industry} • Size: {company.companySize} • Location:{" "}
                    {company.officeLocation}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {company.officialWebsite !== "Not Available" && (
                    <a
                      href={company.officialWebsite}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Website
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={busyId === company._id}
                    onClick={() => void handleReResearch(company)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${busyId === company._id ? "animate-spin" : ""}`}
                    />
                    Re-verify
                  </button>
                  <button
                    type="button"
                    disabled={busyId === company._id}
                    onClick={() => void handleDelete(company)}
                    aria-label={`Delete ${company.internalCompanyId}`}
                    className="rounded border border-rose-200 p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {company.briefDescription && (
                <p className="text-xs leading-relaxed text-slate-700">{company.briefDescription}</p>
              )}

              {company.suspiciousFlags.length > 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <div className="font-semibold">Suspicious Employer Signals</div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">
                    {company.suspiciousFlags.map((flag, idx) => (
                      <li key={idx}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              <p className="text-[11px] text-slate-500">
                Source: {company.researchSourceUrl} • Last Verified:{" "}
                {company.lastVerifiedAt
                  ? new Date(company.lastVerifiedAt).toLocaleString()
                  : "Not Yet Verified"}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
