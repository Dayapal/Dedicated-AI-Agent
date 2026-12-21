import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  sanitizeErrorMessage,
  setOrchestratorFetchOptionsForTests,
} from "../src/agents/orchestrator/orchestratorService.js";
import { setGmailAdapterFactoryForTests } from "../src/integrations/google/gmailDraftAgent.js";
import { GOOGLE_OAUTH_SCOPES } from "../src/integrations/google/googleOAuthService.js";
import {
  setSheetsAdapterFactoryForTests,
  type SheetsClientAdapter,
} from "../src/integrations/google/sheetsSyncService.js";
import { ApplicationModel } from "../src/models/Application.js";
import { CandidateProfileModel } from "../src/models/CandidateProfile.js";
import { IntegrationModel } from "../src/models/Integration.js";
import { PreferencesModel } from "../src/models/Preferences.js";
import { ResumeModel } from "../src/models/Resume.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";
import { encryptStringAesGcm } from "../src/utils/crypto.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase13_orchestrator_test";
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;
let tempDir: string;

const publicDnsLookup = async () => [{ address: "93.184.216.34", family: 4 }];

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = TEST_MONGO_URI;
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = TEST_ENC_KEY;
  process.env.GOOGLE_CLIENT_ID = "test-google-client";
  process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";

  await mongoose.connect(TEST_MONGO_URI);
  const mod = await import("../src/app.js");
  app = mod.createApp();
});

beforeEach(async () => {
  await mongoose.connection.db?.dropDatabase();
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "careerpilot-p13-"));
  setOrchestratorFetchOptionsForTests(undefined);
  setGmailAdapterFactoryForTests(null);
  setSheetsAdapterFactoryForTests(null);
});

afterAll(async () => {
  setOrchestratorFetchOptionsForTests(undefined);
  setGmailAdapterFactoryForTests(null);
  setSheetsAdapterFactoryForTests(null);
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

async function seedOrchestratorCandidate() {
  const owner = await getOrCreateLocalOwner();
  const pdfPath = path.join(tempDir, "approved-resume.pdf");
  const pdfBytes = Buffer.from("%PDF-1.4\n%CareerPilot Approved Resume PDF\n");
  await fs.writeFile(pdfPath, pdfBytes);

  await ResumeModel.create({
    userId: owner._id,
    versionLabel: "v5-approved",
    fileName: "approved-resume.pdf",
    storagePath: pdfPath,
    fileSha256: "sha-p13",
    fileSizeBytes: pdfBytes.length,
    extractedRawText: "Aarav Sharma Senior TypeScript React Node.js Engineer Bengaluru",
    structuredData: {
      personalDetails: {
        fullName: "Aarav Sharma",
        email: "aarav@example.com",
        phone: "9876543210",
        location: "Bengaluru",
        headline: "Full Stack TypeScript Engineer",
      },
      skillsByCategory: {
        languages: ["TypeScript", "JavaScript"],
        frontend: ["React"],
        backend: ["Node.js", "Express"],
        database: ["MongoDB"],
        deployment: [],
        other: [],
      },
      professionalExperience: [
        {
          jobTitle: "Software Engineer",
          company: "TechCorp",
          startDate: "2022-01",
          endDate: "Present",
          isCurrent: true,
          location: "Bengaluru",
          highlights: ["Built TypeScript APIs and React dashboards"],
          rawExcerpt: "Software Engineer at TechCorp",
        },
      ],
      projectsAndAchievements: [],
      qualificationsAndCertifications: [],
      links: {
        portfolioUrl: "",
        linkedinUrl: "",
        githubUrl: "https://github.com/aarav",
        otherUrls: [],
      },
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
      languages: ["TypeScript", "JavaScript"],
      frontend: ["React"],
      backend: ["Node.js", "Express"],
      database: ["MongoDB"],
      deployment: [],
      other: [],
    },
    verifiedAt: new Date(),
  });

  await PreferencesModel.create({
    userId: owner._id,
    preferredRoles: ["Full Stack Engineer", "TypeScript Engineer"],
    preferredLocations: ["Bengaluru", "Remote"],
    minimumMatchingScore: 50,
    maxJobsDaily: 10,
  });

  return owner;
}

describe("Phase 13 Agent Orchestration State Machine", () => {
  it("sanitizes bearer tokens, Google API keys, OAuth tokens, and secret assignments", () => {
    const dirty = new Error(
      "Request failed Bearer eyJhbGciOi.secretToken AIzaSySuperSecretKey12345 ya29.oauthSecret987 password=myPass123",
    );
    const cleaned = sanitizeErrorMessage(dirty);
    expect(cleaned).not.toContain("eyJhbGciOi");
    expect(cleaned).not.toContain("AIzaSySuperSecretKey12345");
    expect(cleaned).not.toContain("ya29.oauthSecret987");
    expect(cleaned).not.toContain("myPass123");
    expect(cleaned).toContain("[REDACTED]");
  });

  it("blocks orchestration cleanly when no active approved resume exists", async () => {
    await getOrCreateLocalOwner();
    const res = await request(app).post("/api/v1/agents/run").send({
      taskName: "Missing Resume Check",
      syncSheets: false,
    });

    expect(res.status).toBe(201);
    expect(res.body.data.executionStatus).toBe("Failed");
    expect(res.body.data.currentState).toBe("Blocked");
    expect(res.body.data.sanitizedErrorSummary).toMatch(/approved resume/i);
  });

  it("runs full pipeline end-to-end, pauses at Review Mode approval gate, and syncs Agent Activity Logs to Sheets", async () => {
    const owner = await seedOrchestratorCandidate();

    await IntegrationModel.create({
      userId: owner._id,
      provider: "google",
      status: "Connected",
      scopes: [...GOOGLE_OAUTH_SCOPES],
      encryptedTokens: encryptStringAesGcm(
        JSON.stringify({
          access_token: "ok",
          refresh_token: "rt",
          expiry_date: Date.now() + 3_600_000,
        }),
        TEST_ENC_KEY,
      ),
      spreadsheetConfig: {
        spreadsheetId: "sheet-p13",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-p13/edit",
        spreadsheetTitle: "CareerPilot AI — Personal Job Application Tracker",
        connectedAt: new Date(),
      },
    });

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("boards-api.greenhouse.io/v1/boards/acme/jobs")) {
        return new Response(
          JSON.stringify({
            jobs: [
              {
                id: 901,
                title: "Full Stack TypeScript Engineer",
                location: { name: "Bengaluru, India" },
                absolute_url: "https://boards.greenhouse.io/acme/jobs/901",
                updated_at: "2026-12-20T10:00:00Z",
                content:
                  "<p>Build TypeScript, React, Node.js, and MongoDB applications. Experience: 2-4 years.</p>",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("<html><title>Acme</title></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    };

    setOrchestratorFetchOptionsForTests({
      fetchImpl: mockFetch,
      lookupFn: publicDnsLookup,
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
        return { updatedRange: `'${tab}'!A2:Q${1 + values.length}` };
      },
    };
    setSheetsAdapterFactoryForTests(async () => mockAdapter);

    const runRes = await request(app)
      .post("/api/v1/agents/run")
      .send({
        taskName: "Phase 13 E2E Discovery & Prep",
        greenhouseBoards: ["acme"],
        maxApplicationsToPrepare: 2,
        syncSheets: true,
      });

    expect(runRes.status).toBe(201);
    const run = runRes.body.data;
    expect(run.executionId).toMatch(/^RUN-\d{8}-\d{3}$/);
    expect(run.executionStatus).toBe("Paused");
    expect(run.metrics.jobsDiscovered).toBe(1);
    expect(run.metrics.companiesResearched).toBe(1);
    expect(run.metrics.jobsAnalyzed).toBe(1);
    expect(run.metrics.applicationsPrepared).toBe(1);
    expect(run.metrics.applicationsConfirmed).toBe(0);
    expect(run.pendingApprovalIds).toHaveLength(1);
    expect(run.sheetsSyncStatus).toBe("Synced");

    // Verify application remained in Review Mode and was never auto-submitted
    const apps = await ApplicationModel.find({ userId: owner._id }).lean();
    expect(apps).toHaveLength(1);
    expect(apps[0]?.applicationStatus).toBe("Ready for Review");

    // Verify Agent Activity Logs tab synced in Google Sheets
    expect(appendedByTab["Agent Activity Logs"]?.[0]?.[0]).toBe(run.executionId);
    expect(appendedByTab["Agent Activity Logs"]?.[0]?.[7]).toBe("1"); // Jobs Discovered
    expect(appendedByTab["Agent Activity Logs"]?.[0]?.[8]).toBe("1"); // Jobs Analyzed
    expect(appendedByTab["Agent Activity Logs"]?.[0]?.[9]).toBe("1"); // Applications Prepared
    expect(appendedByTab["Agent Activity Logs"]?.[0]?.[13]).toBe("Synced");
    expect(appendedByTab["Agent Activity Logs"]?.[0]?.[14]).toBe("Paused");

    // Approve pending approval record cleanly
    const approvalId = run.pendingApprovalIds[0]!;
    const decideRes = await request(app)
      .post(`/api/v1/agents/approvals/${approvalId}/decide`)
      .send({ decision: "Approved", decisionNotes: "Reviewed and approved by owner." });
    expect(decideRes.status).toBe(200);
    expect(decideRes.body.data.status).toBe("Approved");

    // Verify audit log entries recorded without sensitive leakage
    const auditRes = await request(app).get("/api/v1/logs/audit");
    expect(auditRes.status).toBe(200);
    expect(
      auditRes.body.data.some((l: { action: string }) => l.action === "APPROVAL_GRANTED"),
    ).toBe(true);
    expect(
      auditRes.body.data.some(
        (l: { action: string }) => l.action === "ORCHESTRATOR_RUN_PAUSED_REVIEW",
      ),
    ).toBe(true);
  });

  it("blocks /agents/run immediately with 423 when Emergency Stop is active", async () => {
    await seedOrchestratorCandidate();

    await request(app).post("/api/v1/system/emergency-stop").send({});
    const blockedRes = await request(app).post("/api/v1/agents/run").send({});
    expect(blockedRes.status).toBe(423);
    expect(blockedRes.body.error.code).toBe("EMERGENCY_STOP_ACTIVE");
  });
});
