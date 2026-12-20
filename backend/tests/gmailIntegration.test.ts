import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setGmailAdapterFactoryForTests } from "../src/integrations/google/gmailDraftAgent.js";
import {
  GOOGLE_OAUTH_SCOPES,
  setGoogleOAuthFactoryForTests,
  type OAuth2Client,
} from "../src/integrations/google/googleOAuthService.js";
import {
  setSheetsAdapterFactoryForTests,
  type SheetsClientAdapter,
} from "../src/integrations/google/sheetsSyncService.js";
import { CandidateProfileModel } from "../src/models/CandidateProfile.js";
import { CommunicationDraftModel } from "../src/models/CommunicationDraft.js";
import { CompanyModel } from "../src/models/Company.js";
import { IntegrationModel } from "../src/models/Integration.js";
import { JobModel } from "../src/models/Job.js";
import { PreferencesModel } from "../src/models/Preferences.js";
import { RecruiterContactModel } from "../src/models/RecruiterContact.js";
import { ResumeModel } from "../src/models/Resume.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";
import { encryptStringAesGcm } from "../src/utils/crypto.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase11_gmail_test";
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;
let tempDir: string;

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
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "careerpilot-p11-"));
  setGmailAdapterFactoryForTests(null);
  setGoogleOAuthFactoryForTests(null);
  setSheetsAdapterFactoryForTests(null);
});

afterAll(async () => {
  setGmailAdapterFactoryForTests(null);
  setGoogleOAuthFactoryForTests(null);
  setSheetsAdapterFactoryForTests(null);
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

async function seedGmailBaseline(withContact = true) {
  const owner = await getOrCreateLocalOwner();
  const pdfPath = path.join(tempDir, "approved-resume.pdf");
  const pdfBytes = Buffer.from("%PDF-1.4\n%CareerPilot Approved Resume PDF\n");
  await fs.writeFile(pdfPath, pdfBytes);

  await ResumeModel.create({
    userId: owner._id,
    versionLabel: "v3-approved",
    fileName: "approved-resume.pdf",
    storagePath: pdfPath,
    fileSha256: "sha-p11",
    fileSizeBytes: pdfBytes.length,
    extractedRawText: "Aarav Sharma TypeScript Engineer",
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
        database: [],
        deployment: [],
        other: [],
      },
      professionalExperience: [],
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
      database: [],
      deployment: [],
      other: [],
    },
    githubUrl: "https://github.com/aarav",
    verifiedAt: new Date(),
  });

  await PreferencesModel.create({ userId: owner._id });

  const company = await CompanyModel.create({
    userId: owner._id,
    internalCompanyId: "CMP-0001",
    companyName: "CloudScale",
    normalizedName: "cloudscale",
  });

  let contactId: mongoose.Types.ObjectId | null = null;
  if (withContact) {
    const contact = await RecruiterContactModel.create({
      userId: owner._id,
      internalContactId: "HRC-0001",
      companyId: company._id,
      companyName: "CloudScale",
      associatedJobIds: ["JOB-2026-1101"],
      recruiterName: "Meera Nair",
      designation: "Technical Recruiter",
      officialRecruitmentEmail: "meera@cloudscale.example.com",
      verificationStatus: "Verified",
    });
    contactId = contact._id;
  }

  const job = await JobModel.create({
    userId: owner._id,
    internalJobId: "JOB-2026-1101",
    companyId: company._id,
    recruiterContactId: contactId,
    companyName: "CloudScale",
    jobTitle: "Full Stack TypeScript Engineer",
    jobSource: "Greenhouse",
    dedupFingerprint: "cloudscale::fs::1101",
  });

  return { owner, job, pdfBytes };
}

describe("Phase 11 Gmail Drafts, MIME Attachments, OAuth Expiry & Sheets Sync", () => {
  it("creates Gmail Draft with valid MIME PDF attachment, never marks Sent automatically, and syncs to Email Drafts + All Jobs + HR Contacts", async () => {
    const { owner, job, pdfBytes } = await seedGmailBaseline(true);

    const capturedRawMessages: string[] = [];
    setGmailAdapterFactoryForTests(async () => ({
      createDraft: async (rawBase64Url: string) => {
        capturedRawMessages.push(rawBase64Url);
        return { id: "r-draft-1101" };
      },
    }));

    const genRes = await request(app).post(`/api/v1/drafts/gmail/generate/${job._id}`).send({});
    expect(genRes.status).toBe(201);
    const draft = genRes.body.data;

    expect(draft.internalDraftId).toBe("EML-0001");
    expect(draft.gmailDraftId).toBe("r-draft-1101");
    expect(draft.draftStatus).toBe("Created in Gmail");
    expect(draft.sentStatus).toBe("Not Sent");
    expect(draft.contactedAt).toBeNull();
    expect(draft.recipientAddressOrPhone).toBe("meera@cloudscale.example.com");
    expect(draft.resumeAttached).toBe(true);

    // Decode base64url MIME payload and verify headers & PDF attachment
    expect(capturedRawMessages).toHaveLength(1);
    const decodedMime = Buffer.from(capturedRawMessages[0]!, "base64url").toString("utf8");
    expect(decodedMime).toContain("To: meera@cloudscale.example.com");
    expect(decodedMime).toContain("multipart/mixed");
    expect(decodedMime).toContain('Content-Type: application/pdf; name="approved-resume.pdf"');
    expect(decodedMime).toContain(pdfBytes.toString("base64"));

    // Verify Google Sheets sync populates Email Drafts tab + All Jobs AQ + HR Contacts M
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
        spreadsheetId: "sheet-p11",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-p11/edit",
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
        return { updatedRange: `'${tab}'!A2:O${1 + values.length}` };
      },
    };
    setSheetsAdapterFactoryForTests(async () => mockAdapter);

    const syncRes = await request(app).post("/api/v1/sheets/sync-now");
    expect(syncRes.status).toBe(200);
    expect(appendedByTab["All Jobs"]?.[0]?.[42]).toBe("Created in Gmail"); // AQ
    expect(appendedByTab["HR and Recruiter Contacts"]?.[0]?.[12]).toBe("Created in Gmail"); // M
    expect(appendedByTab["Email Drafts"]?.[0]?.[0]).toBe("EML-0001");
    expect(appendedByTab["Email Drafts"]?.[0]?.[9]).toBe("r-draft-1101");
    expect(appendedByTab["Email Drafts"]?.[0]?.[12]).toBe("Not Sent");

    // Manual sent marking by user
    const markSentRes = await request(app)
      .patch(`/api/v1/drafts/${draft._id}/status`)
      .send({ sentStatus: "User Marked Sent", notes: "Sent from Gmail web UI." });
    expect(markSentRes.status).toBe(200);
    expect(markSentRes.body.data.sentStatus).toBe("User Marked Sent");
    expect(markSentRes.body.data.contactedAt).not.toBeNull();
  });

  it("enforces createGmailDraft permission (403) and blocks drafting when no verified email exists (400)", async () => {
    const { owner, job } = await seedGmailBaseline(false);

    const missingEmailRes = await request(app)
      .post(`/api/v1/drafts/gmail/generate/${job._id}`)
      .send({});
    expect(missingEmailRes.status).toBe(400);
    expect(missingEmailRes.body.error.code).toBe("MISSING_RECIPIENT_EMAIL");

    await PreferencesModel.updateOne(
      { userId: owner._id },
      { $set: { "permissions.createGmailDraft": false } },
    );
    const blockedRes = await request(app)
      .post(`/api/v1/drafts/gmail/generate/${job._id}`)
      .send({ recipientEmail: "verified@cloudscale.example.com" });
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.error.code).toBe("PERMISSION_DENIED");
    expect(await CommunicationDraftModel.countDocuments({ userId: owner._id })).toBe(0);
  });

  it("detects OAuth expiry (invalid_grant) cleanly and marks Google integration Expired for re-auth", async () => {
    const { owner, job } = await seedGmailBaseline(true);

    await IntegrationModel.create({
      userId: owner._id,
      provider: "google",
      status: "Connected",
      scopes: [...GOOGLE_OAUTH_SCOPES],
      encryptedTokens: encryptStringAesGcm(
        JSON.stringify({
          access_token: "expired-token",
          refresh_token: "revoked-refresh-token",
          expiry_date: Date.now() - 10_000,
        }),
        TEST_ENC_KEY,
      ),
    });

    setGoogleOAuthFactoryForTests({
      createClient: () =>
        ({
          setCredentials: () => undefined,
          refreshAccessToken: async () => {
            throw new Error("invalid_grant");
          },
        }) as unknown as OAuth2Client,
    });

    const res = await request(app).post(`/api/v1/drafts/gmail/generate/${job._id}`).send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("GOOGLE_AUTH_EXPIRED");

    const updatedIntegration = await IntegrationModel.findOne({
      userId: owner._id,
      provider: "google",
    });
    expect(updatedIntegration?.status).toBe("Expired");
  });
});
