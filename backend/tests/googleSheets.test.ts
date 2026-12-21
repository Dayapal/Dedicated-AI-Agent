import mongoose from "mongoose";
import type { sheets_v4 } from "googleapis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  getAuthorizedGoogleOAuthClient,
  GOOGLE_OAUTH_SCOPES,
  setGoogleOAuthFactoryForTests,
  type OAuth2Client,
} from "../src/integrations/google/googleOAuthService.js";
import {
  ALL_JOBS_HEADERS,
  TRACKER_SPREADSHEET_TITLE,
  WORKSHEET_SPECS,
} from "../src/integrations/google/sheetsSchemaBuilder.js";
import {
  computeBackoffDelayMs,
  setSheetsAdapterFactoryForTests,
  type SheetsClientAdapter,
} from "../src/integrations/google/sheetsSyncService.js";
import { IntegrationModel } from "../src/models/Integration.js";
import { JobModel } from "../src/models/Job.js";
import { SynchronizationJobModel } from "../src/models/SynchronizationJob.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";
import { decryptStringAesGcm, encryptStringAesGcm } from "../src/utils/crypto.js";
import { buildSafeHyperlinkFormula, sanitizeSheetCell } from "../src/utils/sheetSanitizer.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase5_sheets_test";
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;

class InMemoryMockSheetsAdapter implements SheetsClientAdapter {
  public createdPayload: sheets_v4.Schema$Spreadsheet | null = null;
  public batchStructureRequests: sheets_v4.Schema$Request[] = [];
  public valueBatches: Array<{
    option: "RAW" | "USER_ENTERED";
    data: sheets_v4.Schema$ValueRange[];
  }> = [];
  public rows: unknown[][] = []; // 0-indexed, row 0 = headers, row 1+ = data rows (sheet row 2+)
  public failNextWith: Error | null = null;

  public async createSpreadsheet(requestBody: sheets_v4.Schema$Spreadsheet) {
    this.createdPayload = requestBody;
    return {
      spreadsheetId: "sheet-test-123",
      spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-test-123/edit",
      properties: requestBody.properties,
      sheets: requestBody.sheets,
    };
  }

  public async getSpreadsheet(spreadsheetId: string) {
    return {
      spreadsheetId,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
      properties: { title: TRACKER_SPREADSHEET_TITLE },
      sheets: WORKSHEET_SPECS.map((s, idx) => ({
        properties: { sheetId: idx + 1, title: s.title },
      })),
    };
  }

  public async batchUpdateSpreadsheet(
    _spreadsheetId: string,
    requests: sheets_v4.Schema$Request[],
  ) {
    this.batchStructureRequests.push(...requests);
  }

  public async batchGetValues(_spreadsheetId: string, ranges: string[]) {
    if (this.failNextWith) {
      const err = this.failNextWith;
      this.failNextWith = null;
      throw err;
    }

    const dataRows = this.rows.slice(1);
    return ranges.map((range) => {
      if (range.includes("A2:A")) {
        return { range, values: dataRows.map((r) => [r[0] ?? ""]) };
      }
      if (range.includes("AM2:AN")) {
        return { range, values: dataRows.map((r) => [r[38] ?? "", r[39] ?? ""]) };
      }
      if (range.includes("AX2:AX")) {
        return { range, values: dataRows.map((r) => [r[49] ?? ""]) };
      }
      return { range, values: [] };
    });
  }

  public async batchUpdateValues(
    _spreadsheetId: string,
    valueInputOption: "RAW" | "USER_ENTERED",
    data: sheets_v4.Schema$ValueRange[],
  ) {
    if (this.failNextWith) {
      const err = this.failNextWith;
      this.failNextWith = null;
      throw err;
    }
    this.valueBatches.push({ option: valueInputOption, data });

    for (const item of data) {
      const range = item.range ?? "";
      const rowMatch = range.match(/'All Jobs'![A-Z]+(\d+)/);
      if (rowMatch?.[1] && item.values?.[0]) {
        const rowIndex = Number(rowMatch[1]) - 1;
        if (!this.rows[rowIndex]) this.rows[rowIndex] = new Array(50).fill("");
        const colMatch = range.match(/'All Jobs'!([A-Z]+)\d+/);
        if (colMatch?.[1] === "A") {
          this.rows[rowIndex] = [...item.values[0]];
        }
      } else if (range.includes("'All Jobs'!A1") && item.values?.[0]) {
        this.rows[0] = [...item.values[0]];
      }
    }
  }

  public async appendValues(
    _spreadsheetId: string,
    _range: string,
    valueInputOption: "RAW" | "USER_ENTERED",
    values: unknown[][],
  ) {
    if (this.failNextWith) {
      const err = this.failNextWith;
      this.failNextWith = null;
      throw err;
    }
    this.valueBatches.push({
      option: valueInputOption,
      data: [{ range: "'All Jobs'!A1", values }],
    });
    if (this.rows.length === 0) {
      this.rows.push([...ALL_JOBS_HEADERS]);
    }
    const startRow = this.rows.length + 1;
    for (const row of values) {
      this.rows.push([...row]);
    }
    return {
      updatedRange: `'All Jobs'!A${startRow}:AX${this.rows.length}`,
    };
  }
}

let mockSheets: InMemoryMockSheetsAdapter;
let revokedTokens: string[] = [];
let nextTokenResponse = {
  access_token: "ya29.mock-access-token",
  refresh_token: "1//mock-refresh-token",
  expiry_date: Date.now() + 3600_000,
  scope: GOOGLE_OAUTH_SCOPES.join(" "),
};
let refreshError: Error | null = null;

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = TEST_MONGO_URI;
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = TEST_ENC_KEY;
  process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-google-client-secret";
  process.env.GOOGLE_REDIRECT_URI = "http://localhost:4000/api/v1/google/callback";

  const { connectDatabase } = await import("../src/config/db.js");
  await connectDatabase(TEST_MONGO_URI);
  await mongoose.connection.dropDatabase();

  const mod = await import("../src/app.js");
  app = mod.createApp();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  mockSheets = new InMemoryMockSheetsAdapter();
  revokedTokens = [];
  refreshError = null;
  nextTokenResponse = {
    access_token: "ya29.mock-access-token",
    refresh_token: "1//mock-refresh-token",
    expiry_date: Date.now() + 3600_000,
    scope: GOOGLE_OAUTH_SCOPES.join(" "),
  };

  setGoogleOAuthFactoryForTests({
    createClient: () =>
      ({
        generateAuthUrl: (opts: { state?: string }) =>
          `https://accounts.google.com/o/oauth2/v2/auth?state=${opts.state ?? ""}`,
        getToken: async () => ({ tokens: nextTokenResponse }),
        setCredentials: () => undefined,
        revokeToken: async (token: string) => {
          revokedTokens.push(token);
          return {};
        },
        refreshAccessToken: async () => {
          if (refreshError) throw refreshError;
          return {
            credentials: {
              access_token: "ya29.refreshed-access",
              expiry_date: Date.now() + 3600_000,
            },
          };
        },
      }) as unknown as OAuth2Client,
  });

  setSheetsAdapterFactoryForTests(async () => mockSheets);
});

afterAll(async () => {
  setGoogleOAuthFactoryForTests(null);
  setSheetsAdapterFactoryForTests(null);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

describe("Phase 5 Google OAuth, Security & Sheets Foundation", () => {
  it("neutralizes formula injection payloads and builds safe hyperlink formulas", () => {
    expect(sanitizeSheetCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(sanitizeSheetCell("+1+2")).toBe("'+1+2");
    expect(sanitizeSheetCell("-SUM(A1:A2)")).toBe("'-SUM(A1:A2)");
    expect(sanitizeSheetCell("@IMPORTXML()")).toBe("'@IMPORTXML()");
    expect(sanitizeSheetCell("\t=1")).toBe("'\t=1");
    expect(sanitizeSheetCell("\r=1")).toBe("'\r=1");
    expect(sanitizeSheetCell("Acme Systems")).toBe("Acme Systems");

    expect(buildSafeHyperlinkFormula("javascript:alert(1)", "Bad")).toBe("Not Available");
    expect(buildSafeHyperlinkFormula("https://acme.com/jobs/1", "Apply")).toBe(
      '=HYPERLINK("https://acme.com/jobs/1", "Apply")',
    );
  });

  it("handles OAuth connect, AES-256-GCM encryption, expired invalid_grant detection, and disconnect", async () => {
    const authRes = await request(app).get("/api/v1/google/auth-url");
    expect(authRes.status).toBe(200);
    const authUrl = new URL(authRes.body.data.authUrl as string);
    const state = authUrl.searchParams.get("state");
    const cookies = authRes.headers["set-cookie"];
    expect(state).toBeTruthy();
    expect(cookies).toBeTruthy();

    // Tampered state must be rejected
    const badCallback = await request(app)
      .get(`/api/v1/google/callback?code=abc&state=tampered`)
      .set("Cookie", cookies!);
    expect(badCallback.status).toBe(400);

    const okCallback = await request(app)
      .get(`/api/v1/google/callback?code=valid-code&state=${state}`)
      .set("Cookie", cookies!)
      .set("Accept", "application/json");
    expect(okCallback.status).toBe(200);
    expect(okCallback.body.data.status).toBe("Connected");

    const owner = await getOrCreateLocalOwner();
    const stored = await IntegrationModel.findOne({ userId: owner._id, provider: "google" });
    expect(stored?.encryptedTokens?.ciphertext).toBeTruthy();
    expect(JSON.stringify(stored)).not.toContain("ya29.mock-access-token");
    const decrypted = JSON.parse(decryptStringAesGcm(stored!.encryptedTokens!, TEST_ENC_KEY)) as {
      access_token: string;
    };
    expect(decrypted.access_token).toBe("ya29.mock-access-token");

    // Simulate expired token + invalid_grant refresh failure
    stored!.encryptedTokens = encryptStringAesGcm(
      JSON.stringify({
        access_token: "old",
        refresh_token: "revoked-refresh",
        expiry_date: Date.now() - 10_000,
      }),
      TEST_ENC_KEY,
    );
    await stored!.save();
    refreshError = Object.assign(new Error("invalid_grant"), { status: 401 });

    await expect(getAuthorizedGoogleOAuthClient(owner._id)).rejects.toMatchObject({
      statusCode: 401,
      code: "GOOGLE_AUTH_EXPIRED",
    });

    const afterExpired = await IntegrationModel.findOne({ userId: owner._id, provider: "google" });
    expect(afterExpired?.status).toBe("Expired");

    // Disconnect revokes token & clears encrypted payload
    const discRes = await request(app).post("/api/v1/google/disconnect");
    expect(discRes.status).toBe(200);
    expect(revokedTokens).toContain("revoked-refresh");

    const afterDisconnect = await IntegrationModel.findOne({
      userId: owner._id,
      provider: "google",
    });
    expect(afterDisconnect?.status).toBe("Disconnected");
    expect(afterDisconnect?.encryptedTokens).toBeNull();
  });

  it("creates 10-tab tracker with 50 All Jobs cols, syncs without duplicates, and handles reordered rows", async () => {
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
    });

    const createRes = await request(app).post("/api/v1/sheets/create");
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.spreadsheetTitle).toBe(TRACKER_SPREADSHEET_TITLE);
    expect(mockSheets.createdPayload?.sheets).toHaveLength(10);
    expect(ALL_JOBS_HEADERS).toHaveLength(50);

    // Verify formatting requests include freeze, filter, banding, validation, conditional format, protection
    const requestTypes = mockSheets.batchStructureRequests.map((r) => Object.keys(r)[0]);
    expect(requestTypes).toContain("setBasicFilter");
    expect(requestTypes).toContain("addBanding");
    expect(requestTypes).toContain("setDataValidation");
    expect(requestTypes).toContain("addConditionalFormatRule");
    expect(requestTypes).toContain("addProtectedRange");

    // Seed two jobs, including one with formula-injection payload
    const j1 = await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0001",
      companyName: "=CMD('evil')",
      jobTitle: "Full Stack Engineer",
      jobSource: "Greenhouse",
      originalJobUrl: "https://boards.greenhouse.io/acme/jobs/1",
      dedupFingerprint: "evil::fullstack::remote",
      priority: "High",
      applicationStatus: "Discovered",
    });
    const j2 = await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0002",
      companyName: "Nimbus Labs",
      jobTitle: "Backend Developer",
      jobSource: "Lever",
      originalJobUrl: "https://jobs.lever.co/nimbus/2",
      dedupFingerprint: "nimbus::backend::remote",
      priority: "Medium",
      applicationStatus: "Discovered",
    });

    const sync1 = await request(app).post("/api/v1/sheets/sync-now");
    expect(sync1.status).toBe(200);
    expect(sync1.body.data.pushedCreated).toBe(2);
    expect(mockSheets.rows).toHaveLength(3); // 1 header + 2 rows

    // Verify formula-injection payload was written ONLY via RAW and prefixed with '
    const rawAppend = mockSheets.valueBatches.find((b) => b.option === "RAW");
    expect(rawAppend?.data[0]?.values?.[0]?.[2]).toBe("'=CMD('evil')");

    // Repeated sync with no changes creates 0 duplicates
    const sync2 = await request(app).post("/api/v1/sheets/sync-now");
    expect(sync2.status).toBe(200);
    expect(sync2.body.data.pushedCreated).toBe(0);
    expect(sync2.body.data.pushedUpdated).toBe(0);
    expect(mockSheets.rows).toHaveLength(3);

    // Reorder rows manually in the sheet (swap row 2 and row 3) + update j1 in MongoDB
    const row2 = mockSheets.rows[1]!;
    const row3 = mockSheets.rows[2]!;
    mockSheets.rows[1] = row3;
    mockSheets.rows[2] = row2;

    j1.notes = "Updated after reorder";
    await j1.save();

    const sync3 = await request(app).post("/api/v1/sheets/sync-now");
    expect(sync3.status).toBe(200);
    expect(sync3.body.data.pushedUpdated).toBe(1);
    // j1 moved to sheet row 3 (index 2) and must be updated there, leaving j2 at row 2 intact!
    expect(mockSheets.rows[1]?.[0]).toBe(j2.internalJobId);
    expect(mockSheets.rows[2]?.[0]).toBe(j1.internalJobId);
    expect(mockSheets.rows[2]?.[49]).toBe("Updated after reorder");
  });

  it("detects 2-way sync conflicts, resolves them, and records exponential backoff on HTTP 429", async () => {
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
        spreadsheetId: "sheet-test-123",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-test-123/edit",
        spreadsheetTitle: TRACKER_SPREADSHEET_TITLE,
        connectedAt: new Date(),
      },
    });

    const job = await JobModel.create({
      userId: owner._id,
      internalJobId: "JOB-2026-0010",
      companyName: "CloudCraft",
      jobTitle: "Platform Engineer",
      jobSource: "CareerPage",
      dedupFingerprint: "cloudcraft::platform::remote",
      priority: "Medium",
      applicationStatus: "Discovered",
      notes: "Initial note",
    });

    await request(app).post("/api/v1/sheets/sync-now");

    // Simultaneous edit: Mongo changes priority to High while Sheet changes notes to "Edited in Sheet"
    job.priority = "High";
    await job.save();
    mockSheets.rows[1]![49] = "Edited in Sheet";

    const conflictSync = await request(app).post("/api/v1/sheets/sync-now");
    expect(conflictSync.status).toBe(200);
    expect(conflictSync.body.data.conflictsDetected).toBe(1);

    const conflictsRes = await request(app).get("/api/v1/sheets/conflicts");
    expect(conflictsRes.status).toBe(200);
    expect(conflictsRes.body.data).toHaveLength(1);
    const conflictId = conflictsRes.body.data[0]._id as string;

    const resolveRes = await request(app)
      .post(`/api/v1/sheets/conflicts/${conflictId}/resolve`)
      .send({ resolution: "accept_sheet" });
    expect(resolveRes.status).toBe(200);

    const reloadedJob = await JobModel.findById(job._id);
    expect(reloadedJob?.notes).toBe("Edited in Sheet");

    // Rate limit 429 records retryable Failed job with exponential backoff
    mockSheets.failNextWith = Object.assign(new Error("Rate limit exceeded (429)"), {
      status: 429,
    });
    const rateLimitedSync = await request(app).post("/api/v1/sheets/sync-now");
    expect(rateLimitedSync.status).toBe(429);
    expect(rateLimitedSync.body.error.code).toBe("SHEETS_SYNC_RETRY_SCHEDULED");

    const failedJob = await SynchronizationJobModel.findOne({ status: "Failed" }).sort({
      createdAt: -1,
    });
    expect(failedJob).toBeTruthy();
    expect(failedJob?.attemptCount).toBe(1);
    expect(failedJob?.nextRetryAt).toBeTruthy();
    expect(computeBackoffDelayMs(1)).toBe(2000);
    expect(computeBackoffDelayMs(5)).toBe(32000);
  });
});
