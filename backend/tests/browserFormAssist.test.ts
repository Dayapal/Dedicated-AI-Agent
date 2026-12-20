import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createMockPortalApp,
  type MockPortalSubmissionRecord,
} from "../../mock-portal/src/index.js";
import {
  setBrowserLauncherForTests,
  setBrowserProfileRootForTests,
} from "../src/integrations/browser/browserSessionManager.js";
import { ApplicationModel } from "../src/models/Application.js";
import { AuditLogModel } from "../src/models/AuditLog.js";
import { CandidateProfileModel } from "../src/models/CandidateProfile.js";
import { IntegrationModel } from "../src/models/Integration.js";
import { JobModel } from "../src/models/Job.js";
import { PreferencesModel } from "../src/models/Preferences.js";
import { ResumeModel } from "../src/models/Resume.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase10_form_assist_test";
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;
let tempDir: string;
let mockServer: http.Server;
let mockPort: number;
let mockSubmissions: MockPortalSubmissionRecord[];

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = TEST_MONGO_URI;
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = TEST_ENC_KEY;
  process.env.AI_ENABLED = "false";

  await mongoose.connect(TEST_MONGO_URI);
  const mod = await import("../src/app.js");
  app = mod.createApp();

  const portal = createMockPortalApp();
  mockSubmissions = portal.submissions;
  mockServer = http.createServer(portal.app);
  await new Promise<void>((resolve) => mockServer.listen(0, "127.0.0.1", () => resolve()));
  const addr = mockServer.address();
  mockPort = typeof addr === "object" && addr ? addr.port : 4100;
});

beforeEach(async () => {
  await mongoose.connection.db?.dropDatabase();
  mockSubmissions.length = 0;
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "careerpilot-p10-"));
  setBrowserProfileRootForTests(path.join(tempDir, "profiles"));
  setBrowserLauncherForTests(null);
});

afterAll(async () => {
  setBrowserLauncherForTests(null);
  setBrowserProfileRootForTests(null);
  await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

async function seedReadyApplication() {
  const owner = await getOrCreateLocalOwner();
  const pdfPath = path.join(tempDir, "approved-resume.pdf");
  await fs.writeFile(pdfPath, "%PDF-1.4\n%Approved Candidate Resume\n");

  const resume = await ResumeModel.create({
    userId: owner._id,
    versionLabel: "v3-approved",
    fileName: "approved-resume.pdf",
    storagePath: pdfPath,
    fileSha256: "sha-p10",
    fileSizeBytes: 1024,
    extractedRawText: "Aarav Sharma Full Stack TypeScript Engineer",
    structuredData: {
      personalDetails: {
        fullName: "Aarav Sharma",
        email: "aarav@example.com",
        phone: "9876543210",
        location: "Bengaluru",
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
          highlights: ["Built APIs"],
        },
      ],
      projectsAndAchievements: [],
      qualificationsAndCertifications: [],
      links: { portfolioUrl: "", linkedinUrl: "", githubUrl: "", otherUrls: [] },
    },
    verificationStatus: "Approved",
    isActiveApproved: true,
    approvedAt: new Date(),
  });

  await CandidateProfileModel.create({
    userId: owner._id,
    fullName: "Aarav Sharma",
    email: "aarav@example.com",
    mobileNumber: "9876543210",
    currentLocation: "Bengaluru",
    totalProfessionalExperienceYears: 3,
    skills: {
      languages: ["TypeScript"],
      frontend: ["React"],
      backend: ["Node.js"],
      database: ["MongoDB"],
      deployment: [],
      other: [],
    },
    noticePeriodDays: 15,
    availability: "15 days",
    workAuthorization: "Authorized to work without sponsorship",
    verifiedAt: new Date(),
  });

  await PreferencesModel.create({
    userId: owner._id,
    relocationWilling: true,
    permissions: {
      readAnalyze: true,
      prepareApplication: true,
      fillForm: true,
      submitApplication: false,
      createGmailDraft: true,
      createWhatsappDraft: true,
      syncSheets: true,
      runScheduledSearch: false,
    },
  });

  const job = await JobModel.create({
    userId: owner._id,
    internalJobId: "JOB-2026-1001",
    companyName: "MockCorp",
    jobTitle: "Full Stack Engineer",
    jobSource: "ManualImport",
    directApplicationUrl: `http://127.0.0.1:${mockPort}/jobs/demo-role/apply`,
    jobAvailability: "Active",
    dedupFingerprint: "mockcorp::fs::1001",
  });

  const prepRes = await request(app).post(`/api/v1/applications/prepare/${job._id}`).send({});
  expect(prepRes.status).toBe(201);

  return { owner, resume, job, applicationId: prepRes.body.data._id as string };
}

describe("Phase 10 Playwright Browser Form Assistance on mock-portal", () => {
  it("blocks /browser/fill when fillForm permission is disabled (403) and blocks unauthorized submission attempts (403)", async () => {
    const { owner, applicationId } = await seedReadyApplication();

    await PreferencesModel.updateOne(
      { userId: owner._id },
      { $set: { "permissions.fillForm": false } },
    );
    const fillBlocked = await request(app)
      .post(`/api/v1/browser/fill/${applicationId}`)
      .send({ platform: "browser_mock", submit: false, headless: true });
    expect(fillBlocked.status).toBe(403);
    expect(fillBlocked.body.error.code).toBe("PERMISSION_DENIED");

    // Re-enable fillForm, keep submitApplication=false -> submit:true must be blocked (403)
    await PreferencesModel.updateOne(
      { userId: owner._id },
      { $set: { "permissions.fillForm": true, "permissions.submitApplication": false } },
    );
    const submitBlocked = await request(app)
      .post(`/api/v1/browser/fill/${applicationId}`)
      .send({ platform: "browser_mock", submit: true, headless: true });
    expect(submitBlocked.status).toBe(403);
    expect(submitBlocked.body.error.code).toBe("SUBMISSION_NOT_AUTHORIZED");

    const auditBlocked = await AuditLogModel.findOne({
      action: "BROWSER_UNAUTHORIZED_SUBMIT_BLOCKED",
    });
    expect(auditBlocked).not.toBeNull();
  });

  it("fills all 11 form field types across 3 steps on mock-portal and pauses at Review Gate without submitting", async () => {
    const { applicationId } = await seedReadyApplication();

    const fillRes = await request(app)
      .post(`/api/v1/browser/fill/${applicationId}`)
      .send({ platform: "browser_mock", submit: false, headless: true });
    expect(fillRes.status).toBe(200);

    const data = fillRes.body.data;
    expect(data.status).toBe("PausedForReview");
    expect(data.pauseReason).toBe("REVIEW_GATE");
    expect(data.submitted).toBe(false);
    expect(data.stepsCompleted).toBe(3);

    const fieldTypes = new Set(data.filledFields.map((f: { fieldType: string }) => f.fieldType));
    expect(fieldTypes.has("text")).toBe(true);
    expect(fieldTypes.has("email")).toBe(true);
    expect(fieldTypes.has("tel")).toBe(true);
    expect(fieldTypes.has("number")).toBe(true);
    expect(fieldTypes.has("select")).toBe(true);
    expect(fieldTypes.has("radio")).toBe(true);
    expect(fieldTypes.has("date")).toBe(true);
    expect(fieldTypes.has("file")).toBe(true);
    expect(fieldTypes.has("textarea")).toBe(true);
    expect(fieldTypes.has("checkbox")).toBe(true);
    expect(mockSubmissions).toHaveLength(0);
  });

  it("pauses cleanly on unknown required fields and surfaces client-side validation errors", async () => {
    const { applicationId } = await seedReadyApplication();

    const unknownRes = await request(app)
      .post(`/api/v1/browser/fill/${applicationId}`)
      .send({
        platform: "browser_mock",
        targetUrl: `http://127.0.0.1:${mockPort}/jobs/demo-role/apply?unknown=1`,
        submit: false,
        headless: true,
      });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.data.status).toBe("PausedNeedsHandoff");
    expect(unknownRes.body.data.pauseReason).toBe("UNKNOWN_FIELD");
    expect(unknownRes.body.data.unknownFields.some((f: string) => f.includes("benchmark"))).toBe(
      true,
    );

    const validationRes = await request(app)
      .post(`/api/v1/browser/fill/${applicationId}`)
      .send({
        platform: "browser_mock",
        targetUrl: `http://127.0.0.1:${mockPort}/jobs/demo-role/apply?invalidEmail=1`,
        submit: false,
        headless: true,
      });
    expect(validationRes.status).toBe(200);
    expect(validationRes.body.data.status).toBe("ValidationFailed");
    expect(validationRes.body.data.pauseReason).toBe("VALIDATION_ERROR");
    expect(validationRes.body.data.validationErrors[0]).toContain("valid email");
  });

  it("submits to mock-portal ONLY when submitApplication, platform submit_with_approval, and Approval record are all active", async () => {
    const { owner, job, applicationId } = await seedReadyApplication();

    // Approve per-application package
    const approveRes = await request(app)
      .post(`/api/v1/applications/${applicationId}/approve`)
      .send({ decisionNotes: "Explicit approval for mock portal test." });
    expect(approveRes.status).toBe(200);

    // Enable global submitApplication + platform submit_with_approval
    await PreferencesModel.updateOne(
      { userId: owner._id },
      { $set: { "permissions.submitApplication": true } },
    );
    await IntegrationModel.findOneAndUpdate(
      { userId: owner._id, provider: "browser_mock" },
      {
        $set: {
          status: "Connected",
          browserConfig: {
            profilePath: "data/browser-profiles/browser_mock",
            allowedDomains: ["localhost", "127.0.0.1"],
            permittedActions: [
              "view_posting",
              "fill_form",
              "upload_resume",
              "submit_with_approval",
            ],
            lastVerifiedAt: new Date(),
          },
        },
      },
      { upsert: true },
    );

    const submitRes = await request(app)
      .post(`/api/v1/browser/fill/${applicationId}`)
      .send({ platform: "browser_mock", submit: true, headless: true });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.status).toBe("Submitted");
    expect(submitRes.body.data.submitted).toBe(true);
    expect(submitRes.body.data.receiptId).toMatch(/^MOCK-RCPT-/);

    expect(mockSubmissions).toHaveLength(1);
    expect(mockSubmissions[0]?.fullName).toBe("Aarav Sharma");
    expect(mockSubmissions[0]?.resumeFileName).toBe("approved-resume.pdf");

    const updatedApp = await ApplicationModel.findById(applicationId);
    expect(updatedApp?.applicationStatus).toBe("Applied");
    expect(updatedApp?.applicationConfirmation).toBe("Verified Receipt");
    expect(updatedApp?.appliedAt).not.toBeNull();

    const updatedJob = await JobModel.findById(job._id);
    expect(updatedJob?.applicationStatus).toBe("Applied");
  });
});
