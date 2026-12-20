import { useEffect, useState, type FormEvent } from "react";
import {
  candidateProfileInputSchema,
  preferencesInputSchema,
  type CandidateProfileInput,
  type PreferencesDto,
  type PreferencesInput,
} from "@careerpilot/shared";
import { Save, ShieldCheck, Sliders, UserCheck } from "lucide-react";
import { apiClient } from "../services/apiClient";
import { SkillsCategoryInputs } from "../components/SkillsCategoryInputs";
import { formatCommaList, parseCommaList } from "../utils/commaList";
const DEFAULT_PROFILE: CandidateProfileInput = {
  fullName: "",
  email: "",
  mobileNumber: "",
  currentLocation: "",
  totalProfessionalExperienceYears: 0,
  skills: { frontend: [], backend: [], database: [], deployment: [], other: [] },
  currentCtc: { amount: null, currency: "INR", display: "Not Disclosed" },
  expectedCtc: { amount: null, currency: "INR", display: "Not Disclosed" },
  noticePeriodDays: 0,
  availability: "Immediate",
  portfolioUrl: "",
  linkedinUrl: "",
  githubUrl: "",
  workAuthorization: "",
};

const WORK_MODES = ["Remote", "Hybrid", "Onsite"] as const;
const EMPLOYMENT_TYPES = ["Full-time", "Contract", "Part-time", "Internship"] as const;

export function CandidateProfilePage() {
  const [profile, setProfile] = useState<CandidateProfileInput>(DEFAULT_PROFILE);
  const [profileVerifiedAt, setProfileVerifiedAt] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<PreferencesInput>(() => preferencesInputSchema.parse({}));
  const [prefsUpdatedAt, setPrefsUpdatedAt] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [loadedProfile, loadedPrefs] = await Promise.all([
          apiClient.getProfile(),
          apiClient.getPreferences(),
        ]);
        if (!active) return;

        if (loadedProfile) {
          setProfile(candidateProfileInputSchema.parse(loadedProfile));
          setProfileVerifiedAt(loadedProfile.verifiedAt);
        }
        applyPreferencesDto(loadedPrefs);
      } catch (err: unknown) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load profile and preferences.");
      } finally {
        if (active) setLoading(false);
      }
    }

    function applyPreferencesDto(dto: PreferencesDto) {
      setPrefs(preferencesInputSchema.parse(dto));
      setPrefsUpdatedAt(dto.updatedAt);
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  const weightsTotal =
    prefs.matchingWeights.skills +
    prefs.matchingWeights.experience +
    prefs.matchingWeights.location +
    prefs.matchingWeights.role +
    prefs.matchingWeights.salary;

  const handleSaveProfile = async (event: FormEvent) => {
    event.preventDefault();
    setSavingProfile(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await apiClient.saveProfile(profile);
      setProfileVerifiedAt(saved.verifiedAt);
      setNotice("Candidate Profile saved and verified in MongoDB.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save candidate profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePreferences = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (weightsTotal !== 100) {
      setError(`Matching weights must sum to 100% (currently ${weightsTotal}%).`);
      return;
    }

    setSavingPrefs(true);
    try {
      const saved = await apiClient.savePreferences(prefs);
      setPrefsUpdatedAt(saved.updatedAt);
      setNotice("Job Preferences and matching weights saved to MongoDB.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save preferences.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const toggleWorkMode = (mode: (typeof WORK_MODES)[number]) => {
    const exists = prefs.workModes.includes(mode);
    setPrefs({
      ...prefs,
      workModes: exists ? prefs.workModes.filter((m) => m !== mode) : [...prefs.workModes, mode],
    });
  };

  const toggleEmploymentType = (empType: (typeof EMPLOYMENT_TYPES)[number]) => {
    const exists = prefs.employmentTypes.includes(empType);
    setPrefs({
      ...prefs,
      employmentTypes: exists
        ? prefs.employmentTypes.filter((t) => t !== empType)
        : [...prefs.employmentTypes, empType],
    });
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
        Loading Candidate Profile and Preferences...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Candidate Profile &amp; Job Preferences
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Canonical verified candidate facts and job search filters used by downstream matching and
          application preparation agents.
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
        onSubmit={(e) => void handleSaveProfile(e)}
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-brand-600" />
            <h2 className="text-base font-semibold text-slate-900">Verified Candidate Profile</h2>
          </div>
          {profileVerifiedAt && (
            <span className="text-xs text-emerald-700">
              Verified: {new Date(profileVerifiedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="profile-fullName" className="block text-xs font-medium text-slate-700">
              Full Name *
            </label>
            <input
              id="profile-fullName"
              required
              type="text"
              value={profile.fullName}
              onChange={(e) => setProfile({ ...profile, fullName: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="profile-email" className="block text-xs font-medium text-slate-700">
              Email *
            </label>
            <input
              id="profile-email"
              required
              type="email"
              value={profile.email}
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="profile-mobile" className="block text-xs font-medium text-slate-700">
              Mobile Number
            </label>
            <input
              id="profile-mobile"
              type="text"
              value={profile.mobileNumber}
              onChange={(e) => setProfile({ ...profile, mobileNumber: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="profile-location" className="block text-xs font-medium text-slate-700">
              Current Location
            </label>
            <input
              id="profile-location"
              type="text"
              value={profile.currentLocation}
              onChange={(e) => setProfile({ ...profile, currentLocation: e.target.value })}
              placeholder="e.g. Bengaluru, India"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="profile-exp" className="block text-xs font-medium text-slate-700">
              Total Professional Experience (Years)
            </label>
            <input
              id="profile-exp"
              type="number"
              min={0}
              max={60}
              step={0.5}
              value={profile.totalProfessionalExperienceYears}
              onChange={(e) =>
                setProfile({
                  ...profile,
                  totalProfessionalExperienceYears: Number(e.target.value) || 0,
                })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="profile-notice" className="block text-xs font-medium text-slate-700">
              Notice Period (Days)
            </label>
            <input
              id="profile-notice"
              type="number"
              min={0}
              max={365}
              value={profile.noticePeriodDays}
              onChange={(e) =>
                setProfile({ ...profile, noticePeriodDays: Number(e.target.value) || 0 })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="profile-availability"
              className="block text-xs font-medium text-slate-700"
            >
              Availability
            </label>
            <input
              id="profile-availability"
              type="text"
              value={profile.availability}
              onChange={(e) => setProfile({ ...profile, availability: e.target.value })}
              placeholder="Immediate / 30 days"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="profile-work-auth" className="block text-xs font-medium text-slate-700">
              Work Authorization
            </label>
            <input
              id="profile-work-auth"
              type="text"
              value={profile.workAuthorization}
              onChange={(e) => setProfile({ ...profile, workAuthorization: e.target.value })}
              placeholder="e.g. Authorized to work in India"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3">
            <h3 className="text-xs font-semibold text-slate-800">Current CTC</h3>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <input
                type="number"
                min={0}
                placeholder="Amount"
                value={profile.currentCtc.amount ?? ""}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    currentCtc: {
                      ...profile.currentCtc,
                      amount: e.target.value === "" ? null : Number(e.target.value),
                    },
                  })
                }
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              />
              <input
                type="text"
                placeholder="Currency"
                value={profile.currentCtc.currency}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    currentCtc: { ...profile.currentCtc, currency: e.target.value },
                  })
                }
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              />
              <input
                type="text"
                placeholder="Display"
                value={profile.currentCtc.display}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    currentCtc: { ...profile.currentCtc, display: e.target.value },
                  })
                }
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              />
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-3">
            <h3 className="text-xs font-semibold text-slate-800">Expected CTC</h3>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <input
                type="number"
                min={0}
                placeholder="Amount"
                value={profile.expectedCtc.amount ?? ""}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    expectedCtc: {
                      ...profile.expectedCtc,
                      amount: e.target.value === "" ? null : Number(e.target.value),
                    },
                  })
                }
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              />
              <input
                type="text"
                placeholder="Currency"
                value={profile.expectedCtc.currency}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    expectedCtc: { ...profile.expectedCtc, currency: e.target.value },
                  })
                }
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              />
              <input
                type="text"
                placeholder="Display"
                value={profile.expectedCtc.display}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    expectedCtc: { ...profile.expectedCtc, display: e.target.value },
                  })
                }
                className="rounded border border-slate-300 px-2 py-1 text-xs"
              />
            </div>
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold text-slate-800">Technical Skills</h3>
          <SkillsCategoryInputs
            idPrefix="profile"
            skills={profile.skills}
            onChange={(skills) => setProfile({ ...profile, skills })}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="profile-portfolio" className="block text-xs font-medium text-slate-700">
              Portfolio URL
            </label>
            <input
              id="profile-portfolio"
              type="text"
              value={profile.portfolioUrl}
              onChange={(e) => setProfile({ ...profile, portfolioUrl: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="profile-linkedin" className="block text-xs font-medium text-slate-700">
              LinkedIn URL
            </label>
            <input
              id="profile-linkedin"
              type="text"
              value={profile.linkedinUrl}
              onChange={(e) => setProfile({ ...profile, linkedinUrl: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="profile-github" className="block text-xs font-medium text-slate-700">
              GitHub URL
            </label>
            <input
              id="profile-github"
              type="text"
              value={profile.githubUrl}
              onChange={(e) => setProfile({ ...profile, githubUrl: e.target.value })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingProfile ? "Saving Profile..." : "Save Candidate Profile"}
          </button>
        </div>
      </form>

      <form
        onSubmit={(e) => void handleSavePreferences(e)}
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-brand-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Job Preferences &amp; Matching Weights
            </h2>
          </div>
          {prefsUpdatedAt && (
            <span className="text-xs text-slate-500">
              Updated: {new Date(prefsUpdatedAt).toLocaleString()}
            </span>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {(
            [
              [
                "preferredRoles",
                "Preferred Roles (comma-separated)",
                "Full-Stack Developer, Backend Engineer",
              ],
              ["preferredIndustries", "Preferred Industries", "SaaS, FinTech, Developer Tools"],
              ["preferredLocations", "Preferred Locations", "Bengaluru, Remote"],
              ["preferredCompanies", "Preferred Companies", ""],
              ["excludedCompanies", "Excluded Companies", ""],
            ] as const
          ).map(([field, label, placeholder]) => (
            <div key={field}>
              <label className="block text-xs font-medium text-slate-700">{label}</label>
              <input
                type="text"
                value={formatCommaList(prefs[field])}
                onChange={(e) => setPrefs({ ...prefs, [field]: parseCommaList(e.target.value) })}
                placeholder={placeholder}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
            </div>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className="block text-xs font-medium text-slate-700">Work Modes</span>
            <div className="mt-2 flex flex-wrap gap-3">
              {WORK_MODES.map((mode) => (
                <label
                  key={mode}
                  className="inline-flex items-center gap-1.5 text-sm text-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={prefs.workModes.includes(mode)}
                    onChange={() => toggleWorkMode(mode)}
                    className="rounded border-slate-300 text-brand-600"
                  />
                  {mode}
                </label>
              ))}
            </div>
            <label className="mt-3 inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={prefs.relocationWilling}
                onChange={(e) => setPrefs({ ...prefs, relocationWilling: e.target.checked })}
                className="rounded border-slate-300 text-brand-600"
              />
              Open to relocation
            </label>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700">Employment Types</span>
            <div className="mt-2 flex flex-wrap gap-3">
              {EMPLOYMENT_TYPES.map((empType) => (
                <label
                  key={empType}
                  className="inline-flex items-center gap-1.5 text-sm text-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={prefs.employmentTypes.includes(empType)}
                    onChange={() => toggleEmploymentType(empType)}
                    className="rounded border-slate-300 text-brand-600"
                  />
                  {empType}
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prefs-min-score" className="block text-xs font-medium text-slate-700">
              Minimum Matching Score Threshold (0–100)
            </label>
            <input
              id="prefs-min-score"
              type="number"
              min={0}
              max={100}
              value={prefs.minimumMatchingScore}
              onChange={(e) =>
                setPrefs({ ...prefs, minimumMatchingScore: Number(e.target.value) || 0 })
              }
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="prefs-max-daily" className="block text-xs font-medium text-slate-700">
              Daily Job Processing Cap (1–200)
            </label>
            <input
              id="prefs-max-daily"
              type="number"
              min={1}
              max={200}
              value={prefs.maxJobsDaily}
              onChange={(e) => setPrefs({ ...prefs, maxJobsDaily: Number(e.target.value) || 1 })}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
              Matching Weights (Must Sum to 100%)
            </h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                weightsTotal === 100 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
              }`}
            >
              Total: {weightsTotal}%
            </span>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-5">
            {(
              [
                ["skills", "Skills %"],
                ["experience", "Experience %"],
                ["location", "Location %"],
                ["role", "Role %"],
                ["salary", "Salary %"],
              ] as const
            ).map(([key, label]) => (
              <div key={key}>
                <label className="block text-xs text-slate-600">{label}</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={prefs.matchingWeights[key]}
                  onChange={(e) =>
                    setPrefs({
                      ...prefs,
                      matchingWeights: {
                        ...prefs.matchingWeights,
                        [key]: Number(e.target.value) || 0,
                      },
                    })
                  }
                  className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1 text-sm"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-600">
          <div className="flex items-center gap-1.5 font-medium text-slate-800">
            <ShieldCheck className="h-4 w-4 text-brand-600" />
            Review Mode Safety Defaults
          </div>
          <p className="mt-1">
            Automated submission is currently{" "}
            <strong>{prefs.permissions.submitApplication ? "Enabled" : "Disabled"}</strong> and
            automated browser form-fill is{" "}
            <strong>{prefs.permissions.fillForm ? "Enabled" : "Disabled"}</strong>. Manage backend
            capability toggles on the Agent Permissions page.
          </p>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPrefs || weightsTotal !== 100}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingPrefs ? "Saving Preferences..." : "Save Preferences"}
          </button>
        </div>
      </form>
    </div>
  );
}
