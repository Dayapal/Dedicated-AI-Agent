import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createOrResearchCompany,
  detectSuspiciousCompanySignals,
  extractPublicCompanyMetadataFromHtml,
} from "../src/agents/research/companyResearchAgent.js";
import { GOOGLE_OAUTH_SCOPES } from "../src/integrations/google/googleOAuthService.js";
import {
  setSheetsAdapterFactoryForTests,
  type SheetsClientAdapter,
} from "../src/integrations/google/sheetsSyncService.js";
import { IntegrationModel } from "../src/models/Integration.js";
import { JobModel } from "../src/models/Job.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";
import { encryptStringAesGcm } from "../src/utils/crypto.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase6_research_test";
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = TEST_MONGO_URI;
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = TEST_ENC_KEY;

  const { connectDatabase } = await import("../src/config/db.js");
  await connectDatabase(TEST_MONGO_URI);
  await mongoose.connection.dropDatabase();

  const mod = await import("../src/app.js");
  app = mod.createApp();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
});

afterAll(async () => {
  setSheetsAdapterFactoryForTests(null);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

describe("Phase 6 Company Research & HR Contact Verification", () => {
  it("extracts verified public company metadata & published emails and flags suspicious employers", async () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "Organization",
              "name": "Nimbus Cloud",
              "description": "Cloud developer tools platform.",
              "industry": "Developer Software",
              "numberOfEmployees": { "value": 120 },
              "address": {
                "streetAddress": "100 MG Road",
                "addressLocality": "Bengaluru",
                "addressCountry": "India"
              },
              "sameAs": ["https://www.linkedin.com/company/nimbus-cloud"]
            }
          </script>
        </head>
        <body>
          <a href="/careers">Careers</a>
          <p>Reach us at careers@nimbus.example.com</p>
        </body>
      </html>
    `;

    const meta = extractPublicCompanyMetadataFromHtml(html, "https://nimbus.example.com");
    expect(meta.industry).toBe("Developer Software");
    expect(meta.companySize).toBe("120 employees");
    expect(meta.officeLocation).toBe("Bengaluru, India");
    expect(meta.publishedRecruitmentEmails).toEqual(["careers@nimbus.example.com"]);

    const scamFlags = detectSuspiciousCompanySignals({
      officialWebsite: null,
      textToScan:
        "Pay registration fee of Rs 2000 and contact hr.fake@gmail.com for instant offer without interview.",
    });
    expect(scamFlags.length).toBeGreaterThanOrEqual(2);

    const owner = await getOrCreateLocalOwner();
    await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0001",
      companyName: "Nimbus Cloud",
      jobTitle: "Full Stack Engineer",
      jobSource: "Greenhouse",
      jobAvailability: "Active",
      dedupFingerprint: "nimbus-cloud::fullstack::bengaluru",
    });

    const researched = await createOrResearchCompany(
      owner._id,
      {
        companyName: "Nimbus Cloud",
        officialWebsite: "https://nimbus.example.com",
        runPublicResearch: true,
      },
      {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl: async () => new Response(html, { status: 200 }),
      },
    );

    expect(researched.verificationStatus).toBe("Verified");
    expect(researched.relevantOpeningsCount).toBe(1);
    expect(researched.researchSourceUrl).toBe("https://nimbus.example.com");

    // Published careers@ email should automatically create a deduplicated Verified contact with blank phone
    const contactsRes = await request(app).get("/api/v1/contacts");
    expect(contactsRes.status).toBe(200);
    expect(contactsRes.body.data).toHaveLength(1);
    expect(contactsRes.body.data[0].officialRecruitmentEmail).toBe("careers@nimbus.example.com");
    expect(contactsRes.body.data[0].publicRecruitmentPhone).toBe("");
  });

  it("prevents duplicate HR contacts, enforces anti-guessing phone rules, and flags domain mismatches", async () => {
    const createCompanyRes = await request(app).post("/api/v1/companies").send({
      companyName: "Acme Systems",
      officialWebsite: "https://acme.example.com",
      runPublicResearch: false,
    });
    expect(createCompanyRes.status).toBe(201);
    const companyId = createCompanyRes.body.data._id as string;

    // Contact with unverified short/placeholder phone -> stored blank; free gmail domain -> flagged Needs Verification
    const contact1 = await request(app)
      .post("/api/v1/contacts")
      .send({
        companyId,
        recruiterName: "Asha Rao",
        designation: "HR Lead",
        officialRecruitmentEmail: "asha.hr@gmail.com",
        publicRecruitmentPhone: "123", // unverified short placeholder -> stripped to blank
        associatedJobIds: ["JOB-2026-0001"],
      });
    expect(contact1.status).toBe(201);
    expect(contact1.body.data.contact.publicRecruitmentPhone).toBe("");
    expect(contact1.body.data.contact.verificationStatus).toBe("Needs Verification");
    expect(contact1.body.data.contact.suspiciousFlags[0]).toMatch(/Free webmail domain/i);

    // Duplicate insert with same company + email merges instead of creating duplicate
    const contactDup = await request(app)
      .post("/api/v1/contacts")
      .send({
        companyId,
        recruiterName: "Asha Rao",
        officialRecruitmentEmail: "ASHA.HR@GMAIL.COM",
        associatedJobIds: ["JOB-2026-0002"],
      });
    expect(contactDup.status).toBe(200);
    expect(contactDup.body.data.outcome).toBe("updated");
    expect(contactDup.body.data.contact.associatedJobIds).toEqual([
      "JOB-2026-0001",
      "JOB-2026-0002",
    ]);

    const listContacts = await request(app).get("/api/v1/contacts");
    expect(listContacts.body.data).toHaveLength(1);

    const verifyRes = await request(app)
      .patch(`/api/v1/contacts/${contact1.body.data.contact._id}/verify`)
      .send({
        verificationStatus: "Flagged",
        notes: "Reported suspicious fee inquiry.",
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.verificationStatus).toBe("Flagged");
  });

  it("syncs Company Research and HR Contacts tabs and populates All Jobs HR columns in Google Sheets", async () => {
    const owner = await getOrCreateLocalOwner();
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
        spreadsheetId: "sheet-p6",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-p6/edit",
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
        return { updatedRange: `'${tab}'!A2:Z${1 + values.length}` };
      },
    };
    setSheetsAdapterFactoryForTests(async () => mockAdapter);

    const cmpRes = await request(app).post("/api/v1/companies").send({
      companyName: "Vertex Labs",
      officialWebsite: "https://vertex.example.com",
      runPublicResearch: false,
    });
    const companyId = cmpRes.body.data._id as string;

    await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0077",
      companyId: new mongoose.Types.ObjectId(companyId),
      companyName: "Vertex Labs",
      jobTitle: "Backend Engineer",
      jobSource: "Lever",
      dedupFingerprint: "vertex::backend::remote",
    });

    await request(app)
      .post("/api/v1/contacts")
      .send({
        companyId,
        recruiterName: "Riya Verma",
        designation: "Talent Partner",
        officialRecruitmentEmail: "riya@vertex.example.com",
        associatedJobIds: ["JOB-2026-0077"],
        verificationStatus: "Verified",
      });

    const syncRes = await request(app).post("/api/v1/sheets/sync-now");
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.pushedCreated).toBe(3); // 1 job + 1 company + 1 contact
    expect(appendedByTab["All Jobs"]?.[0]?.[27]).toBe("Riya Verma");
    expect(appendedByTab["All Jobs"]?.[0]?.[29]).toBe("riya@vertex.example.com");
    expect(appendedByTab["Company Research"]?.[0]?.[1]).toBe("Vertex Labs");
    expect(appendedByTab["HR and Recruiter Contacts"]?.[0]?.[4]).toBe("riya@vertex.example.com");
  });
});
