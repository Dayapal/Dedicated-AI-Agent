import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import type {
  JobIngestionSummary,
  JobSource,
  JobWorkMode,
  JobEmploymentType,
} from "@careerpilot/shared";
import {
  Briefcase,
  Compass,
  FileUp,
  Globe,
  MailCheck,
  PlusCircle,
  ShieldCheck,
} from "lucide-react";
import { apiClient } from "../services/apiClient";
import { parseCommaList } from "../utils/commaList";

const ALERT_SOURCES: JobSource[] = [
  "JobAlert",
  "LinkedIn",
  "Naukri",
  "Instahyre",
  "WorkIndia",
  "GoogleJobs",
];

const MANUAL_SOURCES: JobSource[] = [
  "ManualImport",
  "CareerPage",
  "LinkedIn",
  "Naukri",
  "Instahyre",
  "WorkIndia",
  "GoogleJobs",
];

export function JobSearchPage() {
  // ATS Discovery State
  const [greenhouseInput, setGreenhouseInput] = useState("");
  const [leverInput, setLeverInput] = useState("");
  const [leverRegion, setLeverRegion] = useState<"us" | "eu">("us");
  const [careerUrlsInput, setCareerUrlsInput] = useState("");
  const [maxJobs, setMaxJobs] = useState<string>("25");
  const [discovering, setDiscovering] = useState(false);

  // Manual Import State
  const [manualUrl, setManualUrl] = useState("");
  const [manualCompany, setManualCompany] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualLocation, setManualLocation] = useState("");
  const [manualSource, setManualSource] = useState<JobSource>("ManualImport");
  const [manualWorkMode, setManualWorkMode] = useState<JobWorkMode | "">("");
  const [manualEmploymentType, setManualEmploymentType] = useState<JobEmploymentType | "">("");
  const [manualSalary, setManualSalary] = useState("");
  const [manualExperience, setManualExperience] = useState("");
  const [manualDescription, setManualDescription] = useState("");
  const [fetchUrlMetadata, setFetchUrlMetadata] = useState(true);
  const [importingManual, setImportingManual] = useState(false);

  // Alert / EML Import State
  const [alertSource, setAlertSource] = useState<JobSource>("JobAlert");
  const [alertDefaultCompany, setAlertDefaultCompany] = useState("");
  const [alertContent, setAlertContent] = useState("");
  const [importingAlert, setImportingAlert] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<JobIngestionSummary | null>(null);

  const handleDiscover = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLastSummary(null);

    const greenhouseBoards = parseCommaList(greenhouseInput);
    const leverCompanies = parseCommaList(leverInput).map((handle) => ({
      handle,
      region: leverRegion,
    }));
    const careerPageUrls = careerUrlsInput
      .split("\n")
      .map((u) => u.trim())
      .filter(Boolean);

    if (
      greenhouseBoards.length === 0 &&
      leverCompanies.length === 0 &&
      careerPageUrls.length === 0
    ) {
      setError(
        "Enter at least one Greenhouse board token, Lever company handle, or Career Page URL.",
      );
      return;
    }

    setDiscovering(true);
    try {
      const summary = await apiClient.discoverJobs({
        greenhouseBoards,
        leverCompanies,
        careerPageUrls,
        maxJobs: maxJobs ? Number(maxJobs) : undefined,
      });
      setLastSummary(summary);
      setNotice(
        `Discovery complete: ${summary.discovered} found, ${summary.created} created, ${summary.updated} updated.`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to run ATS discovery.");
    } finally {
      setDiscovering(false);
    }
  };

  const handleManualImport = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLastSummary(null);
    setImportingManual(true);

    try {
      const result = await apiClient.importManualJob({
        originalJobUrl: manualUrl.trim() || undefined,
        companyName: manualCompany.trim() || undefined,
        jobTitle: manualTitle.trim() || undefined,
        jobLocation: manualLocation.trim() || undefined,
        jobSource: manualSource,
        workMode: manualWorkMode || undefined,
        employmentType: manualEmploymentType || undefined,
        salaryDisplay: manualSalary.trim() || undefined,
        requiredExperienceDisplay: manualExperience.trim() || undefined,
        jobDescription: manualDescription.trim() || undefined,
        priority: "Medium",
        fetchUrlMetadata,
      });

      setLastSummary({
        discovered: 1,
        created: result.outcome === "created" ? 1 : 0,
        updated: result.outcome === "updated" ? 1 : 0,
        skipped: 0,
        errors: result.warnings,
        jobs: [result.job],
      });
      setNotice(
        `Job ${result.job.internalJobId} (${result.job.jobTitle} at ${result.job.companyName}) ${result.outcome}.`,
      );
      setManualUrl("");
      setManualTitle("");
      setManualDescription("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Manual job import failed.");
    } finally {
      setImportingManual(false);
    }
  };

  const handleAlertFileSelect = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setAlertContent(text);
  };

  const handleAlertImport = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setLastSummary(null);
    setImportingAlert(true);

    try {
      const summary = await apiClient.importJobAlert({
        source: alertSource,
        content: alertContent,
        defaultCompanyName: alertDefaultCompany.trim() || undefined,
      });
      setLastSummary(summary);
      setNotice(
        `Alert parsed: ${summary.discovered} jobs extracted, ${summary.created} created, ${summary.updated} updated.`,
      );
      setAlertContent("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to import job alert.");
    } finally {
      setImportingAlert(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Job Search &amp; Import
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Discover jobs via official public ATS APIs (Greenhouse &amp; Lever), permitted JSON-LD
            career pages, manual imports, and user-supplied job alerts.
          </p>
        </div>
        <Link
          to="/jobs"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Briefcase className="h-4 w-4 text-brand-600" />
          View All Jobs
        </Link>
      </div>

      <div className="flex items-start gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs text-indigo-900">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
        <div>
          <strong>Policy-Compliant Discovery:</strong> Greenhouse and Lever adapters query official
          public JSON APIs. LinkedIn, Naukri, Instahyre, WorkIndia, and Google Search are never
          scraped automatically — import opportunities from those platforms via the Job Alert /
          <code>.eml</code> or Manual Import panels below.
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

      {lastSummary && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Ingestion Summary</h2>
            <span className="text-xs text-slate-600">
              Discovered: <strong>{lastSummary.discovered}</strong> • Created:{" "}
              <strong className="text-emerald-700">{lastSummary.created}</strong> • Updated:{" "}
              <strong className="text-indigo-700">{lastSummary.updated}</strong> • Skipped:{" "}
              <strong>{lastSummary.skipped}</strong>
            </span>
          </div>

          {lastSummary.errors.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 pl-7 text-xs text-amber-800">
              {lastSummary.errors.map((errMsg, idx) => (
                <li key={idx}>{errMsg}</li>
              ))}
            </ul>
          )}

          {lastSummary.jobs.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 text-xs">
              {lastSummary.jobs.slice(0, 10).map((job) => (
                <li
                  key={job._id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <div>
                    <span className="font-mono text-[11px] text-slate-500">
                      {job.internalJobId}
                    </span>{" "}
                    <span className="font-semibold text-slate-900">{job.jobTitle}</span> —{" "}
                    <span className="text-slate-700">{job.companyName}</span>{" "}
                    <span className="text-slate-500">({job.jobLocation})</span>
                  </div>
                  <Link
                    to={`/jobs/details?id=${job._id}`}
                    className="font-medium text-brand-600 hover:underline"
                  >
                    Inspect Details →
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={(e) => void handleDiscover(e)}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-brand-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Official ATS &amp; Career Page Discovery
            </h2>
          </div>

          <div>
            <label htmlFor="gh-boards" className="block text-xs font-medium text-slate-700">
              Greenhouse Board Tokens (comma-separated)
            </label>
            <input
              id="gh-boards"
              type="text"
              value={greenhouseInput}
              onChange={(e) => setGreenhouseInput(e.target.value)}
              placeholder="e.g. stripe, figma, vercel"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="lever-handles" className="block text-xs font-medium text-slate-700">
                Lever Company Handles (comma-separated)
              </label>
              <input
                id="lever-handles"
                type="text"
                value={leverInput}
                onChange={(e) => setLeverInput(e.target.value)}
                placeholder="e.g. netflix, palantir"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="lever-region" className="block text-xs font-medium text-slate-700">
                Lever Region
              </label>
              <select
                id="lever-region"
                value={leverRegion}
                onChange={(e) => setLeverRegion(e.target.value as "us" | "eu")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                <option value="us">Global / US</option>
                <option value="eu">EU</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="career-urls" className="block text-xs font-medium text-slate-700">
              Permitted Career Page URLs (JSON-LD JobPosting, one per line)
            </label>
            <textarea
              id="career-urls"
              rows={2}
              value={careerUrlsInput}
              onChange={(e) => setCareerUrlsInput(e.target.value)}
              placeholder="https://example.com/careers/fullstack-engineer"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div className="flex items-end justify-between gap-3">
            <div className="w-32">
              <label
                htmlFor="discover-max-jobs"
                className="block text-xs font-medium text-slate-700"
              >
                Max Jobs Cap
              </label>
              <input
                id="discover-max-jobs"
                type="number"
                min={1}
                max={200}
                value={maxJobs}
                onChange={(e) => setMaxJobs(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={discovering}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <Compass className="h-4 w-4" />
              {discovering ? "Discovering..." : "Discover Jobs"}
            </button>
          </div>
        </form>

        <form
          onSubmit={(e) => void handleAlertImport(e)}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <MailCheck className="h-4 w-4 text-brand-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Job Alert Email / Digest Import (.eml or Text)
            </h2>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="alert-source" className="block text-xs font-medium text-slate-700">
                Alert Source Platform
              </label>
              <select
                id="alert-source"
                value={alertSource}
                onChange={(e) => setAlertSource(e.target.value as JobSource)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              >
                {ALERT_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="alert-company" className="block text-xs font-medium text-slate-700">
                Default Company (optional)
              </label>
              <input
                id="alert-company"
                type="text"
                value={alertDefaultCompany}
                onChange={(e) => setAlertDefaultCompany(e.target.value)}
                placeholder="Fallback if omitted in email"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="alert-eml-file" className="block text-xs font-medium text-slate-700">
              Load .eml or .txt File (optional)
            </label>
            <label className="mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
              <FileUp className="h-3.5 w-3.5" />
              Choose Alert File
              <input
                id="alert-eml-file"
                type="file"
                accept=".eml,.txt,text/plain,message/rfc822"
                onChange={(e) => void handleAlertFileSelect(e.target.files?.[0])}
                className="hidden"
              />
            </label>
          </div>

          <div>
            <label htmlFor="alert-content" className="block text-xs font-medium text-slate-700">
              Alert Email / Digest Text *
            </label>
            <textarea
              id="alert-content"
              required
              rows={5}
              value={alertContent}
              onChange={(e) => setAlertContent(e.target.value)}
              placeholder="Paste job alert digest lines, e.g.&#10;Full Stack Engineer | Acme Labs | Bengaluru https://example.com/jobs/123"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={importingAlert}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              <MailCheck className="h-4 w-4" />
              {importingAlert ? "Importing Alert..." : "Import Job Alert"}
            </button>
          </div>
        </form>
      </div>

      <form
        onSubmit={(e) => void handleManualImport(e)}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <PlusCircle className="h-4 w-4 text-brand-600" />
          <h2 className="text-base font-semibold text-slate-900">
            Manual Job URL / Description Import
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label htmlFor="manual-url" className="block text-xs font-medium text-slate-700">
              Job Posting URL (optional)
            </label>
            <input
              id="manual-url"
              type="url"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="https://company.com/careers/role"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="manual-source" className="block text-xs font-medium text-slate-700">
              Source Label
            </label>
            <select
              id="manual-source"
              value={manualSource}
              onChange={(e) => setManualSource(e.target.value as JobSource)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              {MANUAL_SOURCES.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="manual-title" className="block text-xs font-medium text-slate-700">
              Job Title
            </label>
            <input
              id="manual-title"
              type="text"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder="e.g. Full Stack Engineer"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="manual-company" className="block text-xs font-medium text-slate-700">
              Company Name
            </label>
            <input
              id="manual-company"
              type="text"
              value={manualCompany}
              onChange={(e) => setManualCompany(e.target.value)}
              placeholder="e.g. Nimbus Labs"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="manual-location" className="block text-xs font-medium text-slate-700">
              Location
            </label>
            <input
              id="manual-location"
              type="text"
              value={manualLocation}
              onChange={(e) => setManualLocation(e.target.value)}
              placeholder="e.g. Bengaluru / Remote"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="manual-work-mode" className="block text-xs font-medium text-slate-700">
              Work Mode
            </label>
            <select
              id="manual-work-mode"
              value={manualWorkMode}
              onChange={(e) => setManualWorkMode(e.target.value as JobWorkMode | "")}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="">Auto-detect / Not Disclosed</option>
              <option value="Remote">Remote</option>
              <option value="Hybrid">Hybrid</option>
              <option value="Onsite">Onsite</option>
              <option value="Not Disclosed">Not Disclosed</option>
            </select>
          </div>
          <div>
            <label htmlFor="manual-salary" className="block text-xs font-medium text-slate-700">
              Salary (optional)
            </label>
            <input
              id="manual-salary"
              type="text"
              value={manualSalary}
              onChange={(e) => setManualSalary(e.target.value)}
              placeholder="Leave blank if Not Disclosed"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="manual-exp" className="block text-xs font-medium text-slate-700">
              Experience Required (optional)
            </label>
            <input
              id="manual-exp"
              type="text"
              value={manualExperience}
              onChange={(e) => setManualExperience(e.target.value)}
              placeholder="e.g. 2-4 years"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="manual-emp-type" className="block text-xs font-medium text-slate-700">
            Employment Type (optional)
          </label>
          <select
            id="manual-emp-type"
            value={manualEmploymentType}
            onChange={(e) => setManualEmploymentType(e.target.value as JobEmploymentType | "")}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:w-64"
          >
            <option value="">Auto-detect / Not Disclosed</option>
            <option value="Full-time">Full-time</option>
            <option value="Contract">Contract</option>
            <option value="Part-time">Part-time</option>
            <option value="Internship">Internship</option>
          </select>
        </div>

        <div>
          <label htmlFor="manual-desc" className="block text-xs font-medium text-slate-700">
            Pasted Job Description (optional if public JSON-LD URL provided)
          </label>
          <textarea
            id="manual-desc"
            rows={4}
            value={manualDescription}
            onChange={(e) => setManualDescription(e.target.value)}
            placeholder="Paste the full job description text here..."
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={fetchUrlMetadata}
              onChange={(e) => setFetchUrlMetadata(e.target.checked)}
              className="rounded border-slate-300 text-brand-600"
            />
            Attempt JSON-LD extraction if URL is on a permitted public career page
          </label>

          <button
            type="submit"
            disabled={importingManual}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <PlusCircle className="h-4 w-4" />
            {importingManual ? "Importing..." : "Import Manual Job"}
          </button>
        </div>
      </form>
    </div>
  );
}
