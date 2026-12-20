import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  buildWhatsappClickToChatUrl,
  sanitizePhoneDigitsForWaMe,
} from "../src/agents/outreach/whatsappDraftAgent.js";
import { GOOGLE_OAUTH_SCOPES } from "../src/integrations/google/googleOAuthService.js";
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

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase12_whatsapp_test";
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;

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
  setSheetsAdapterFactoryForTests(null);
});

afterAll(async () => {
  setSheetsAdapterFactoryForTests(null);
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

async function seedWhatsappBaseline(
  contactMode: "verified" | "needs_verification" | "none" = "verified",
) {
  const owner = await getOrCreateLocalOwner();

  await ResumeModel.create({
    userId: owner._id,
    versionLabel: "v4-approved",
    fileName: "approved-resume.pdf",
    storagePath: "uploads/resumes/mock.pdf",
    fileSha256: "sha-p12",
    fileSizeBytes: 1024,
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
  if (contactMode !== "none") {
    const contact = await RecruiterContactModel.create({
      userId: owner._id,
      internalContactId: "HRC-0001",
      companyId: company._id,
      companyName: "CloudScale",
      associatedJobIds: ["JOB-2026-1201"],
      recruiterName: "Meera Nair",
      designation: "Technical Recruiter",
      publicRecruitmentPhone: contactMode === "verified" ? "+91 98765-43210" : "9876500000",
      verificationStatus: contactMode === "verified" ? "Verified" : "Needs Verification",
    });
    contactId = contact._id;
  }

  const job = await JobModel.create({
    userId: owner._id,
    internalJobId: "JOB-2026-1201",
    companyId: company._id,
    recruiterContactId: contactId,
    companyName: "CloudScale",
    jobTitle: "Senior TypeScript Engineer",
    jobSource: "Greenhouse",
    dedupFingerprint: "cloudscale::ts::1201",
  });

  return { owner, job };
}

describe("Phase 12 WhatsApp Integration", () => {
  it("strips punctuation cleanly for wa.me URLs and rejects invalid phone placeholders", () => {
    expect(sanitizePhoneDigitsForWaMe("+91 98765-43210")).toBe("919876543210");
    expect(sanitizePhoneDigitsForWaMe("(415) 555-0199")).toBe("4155550199");
    expect(sanitizePhoneDigitsForWaMe("0000000000")).toBe("");
    expect(sanitizePhoneDigitsForWaMe("123")).toBe("");

    const waUrl = buildWhatsappClickToChatUrl("+91 (987) 654-3210", "Hello Meera & Team!");
    expect(waUrl).toBe("https://wa.me/919876543210?text=Hello%20Meera%20%26%20Team!");

    expect(() => buildWhatsappClickToChatUrl("N/A", "Hello")).toThrowError(/valid verified phone/i);
  });

  it("generates WhatsApp click-to-chat draft, prevents auto-send, and syncs Sheets tabs & columns", async () => {
    const { owner, job } = await seedWhatsappBaseline("verified");

    const createRes = await request(app).post(`/api/v1/drafts/whatsapp/generate/${job._id}`).send({
      customMessage:
        "Hello Meera, checking in regarding JOB-2026-1201 (Senior TypeScript Engineer).",
    });

    expect(createRes.status).toBe(201);
    const draft = createRes.body.data;
    expect(draft.internalDraftId).toBe("WAD-0001");
    expect(draft.channel).toBe("whatsapp");
    expect(draft.recipientAddressOrPhone).toBe("919876543210");
    expect(draft.draftStatus).toBe("Ready to Open");
    expect(draft.sentStatus).toBe("Not Sent");
    expect(draft.whatsappClickToChatUrl).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(decodeURIComponent(draft.whatsappClickToChatUrl.split("?text=")[1])).toContain(
      "JOB-2026-1201",
    );

    const listRes = await request(app).get("/api/v1/drafts/whatsapp");
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].internalDraftId).toBe("WAD-0001");

    await IntegrationModel.create({
      userId: owner._id,
      provider: "google",
      status: "Connected",
      scopes: [...GOOGLE_OAUTH_SCOPES],
      encryptedTokens: encryptStringAesGcm(
        JSON.stringify({
          access_token: "test-access-token",
          refresh_token: "test-refresh-token",
          expiry_date: Date.now() + 3_600_000,
        }),
        TEST_ENC_KEY,
      ),
      spreadsheetConfig: {
        spreadsheetId: "sheet-p12-1",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-p12-1/edit",
        spreadsheetTitle: "CareerPilot AI — Personal Job Application Tracker",
        connectedAt: new Date(),
      },
    });

    const appendedByTab: Record<string, unknown[][]> = {};
    const hyperlinkPayloads: Array<{ range?: string | null; values?: unknown[][] | null }> = [];
    const mockAdapter: SheetsClientAdapter = {
      createSpreadsheet: async () => ({}),
      getSpreadsheet: async () => ({}),
      batchUpdateSpreadsheet: async () => undefined,
      batchGetValues: async (_id, ranges) => ranges.map((r) => ({ range: r, values: [] })),
      batchUpdateValues: async (_id, _inputOption, data) => {
        hyperlinkPayloads.push(...data);
      },
      appendValues: async (_id, range, _opt, values) => {
        const tabMatch = range.match(/'([^']+)'/);
        const tab = tabMatch?.[1] ?? "All Jobs";
        appendedByTab[tab] = [...(appendedByTab[tab] ?? []), ...values];
        return { updatedRange: `'${tab}'!A2:N${1 + values.length}` };
      },
    };
    setSheetsAdapterFactoryForTests(async () => mockAdapter);

    const syncRes = await request(app).post("/api/v1/sheets/sync-now");
    expect(syncRes.status).toBe(200);
    expect(appendedByTab["All Jobs"]?.[0]?.[43]).toBe("Ready to Open"); // AR (index 43)
    expect(appendedByTab["HR and Recruiter Contacts"]?.[0]?.[13]).toBe("Ready to Open"); // N (index 13)
    expect(appendedByTab["WhatsApp Drafts"]?.[0]?.[0]).toBe("WAD-0001");
    expect(appendedByTab["WhatsApp Drafts"]?.[0]?.[5]).toBe("919876543210");
    expect(appendedByTab["WhatsApp Drafts"]?.[0]?.[9]).toBe("Ready to Open");
    expect(
      hyperlinkPayloads.some(
        (p) =>
          p.range?.includes("'WhatsApp Drafts'!H2") &&
          String(p.values?.[0]?.[0] ?? "").includes("https://wa.me/919876543210"),
      ),
    ).toBe(true);

    // Manual sent marking
    const markSentRes = await request(app)
      .patch(`/api/v1/drafts/${draft._id}/status`)
      .send({ sentStatus: "User Marked Sent", notes: "Sent manually via WhatsApp Web." });
    expect(markSentRes.status).toBe(200);
    expect(markSentRes.body.data.sentStatus).toBe("User Marked Sent");
    expect(markSentRes.body.data.contactedAt).not.toBeNull();
  });

  it("rejects unverified or missing phone numbers (400) and enforces createWhatsappDraft permission (403)", async () => {
    const { owner, job } = await seedWhatsappBaseline("needs_verification");

    const unverifiedRes = await request(app)
      .post(`/api/v1/drafts/whatsapp/generate/${job._id}`)
      .send({});
    expect(unverifiedRes.status).toBe(400);
    expect(unverifiedRes.body.error.code).toBe("UNVERIFIED_OR_MISSING_PHONE");

    await PreferencesModel.updateOne(
      { userId: owner._id },
      { $set: { "permissions.createWhatsappDraft": false } },
    );
    const deniedRes = await request(app)
      .post(`/api/v1/drafts/whatsapp/generate/${job._id}`)
      .send({ recipientPhone: "+1 415 555 0199" });
    expect(deniedRes.status).toBe(403);
    expect(deniedRes.body.error.code).toBe("PERMISSION_DENIED");
    expect(await CommunicationDraftModel.countDocuments({ userId: owner._id })).toBe(0);
  });
});
