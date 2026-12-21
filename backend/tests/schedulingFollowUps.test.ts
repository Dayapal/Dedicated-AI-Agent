import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GOOGLE_OAUTH_SCOPES } from "../src/integrations/google/googleOAuthService.js";
import {
  setSheetsAdapterFactoryForTests,
  type SheetsClientAdapter,
} from "../src/integrations/google/sheetsSyncService.js";
import { setRedisProbeForTests } from "../src/integrations/scheduler/schedulerService.js";
import { ApplicationModel } from "../src/models/Application.js";
import { CandidateProfileModel } from "../src/models/CandidateProfile.js";
import { CompanyModel } from "../src/models/Company.js";
import { IntegrationModel } from "../src/models/Integration.js";
import { JobModel } from "../src/models/Job.js";
import { PreferencesModel } from "../src/models/Preferences.js";
import { RecruiterContactModel } from "../src/models/RecruiterContact.js";
import { ResumeModel } from "../src/models/Resume.js";
import { SpreadsheetSyncRecordModel } from "../src/models/SpreadsheetSyncRecord.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";
import { encryptStringAesGcm } from "../src/utils/crypto.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase14_sched_test";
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
  setRedisProbeForTests(null);
});

afterAll(async () => {
  setSheetsAdapterFactoryForTests(null);
  setRedisProbeForTests(null);
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

async function seedPhase14Baseline() {
  const owner = await getOrCreateLocalOwner();

  const resume = await ResumeModel.create({
    userId: owner._id,
    versionLabel: "v6-approved",
    fileName: "approved-resume.pdf",
    storagePath: "uploads/resumes/mock.pdf",
    fileSha256: "sha-p14",
    fileSizeBytes: 1024,
    extractedRawText: "Aarav Sharma TypeScript React Node.js Engineer",
    structuredData: {
      personalDetails: {
        fullName: "Aarav Sharma",
        email: "aarav@example.com",
        phone: "9876543210",
        location: "Bengaluru",
        headline: "Full Stack TypeScript Engineer",
      },
      skillsByCategory: {
        languages: ["TypeScript"],
        frontend: ["React"],
        backend: ["Node.js"],
        database: ["MongoDB"],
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
      database: ["MongoDB"],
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

  await RecruiterContactModel.create({
    userId: owner._id,
    internalContactId: "HRC-0001",
    companyId: company._id,
    companyName: "CloudScale",
    associatedJobIds: ["JOB-2026-1401"],
    recruiterName: "Meera Nair",
    designation: "Technical Recruiter",
    officialRecruitmentEmail: "meera@cloudscale.example.com",
    verificationStatus: "Verified",
  });

  const job = await JobModel.create({
    userId: owner._id,
    internalJobId: "JOB-2026-1401",
    companyId: company._id,
    companyName: "CloudScale",
    jobTitle: "Full Stack TypeScript Engineer",
    requiredSkills: ["TypeScript", "React", "GraphQL"],
    jobSource: "Greenhouse",
    applicationStatus: "Applied",
    dedupFingerprint: "cloudscale::fs::1401",
  });

  const application = await ApplicationModel.create({
    userId: owner._id,
    internalApplicationId: "APP-0001",
    userIdRef: owner._id,
    jobId: job._id,
    internalJobId: job.internalJobId,
    companyName: job.companyName,
    jobTitle: job.jobTitle,
    resumeId: resume._id,
    resumeVersionLabel: resume.versionLabel,
    coverLetterText: "Cover letter body.",
    coverLetterStatus: "Approved",
    applicationStatus: "Applied",
    appliedAt: new Date("2026-12-18T10:00:00.000Z"),
  });

  return { owner, job, application };
}

describe("Phase 14 Scheduling, Interviews, Follow-ups & 2-Way Sync", () => {
  it("persists schedules, validates cron expressions, handles pause/resume, and detects worker-offline health", async () => {
    await seedPhase14Baseline();

    // Offline Redis detection (default when REDIS_URL is unset or offline)
    const offlineOverview = await request(app).get("/api/v1/schedules");
    expect(offlineOverview.status).toBe(200);
    expect(offlineOverview.body.data.workerOnline).toBe(false);
    expect(offlineOverview.body.data.schedules).toHaveLength(4);

    // Online BullMQ detection when Redis probe passes
    setRedisProbeForTests(async () => ({
      redisStatus: "connected",
      workerOnline: true,
      activeEngine: "bullmq",
      workerError: null,
    }));
    const onlineOverview = await request(app).get("/api/v1/schedules");
    expect(onlineOverview.body.data.workerOnline).toBe(true);
    expect(onlineOverview.body.data.activeEngine).toBe("bullmq");

    // Rejects invalid cron expression
    const badCronRes = await request(app)
      .put("/api/v1/schedules")
      .send({
        schedules: [{ taskKey: "daily_discovery", cronExpression: "invalid-cron" }],
      });
    expect(badCronRes.status).toBe(400);
    expect(badCronRes.body.error.code).toBe("INVALID_CRON_EXPRESSION");

    // Valid schedule update + pause + resume
    const putRes = await request(app)
      .put("/api/v1/schedules")
      .send({
        schedules: [
          {
            taskKey: "daily_discovery",
            cronExpression: "0 8 * * *",
            enabled: true,
            maxJobsPerRun: 15,
            maxAttempts: 4,
          },
        ],
      });
    expect(putRes.status).toBe(200);
    expect(putRes.body.data[0].maxJobsPerRun).toBe(15);

    const pauseRes = await request(app).post("/api/v1/schedules/daily_discovery/pause");
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.data.paused).toBe(true);

    const resumeRes = await request(app).post("/api/v1/schedules/daily_discovery/resume");
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.data.paused).toBe(false);
  });

  it("schedules interviews with prep topics and enforces automatic follow-up stop on Rejected/Withdrawn", async () => {
    const { application } = await seedPhase14Baseline();

    const ivRes = await request(app).post("/api/v1/interviews").send({
      applicationId: application._id,
      interviewDate: "2026-12-26",
      interviewTime: "15:00",
      timeZone: "IST",
      interviewMode: "Video",
      interviewRound: "System Design",
      meetingLink: "https://meet.example.com/1401",
      generatePrepTopics: true,
    });
    expect(ivRes.status).toBe(201);
    const iv = ivRes.body.data;
    expect(iv.internalInterviewId).toBe("INT-0001");
    expect(iv.preparationTopics.length).toBeGreaterThan(0);
    expect(iv.preparationTopics.join(" ")).toContain("TypeScript");

    // Create due follow-up and draft message
    const fuRes = await request(app).post("/api/v1/follow-ups").send({
      applicationId: application._id,
      nextFollowUpDate: "2026-12-20",
      followUpMethod: "Email",
    });
    expect(fuRes.status).toBe(201);
    const fu = fuRes.body.data;
    expect(fu.internalFollowUpId).toBe("FUP-0001");
    expect(fu.followUpStatus).toBe("Due");

    const draftRes = await request(app)
      .post(`/api/v1/follow-ups/${fu._id}/generate-draft`)
      .send({ customAngle: "Highlighting my TypeScript & React API delivery." });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.data.followUpStatus).toBe("Draft Ready");
    expect(draftRes.body.data.followUpDraft).toContain("APP-0001");

    // Trigger daily summary schedule
    const summaryTrigger = await request(app).post("/api/v1/schedules/daily_summary/trigger");
    expect(summaryTrigger.status).toBe(200);
    expect(summaryTrigger.body.data.lastStatus).toBe("Succeeded");
    expect(summaryTrigger.body.data.lastSummary).toContain("Interviews=1");

    // Mark application Rejected -> automatically stops follow-up and blocks further drafts
    await request(app)
      .patch(`/api/v1/applications/${application._id}`)
      .send({ applicationStatus: "Rejected" });

    const listFuRes = await request(app).get("/api/v1/follow-ups");
    expect(listFuRes.status).toBe(200);
    expect(listFuRes.body.data[0].followUpStatus).toBe("Stopped");
    expect(listFuRes.body.data[0].stopReason).toBe("Application Rejected");

    const blockedDraft = await request(app)
      .post(`/api/v1/follow-ups/${fu._id}/generate-draft`)
      .send({});
    expect(blockedDraft.status).toBe(409);
    expect(blockedDraft.body.error.code).toBe("FOLLOW_UP_STOPPED");
  });

  it("syncs Interview Tracker & Follow-up Tracker to Sheets and detects/resolves 2-way conflicts cleanly", async () => {
    const { owner, application } = await seedPhase14Baseline();

    await request(app).post("/api/v1/interviews").send({
      applicationId: application._id,
      interviewDate: "2026-12-27",
      interviewRound: "Round 1",
    });
    const fuRes = await request(app).post("/api/v1/follow-ups").send({
      applicationId: application._id,
      nextFollowUpDate: "2026-12-29",
    });
    const followUpId = fuRes.body.data._id;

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
        spreadsheetId: "sheet-p14",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-p14/edit",
        spreadsheetTitle: "CareerPilot AI — Personal Job Application Tracker",
        connectedAt: new Date(),
      },
    });

    const appendedByTab: Record<string, unknown[][]> = {};
    let sheetFollowUpDate = "2026-12-29";
    let sheetFollowUpResponse = "No Response";
    let sheetFollowUpNotes = "";
    let followUpRowExists = false;

    const mockAdapter: SheetsClientAdapter = {
      createSpreadsheet: async () => ({}),
      getSpreadsheet: async () => ({}),
      batchUpdateSpreadsheet: async () => undefined,
      batchGetValues: async (_id, ranges) =>
        ranges.map((r) => {
          if (r.startsWith("'Follow-up Tracker'!A2:A") && followUpRowExists) {
            return { range: r, values: [["FUP-0001"]] };
          }
          if (r.startsWith("'Follow-up Tracker'!H2:H") && followUpRowExists) {
            return { range: r, values: [[sheetFollowUpDate]] };
          }
          if (r.startsWith("'Follow-up Tracker'!L2:M") && followUpRowExists) {
            return { range: r, values: [[sheetFollowUpResponse, sheetFollowUpNotes]] };
          }
          return { range: r, values: [] };
        }),
      batchUpdateValues: async () => undefined,
      appendValues: async (_id, range, _opt, values) => {
        const tabMatch = range.match(/'([^']+)'/);
        const tab = tabMatch?.[1] ?? "All Jobs";
        appendedByTab[tab] = [...(appendedByTab[tab] ?? []), ...values];
        if (tab === "Follow-up Tracker") followUpRowExists = true;
        return { updatedRange: `'${tab}'!A2:R${1 + values.length}` };
      },
    };
    setSheetsAdapterFactoryForTests(async () => mockAdapter);

    // 1st Sync: pushes Interview Tracker, Follow-up Tracker, Applied Jobs (Q & S), All Jobs (AS & AT)
    const sync1 = await request(app).post("/api/v1/sheets/sync-now");
    expect(sync1.status).toBe(200);
    expect(appendedByTab["Interview Tracker"]?.[0]?.[0]).toBe("INT-0001");
    expect(appendedByTab["Follow-up Tracker"]?.[0]?.[0]).toBe("FUP-0001");
    expect(appendedByTab["All Jobs"]?.[0]?.[44]).toBe("2026-12-29"); // AS
    expect(appendedByTab["All Jobs"]?.[0]?.[45]).toBe("Scheduled"); // AT
    expect(appendedByTab["Applied Jobs"]?.[0]?.[16]).toBe("2026-12-29"); // Q
    expect(appendedByTab["Applied Jobs"]?.[0]?.[18]).toBe("Scheduled"); // S

    // Simultaneous edit on BOTH MongoDB and Google Sheet -> Conflict detected cleanly
    sheetFollowUpDate = "2027-01-05";
    sheetFollowUpResponse = "Recruiter Replied in Sheet";
    sheetFollowUpNotes = "Edited in Sheet";
    await request(app)
      .patch(`/api/v1/follow-ups/${followUpId}`)
      .send({ nextFollowUpDate: "2027-01-02", notes: "Edited in Mongo" });

    const sync2 = await request(app).post("/api/v1/sheets/sync-now");
    expect(sync2.status).toBe(200);
    expect(sync2.body.data.conflictsDetected).toBe(1);

    const conflictsRes = await request(app).get("/api/v1/sheets/conflicts");
    expect(conflictsRes.status).toBe(200);
    expect(conflictsRes.body.data).toHaveLength(1);
    const conflictId = conflictsRes.body.data[0]._id;

    const resolveRes = await request(app)
      .post(`/api/v1/sheets/conflicts/${conflictId}/resolve`)
      .send({ resolution: "accept_sheet" });
    expect(resolveRes.status).toBe(200);

    const updatedFu = await request(app).get("/api/v1/follow-ups");
    expect(updatedFu.body.data[0].nextFollowUpDate).toBe("2027-01-05");
    expect(updatedFu.body.data[0].recruiterResponse).toBe("Recruiter Replied in Sheet");

    expect(
      await SpreadsheetSyncRecordModel.countDocuments({
        userId: owner._id,
        syncStatus: "Conflict",
      }),
    ).toBe(0);
  });
});
