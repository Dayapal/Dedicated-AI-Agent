import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GOOGLE_OAUTH_SCOPES } from "../src/integrations/google/googleOAuthService.js";
import {
  setSheetsAdapterFactoryForTests,
  type SheetsClientAdapter,
} from "../src/integrations/google/sheetsSyncService.js";
import { CandidateProfileModel } from "../src/models/CandidateProfile.js";
import { IntegrationModel } from "../src/models/Integration.js";
import { JobModel } from "../src/models/Job.js";
import { JobMatchModel } from "../src/models/JobMatch.js";
import { PreferencesModel } from "../src/models/Preferences.js";
import { ResumeModel } from "../src/models/Resume.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";
import { encryptStringAesGcm } from "../src/utils/crypto.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase7_matching_test";
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = TEST_MONGO_URI;
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = TEST_ENC_KEY;
  process.env.AI_ENABLED = "false";

  await mongoose.connect(TEST_MONGO_URI);
  const mod = await import("../src/app.js");
  app = mod.createApp();
});

beforeEach(async () => {
  await mongoose.connection.db?.dropDatabase();
  setSheetsAdapterFactoryForTests(null);
});

afterAll(async () => {
  setSheetsAdapterFactoryForTests(null);
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

async function seedCandidateBaseline() {
  const owner = await getOrCreateLocalOwner();

  const resume = await ResumeModel.create({
    userId: owner._id,
    versionLabel: "v2-fullstack-ts",
    fileName: "candidate.pdf",
    storagePath: "data/resumes/candidate.pdf",
    fileSha256: "abc123",
    fileSizeBytes: 10240,
    extractedRawText: "Full-Stack TypeScript, React, Node.js, MongoDB developer.",
    structuredData: {
      personalDetails: {
        fullName: "Aarav Sharma",
        email: "aarav@example.com",
        phone: "9999999999",
        location: "Bengaluru, India",
        headline: "Full Stack Developer",
      },
      skillsByCategory: {
        languages: ["TypeScript", "JavaScript"],
        frontend: ["React", "Tailwind CSS"],
        backend: ["Node.js", "Express"],
        database: ["MongoDB", "Redis"],
        deployment: ["Docker"],
        other: [],
      },
      professionalExperience: [
        {
          company: "NovaTech",
          role: "Software Engineer",
          location: "Bengaluru",
          startDate: "2023-01",
          endDate: "Present",
          isCurrent: true,
          highlights: ["Built Node.js APIs"],
        },
      ],
      projectsAndAchievements: [
        {
          name: "CareerPilot Personal Project",
          roleOrContext: "Personal Project",
          technologies: ["TypeScript", "React", "MongoDB"],
          highlights: ["Built job workflow dashboard"],
          url: "https://github.com/example/careerpilot",
        },
      ],
      qualificationsAndCertifications: [],
      links: { portfolioUrl: "", linkedinUrl: "", githubUrl: "", otherUrls: [] },
    },
    verificationStatus: "Approved",
    isActiveApproved: true,
    parseSource: "local-deterministic",
    approvedAt: new Date(),
  });

  await CandidateProfileModel.create({
    userId: owner._id,
    fullName: "Aarav Sharma",
    email: "aarav@example.com",
    currentLocation: "Bengaluru, India",
    totalProfessionalExperienceYears: 3,
    skills: {
      languages: ["TypeScript"],
      frontend: ["React"],
      backend: ["Node.js"],
      database: ["MongoDB"],
      deployment: ["Docker"],
      other: [],
    },
    currentCtc: { amount: 1200000, currency: "INR", display: "12 LPA" },
    expectedCtc: { amount: 1800000, currency: "INR", display: "18 LPA" },
    noticePeriodDays: 30,
    availability: "30 days",
    verifiedAt: new Date(),
  });

  await PreferencesModel.create({
    userId: owner._id,
    preferredRoles: ["Full Stack Developer", "Backend Engineer"],
    preferredLocations: ["Bengaluru", "Remote"],
    workModes: ["Remote", "Hybrid"],
    relocationWilling: false,
    employmentTypes: ["Full-time"],
    preferredCompanies: ["CloudScale"],
    excludedCompanies: ["SpamCorp"],
    minimumMatchingScore: 65,
    maxJobsDaily: 25,
    matchingWeights: {
      skills: 40,
      experience: 25,
      location: 15,
      role: 10,
      salary: 10,
    },
  });

  return { owner, resume };
}

describe("Phase 7 Job Matching & Sheets Sync", () => {
  it("requires an active approved resume before scoring any job", async () => {
    const owner = await getOrCreateLocalOwner();
    await ResumeModel.create({
      userId: owner._id,
      versionLabel: "v1-pending",
      fileName: "pending.pdf",
      storagePath: "data/resumes/pending.pdf",
      fileSha256: "def456",
      fileSizeBytes: 5120,
      extractedRawText: "Pending resume",
      structuredData: {
        personalDetails: { fullName: "Test", email: "", phone: "", location: "", headline: "" },
        skillsByCategory: {
          frontend: ["React"],
          backend: [],
          database: [],
          deployment: [],
          other: [],
        },
        professionalExperience: [],
        projectsAndAchievements: [],
        qualificationsAndCertifications: [],
        links: { portfolioUrl: "", linkedinUrl: "", githubUrl: "", otherUrls: [] },
      },
      verificationStatus: "Pending Review",
      isActiveApproved: false,
    });

    const job = await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0001",
      companyName: "CloudScale",
      jobTitle: "Full Stack Developer",
      jobSource: "Greenhouse",
      dedupFingerprint: "cloudscale::fs::1",
    });

    const res = await request(app).post(`/api/v1/matches/evaluate/${job._id}`).send({});
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("NO_ACTIVE_APPROVED_RESUME");
  });

  it("blocks match evaluation when readAnalyze permission is disabled", async () => {
    const { owner } = await seedCandidateBaseline();
    await PreferencesModel.updateOne(
      { userId: owner._id },
      { $set: { "permissions.readAnalyze": false } },
    );
    const job = await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0002",
      companyName: "CloudScale",
      jobTitle: "Full Stack Developer",
      jobSource: "Greenhouse",
      dedupFingerprint: "cloudscale::fs::2",
    });

    const res = await request(app).post(`/api/v1/matches/evaluate/${job._id}`).send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("PERMISSION_DENIED");
  });

  it("treats Not Disclosed salary neutrally without a 0 penalty and computes Strong Match", async () => {
    const { owner } = await seedCandidateBaseline();

    const job = await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0003",
      companyName: "CloudScale",
      jobTitle: "Full Stack Developer",
      jobSource: "Greenhouse",
      jobLocation: "Bengaluru, India",
      workMode: "Hybrid",
      employmentType: "Full-time",
      requiredSkills: ["TypeScript", "React", "Node.js", "MongoDB"],
      minExperienceYears: 2,
      maxExperienceYears: 5,
      requiredExperienceDisplay: "2–5 years",
      minSalary: null,
      maxSalary: null,
      salaryDisplay: "Not Disclosed",
      salaryCurrency: "Not Disclosed",
      jobAvailability: "Active",
      dedupFingerprint: "cloudscale::fs::3",
    });

    const res = await request(app).post(`/api/v1/matches/evaluate/${job._id}`).send({});
    expect(res.status).toBe(200);
    const match = res.body.data;

    expect(match.scoreBreakdown.salary).toBeNull();
    expect(match.neutralUnknownFields.some((f: string) => f.includes("Salary"))).toBe(true);
    // Remaining known weights (40 + 25 + 15 + 10 = 90) are all 100 -> normalized overallScore stays 100!
    expect(match.overallScore).toBe(100);
    expect(match.classification).toBe("Strong Match");
    expect(match.matchedSkills).toEqual(["TypeScript", "React", "Node.js", "MongoDB"]);
    expect(match.missingSkills).toEqual([]);
    expect(match.relevantProjects[0]?.name).toBe("CareerPilot Personal Project");
    expect(match.disclaimer).toBe(
      "Internal CareerPilot AI compatibility score, not an employer ATS score.",
    );

    const updatedJob = await JobModel.findById(job._id);
    expect(updatedJob?.applicationStatus).toBe("Analyzed");
  });

  it("flags Mandatory Requirement Not Met for excluded companies or large verified experience gaps", async () => {
    const { owner } = await seedCandidateBaseline();

    const seniorJob = await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0004",
      companyName: "EnterpriseCo",
      jobTitle: "Staff Backend Engineer",
      jobSource: "Lever",
      jobLocation: "Remote",
      workMode: "Remote",
      requiredSkills: ["Node.js", "Kubernetes"],
      minExperienceYears: 7,
      requiredExperienceDisplay: "7+ years",
      jobAvailability: "Active",
      dedupFingerprint: "enterpriseco::staff::4",
    });

    const res = await request(app).post(`/api/v1/matches/evaluate/${seniorJob._id}`).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.classification).toBe("Mandatory Requirement Not Met");
    expect(res.body.data.eligibilityConcerns.some((c: string) => c.includes("gap: 4 yrs"))).toBe(
      true,
    );
    expect(res.body.data.missingSkills).toContain("Kubernetes");
  });

  it("returns Needs More Information with null score when posting lacks scorable details", async () => {
    const { owner } = await seedCandidateBaseline();
    await PreferencesModel.updateOne({ userId: owner._id }, { $set: { preferredRoles: [] } });
    await ResumeModel.updateOne(
      { userId: owner._id, isActiveApproved: true },
      { $set: { "structuredData.personalDetails.headline": "" } },
    );

    const sparseJob = await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0005",
      companyName: "Mystery Inc",
      jobTitle: "Software Role",
      jobSource: "ManualImport",
      jobLocation: "Not Disclosed",
      workMode: "Not Disclosed",
      salaryDisplay: "Not Disclosed",
      requiredExperienceDisplay: "Not Disclosed",
      requiredSkills: [],
      jobDescription: "",
      jobAvailability: "Needs Verification",
      dedupFingerprint: "mystery::role::5",
    });

    const res = await request(app).post(`/api/v1/matches/evaluate/${sparseJob._id}`).send({});
    expect(res.status).toBe(200);
    expect(res.body.data.overallScore).toBeNull();
    expect(res.body.data.classification).toBe("Needs More Information");
    expect(res.body.data.neutralUnknownFields.length).toBeGreaterThanOrEqual(4);
  });

  it("evaluates batch jobs, filters /jobs by minMatchScore, and syncs columns AI-AL & numeric AK to Sheets", async () => {
    const { owner } = await seedCandidateBaseline();

    await JobModel.create([
      {
        userId: owner._id,
        internalJobId: "JOB-2026-0010",
        companyName: "CloudScale",
        jobTitle: "Full Stack Developer",
        jobSource: "Greenhouse",
        jobLocation: "Bengaluru",
        workMode: "Remote",
        requiredSkills: ["TypeScript", "React", "Node.js"],
        minExperienceYears: 2,
        requiredExperienceDisplay: "2+ years",
        minSalary: 1800000,
        maxSalary: 2200000,
        salaryDisplay: "18–22 LPA",
        salaryCurrency: "INR",
        jobAvailability: "Active",
        dedupFingerprint: "cloudscale::fs::10",
      },
      {
        userId: owner._id,
        internalJobId: "JOB-2026-0011",
        companyName: "OtherCo",
        jobTitle: "Rust Systems Engineer",
        jobSource: "Lever",
        jobLocation: "Onsite Berlin",
        workMode: "Onsite",
        requiredSkills: ["Rust", "C++", "Kubernetes"],
        minExperienceYears: 4,
        requiredExperienceDisplay: "4+ years",
        jobAvailability: "Active",
        dedupFingerprint: "otherco::rust::11",
      },
    ]);

    const batchRes = await request(app)
      .post("/api/v1/matches/evaluate-batch")
      .send({ onlyUnscored: true, limit: 10 });
    expect(batchRes.status).toBe(200);
    expect(batchRes.body.data.evaluated).toBe(2);

    const strongJobsRes = await request(app).get("/api/v1/jobs?minMatchScore=80");
    expect(strongJobsRes.status).toBe(200);
    expect(strongJobsRes.body.data).toHaveLength(1);
    expect(strongJobsRes.body.data[0].internalJobId).toBe("JOB-2026-0010");
    expect(strongJobsRes.body.data[0].matchSummary.overallScore).toBe(100);

    // Sync to Google Sheets and inspect columns AI (34), AJ (35), AK (36), AL (37), AP (41)
    await IntegrationModel.create({
      userId: owner._id,
      provider: "google",
      status: "Connected",
      scopes: [...GOOGLE_OAUTH_SCOPES],
      encryptedTokens: encryptStringAesGcm(
        JSON.stringify({
          access_token: "ok",
          refresh_token: "rt",
          expiry_date: Date.now() + 3600_000,
        }),
        TEST_ENC_KEY,
      ),
      spreadsheetConfig: {
        spreadsheetId: "sheet-p7",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-p7/edit",
        spreadsheetTitle: "CareerPilot AI — Personal Job Application Tracker",
        connectedAt: new Date(),
      },
    });

    const appendedAllJobs: unknown[][] = [];
    const userEnteredWrites: Array<{ range?: string | null; values?: unknown[][] | null }> = [];
    const mockAdapter: SheetsClientAdapter = {
      createSpreadsheet: async () => ({}),
      getSpreadsheet: async () => ({}),
      batchUpdateSpreadsheet: async () => undefined,
      batchGetValues: async (_id, ranges) => ranges.map((r) => ({ range: r, values: [] })),
      batchUpdateValues: async (_id, option, data) => {
        if (option === "USER_ENTERED") {
          userEnteredWrites.push(...data);
        }
      },
      appendValues: async (_id, range, _opt, values) => {
        if (range.includes("All Jobs")) {
          appendedAllJobs.push(...values);
          return { updatedRange: `'All Jobs'!A2:AX${1 + values.length}` };
        }
        return { updatedRange: `${range.split("!")[0]}!A2:Z${1 + values.length}` };
      },
    };
    setSheetsAdapterFactoryForTests(async () => mockAdapter);

    const syncRes = await request(app).post("/api/v1/sheets/sync-now");
    expect(syncRes.status).toBe(200);
    expect(appendedAllJobs).toHaveLength(2);

    const strongRow = appendedAllJobs.find((r) => r[0] === "JOB-2026-0010");
    expect(strongRow?.[34]).toBe("TypeScript, React, Node.js"); // AI Matched Skills
    expect(strongRow?.[35]).toBe(""); // AJ Missing Skills
    expect(strongRow?.[36]).toBe("100"); // AK Job Matching Score
    expect(strongRow?.[37]).toBe("None"); // AL Eligibility Concerns
    expect(strongRow?.[41]).toBe("v2-fullstack-ts"); // AP Resume Version

    const akNumericUpdate = userEnteredWrites.find((w) => String(w.range ?? "").includes("!AK2"));
    expect(akNumericUpdate?.values?.[0]?.[0]).toBe(100);

    const matchCount = await JobMatchModel.countDocuments({ userId: owner._id });
    expect(matchCount).toBe(2);
  });
});
