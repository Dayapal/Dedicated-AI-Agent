import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GOOGLE_OAUTH_SCOPES } from "../src/integrations/google/googleOAuthService.js";
import {
  setSheetsAdapterFactoryForTests,
  type SheetsClientAdapter,
} from "../src/integrations/google/sheetsSyncService.js";
import { ApplicationModel } from "../src/models/Application.js";
import { ApprovalModel } from "../src/models/Approval.js";
import { AuditLogModel } from "../src/models/AuditLog.js";
import { CandidateProfileModel } from "../src/models/CandidateProfile.js";
import { IntegrationModel } from "../src/models/Integration.js";
import { JobModel } from "../src/models/Job.js";
import { PreferencesModel } from "../src/models/Preferences.js";
import { ResumeModel } from "../src/models/Resume.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";
import { encryptStringAesGcm } from "../src/utils/crypto.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase9_app_prep_test";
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

async function seedCandidateAndJob() {
  const owner = await getOrCreateLocalOwner();

  const resume = await ResumeModel.create({
    userId: owner._id,
    versionLabel: "v2-fullstack-ts",
    fileName: "resume.pdf",
    storagePath: "data/resumes/resume.pdf",
    fileSha256: "sha-p9",
    fileSizeBytes: 12000,
    extractedRawText: "Full-Stack Engineer with TypeScript, React, Node.js.",
    structuredData: {
      personalDetails: {
        fullName: "Aarav Sharma",
        email: "aarav@example.com",
        phone: "9999999999",
        location: "Bengaluru, India",
        headline: "Full Stack Engineer",
      },
      skillsByCategory: {
        languages: ["TypeScript"],
        frontend: ["React"],
        backend: ["Node.js"],
        database: ["MongoDB"],
        deployment: [],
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
          highlights: ["Built REST services"],
        },
      ],
      projectsAndAchievements: [
        {
          name: "OpenSource Tracker",
          roleOrContext: "Personal Project",
          technologies: ["TypeScript", "React"],
          highlights: ["Dashboard UI"],
          url: "https://github.com/example/tracker",
        },
      ],
      qualificationsAndCertifications: [],
      links: {
        portfolioUrl: "https://aarav.dev",
        linkedinUrl: "",
        githubUrl: "https://github.com/aarav",
        otherUrls: [],
      },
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
      deployment: [],
      other: [],
    },
    currentCtc: { amount: 1200000, currency: "INR", display: "12 LPA" },
    expectedCtc: { amount: 1800000, currency: "INR", display: "18 LPA" },
    noticePeriodDays: 30,
    availability: "30 days",
    workAuthorization: "",
    verifiedAt: new Date(),
  });

  await PreferencesModel.create({ userId: owner._id });

  const job = await JobModel.create({
    userId: owner._id,
    internalJobId: "JOB-2026-0091",
    companyName: "CloudScale",
    jobTitle: "Full Stack TypeScript Engineer",
    jobSource: "Greenhouse",
    jobLocation: "Bengaluru",
    workMode: "Hybrid",
    salaryDisplay: "18–24 LPA",
    requiredSkills: ["TypeScript", "React", "Node.js"],
    jobDescription: "Build TypeScript APIs and React interfaces.",
    directApplicationUrl: "https://boards.greenhouse.io/cloudscale/jobs/91",
    jobAvailability: "Active",
    dedupFingerprint: "cloudscale::fs::91",
  });

  return { owner, resume, job };
}

describe("Phase 9 Application Preparation, Clarification, Approval & Sheets Sync", () => {
  it("prepares an application from approved data only and blocks duplicate preparation for the same job", async () => {
    const { job } = await seedCandidateAndJob();

    const prepRes = await request(app).post(`/api/v1/applications/prepare/${job._id}`).send({});
    expect(prepRes.status).toBe(201);
    const created = prepRes.body.data;

    expect(created.internalApplicationId).toBe("APP-0001");
    expect(created.applicationStatus).toBe("Ready for Review");
    expect(created.applicationConfirmation).toBe("Pending");
    expect(created.appliedAt).toBeNull();
    expect(created.coverLetterText).toContain("NovaTech");
    expect(created.coverLetterText).toContain("OpenSource Tracker");
    expect(created.coverLetterText).toContain("TypeScript");
    expect(created.unansweredQuestions).toEqual([]);

    const dupRes = await request(app).post(`/api/v1/applications/prepare/${job._id}`).send({});
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe("DUPLICATE_APPLICATION");

    const dupAudit = await AuditLogModel.findOne({ action: "APPLICATION_DUPLICATE_BLOCKED" });
    expect(dupAudit).not.toBeNull();
  });

  it("enforces prepareApplication permission and blocks without an active approved resume", async () => {
    const { owner, resume, job } = await seedCandidateAndJob();

    await PreferencesModel.updateOne(
      { userId: owner._id },
      { $set: { "permissions.prepareApplication": false } },
    );
    const deniedRes = await request(app).post(`/api/v1/applications/prepare/${job._id}`).send({});
    expect(deniedRes.status).toBe(403);
    expect(deniedRes.body.error.code).toBe("PERMISSION_DENIED");

    await PreferencesModel.updateOne(
      { userId: owner._id },
      { $set: { "permissions.prepareApplication": true } },
    );
    await ResumeModel.updateOne({ _id: resume._id }, { $set: { isActiveApproved: false } });

    const noResumeRes = await request(app).post(`/api/v1/applications/prepare/${job._id}`).send({});
    expect(noResumeRes.status).toBe(400);
    expect(noResumeRes.body.error.code).toBe("NO_ACTIVE_APPROVED_RESUME");
  });

  it("pauses in Needs Clarification for unanswered required questions, blocks premature approval, and transitions upon clarify + approve + confirm + Sheets sync", async () => {
    const { owner, job } = await seedCandidateAndJob();

    const prepRes = await request(app)
      .post(`/api/v1/applications/prepare/${job._id}`)
      .send({
        screeningQuestions: [
          "Work Authorization / Visa Sponsorship Status",
          "Why do you want to join CloudScale?",
        ],
      });
    expect(prepRes.status).toBe(201);
    const prepared = prepRes.body.data;
    expect(prepared.applicationStatus).toBe("Needs Clarification");
    expect(prepared.coverLetterStatus).toBe("Needs Clarification");
    expect(prepared.unansweredQuestions).toEqual([
      "Work Authorization / Visa Sponsorship Status",
      "Why do you want to join CloudScale?",
    ]);

    const blockedApprove = await request(app)
      .post(`/api/v1/applications/${prepared._id}/approve`)
      .send({});
    expect(blockedApprove.status).toBe(400);
    expect(blockedApprove.body.error.code).toBe("UNANSWERED_QUESTIONS_REMAIN");

    const clarifyRes = await request(app)
      .patch(`/api/v1/applications/${prepared._id}/clarify`)
      .send({
        answers: [
          {
            question: "Work Authorization / Visa Sponsorship Status",
            answer: "Authorized to work in India without sponsorship.",
          },
          {
            question: "Why do you want to join CloudScale?",
            answer: "Interested in CloudScale's distributed TypeScript platform.",
          },
        ],
      });
    expect(clarifyRes.status).toBe(200);
    expect(clarifyRes.body.data.unansweredQuestions).toEqual([]);
    expect(clarifyRes.body.data.applicationStatus).toBe("Ready for Review");

    const approveRes = await request(app)
      .post(`/api/v1/applications/${prepared._id}/approve`)
      .send({ decisionNotes: "Looks accurate." });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.approvalStatus).toBe("Approved");
    expect(approveRes.body.data.coverLetterStatus).toBe("Approved");
    expect(approveRes.body.data.applicationConfirmation).toBe("Pending");
    expect(approveRes.body.data.appliedAt).toBeNull();

    const approvalCount = await ApprovalModel.countDocuments({
      userId: owner._id,
      status: "Approved",
    });
    expect(approvalCount).toBe(1);

    // Sync while Ready for Review -> All Jobs updates AN & AP, Applied Jobs stays empty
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
        spreadsheetId: "sheet-p9",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-p9/edit",
        spreadsheetTitle: "CareerPilot AI — Personal Job Application Tracker",
        connectedAt: new Date(),
      },
    });

    const appendedByTab: Record<string, unknown[][]> = {};
    const mockAdapter: SheetsClientAdapter = {
      createSpreadsheet: async () => ({}),
      getSpreadsheet: async () => ({}),
      batchUpdateSpreadsheet: async () => undefined,
      batchGetValues: async (_id, ranges) => ranges.map((r) => ({ range: r, values: [] })),
      batchUpdateValues: async () => undefined,
      appendValues: async (_id, range, _opt, values) => {
        const tabMatch = range.match(/'([^']+)'/);
        const tab = tabMatch?.[1] ?? "All Jobs";
        appendedByTab[tab] = [...(appendedByTab[tab] ?? []), ...values];
        return { updatedRange: `'${tab}'!A2:U${1 + values.length}` };
      },
    };
    setSheetsAdapterFactoryForTests(async () => mockAdapter);

    await request(app).post("/api/v1/sheets/sync-now");
    expect(appendedByTab["All Jobs"]?.[0]?.[39]).toBe("Ready for Review"); // AN
    expect(appendedByTab["All Jobs"]?.[0]?.[41]).toBe("v2-fullstack-ts"); // AP
    expect(appendedByTab["Applied Jobs"]).toBeUndefined();

    // User confirms manual submission -> status Applied -> syncs to Applied Jobs
    const confirmRes = await request(app)
      .post(`/api/v1/applications/${prepared._id}/confirm-submitted`)
      .send({ submissionMode: "ManualHandoff", appliedAt: "2026-12-20T10:00:00.000Z" });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.applicationConfirmation).toBe("User Confirmed");
    expect(confirmRes.body.data.applicationStatus).toBe("Applied");

    const updatedJob = await JobModel.findById(job._id);
    expect(updatedJob?.applicationStatus).toBe("Applied");

    await request(app).post("/api/v1/sheets/sync-now");
    expect(appendedByTab["Applied Jobs"]?.[0]?.[0]).toBe("APP-0001");
    expect(appendedByTab["Applied Jobs"]?.[0]?.[4]).toBe("2026-12-20");
    expect(appendedByTab["Applied Jobs"]?.[0]?.[12]).toBe("User Confirmed");
    expect(appendedByTab["Applied Jobs"]?.[0]?.[13]).toBe("Applied");

    const totalApps = await ApplicationModel.countDocuments({ userId: owner._id });
    expect(totalApps).toBe(1);
  });
});
