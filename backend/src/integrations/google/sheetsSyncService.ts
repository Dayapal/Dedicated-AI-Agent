import crypto from "node:crypto";
import type { sheets_v4 } from "googleapis";
import {
  jobApplicationStatusSchema,
  jobPrioritySchema,
  type SheetSyncConflictDto,
  type SheetsStatusDto,
  type SheetsSyncResultDto,
} from "@careerpilot/shared";
import type { Types } from "mongoose";
import { enforceAutoStopForTerminalApplications } from "../../agents/followup/interviewFollowUpAgent.js";
import { ApplicationModel, type ApplicationDocument } from "../../models/Application.js";
import { AgentRunModel } from "../../models/AgentRun.js";
import { recordAuditLog } from "../../models/AuditLog.js";
import {
  CommunicationDraftModel,
  type CommunicationDraftDocument,
} from "../../models/CommunicationDraft.js";
import { CompanyModel, type CompanyDocument } from "../../models/Company.js";
import { FollowUpModel, type FollowUpDocument } from "../../models/FollowUp.js";
import { IntegrationModel } from "../../models/Integration.js";
import { InterviewModel, type InterviewDocument } from "../../models/Interview.js";
import { JobModel, type JobDocument } from "../../models/Job.js";
import { JobMatchModel, type JobMatchDocument } from "../../models/JobMatch.js";
import { ResumeModel } from "../../models/Resume.js";
import {
  RecruiterContactModel,
  type RecruiterContactDocument,
} from "../../models/RecruiterContact.js";
import { SpreadsheetSyncRecordModel } from "../../models/SpreadsheetSyncRecord.js";
import { SynchronizationJobModel } from "../../models/SynchronizationJob.js";
import {
  syncAgentActivityLogsTab,
  syncAppliedJobsTab,
  syncCompaniesAndContactsTabs,
  syncEmailDraftsTab,
  syncFollowUpTrackerTab,
  syncInterviewTrackerTab,
  syncWhatsappDraftsTab,
} from "./sheetsEntitySync.js";
import { AppError } from "../../utils/AppError.js";
import {
  buildSafeHyperlinkFormula,
  sanitizeSheetCell,
  sanitizeSheetTextPreview,
} from "../../utils/sheetSanitizer.js";
import { getAuthorizedGoogleOAuthClient, isGoogleOAuthConfigured } from "./googleOAuthService.js";
import {
  buildCreateSpreadsheetRequestBody,
  buildFormatSpreadsheetRequests,
  buildHeaderAndAnalyticsValuesData,
  TRACKER_SPREADSHEET_TITLE,
  WORKSHEET_SPECS,
} from "./sheetsSchemaBuilder.js";

export interface SheetsClientAdapter {
  createSpreadsheet: (
    requestBody: sheets_v4.Schema$Spreadsheet,
  ) => Promise<sheets_v4.Schema$Spreadsheet>;
  getSpreadsheet: (spreadsheetId: string) => Promise<sheets_v4.Schema$Spreadsheet>;
  batchUpdateSpreadsheet: (
    spreadsheetId: string,
    requests: sheets_v4.Schema$Request[],
  ) => Promise<void>;
  batchGetValues: (
    spreadsheetId: string,
    ranges: string[],
  ) => Promise<sheets_v4.Schema$ValueRange[]>;
  batchUpdateValues: (
    spreadsheetId: string,
    valueInputOption: "RAW" | "USER_ENTERED",
    data: sheets_v4.Schema$ValueRange[],
  ) => Promise<void>;
  appendValues: (
    spreadsheetId: string,
    range: string,
    valueInputOption: "RAW" | "USER_ENTERED",
    values: unknown[][],
  ) => Promise<{ updatedRange?: string | null }>;
}

export type SheetsAdapterFactory = (userId: Types.ObjectId) => Promise<SheetsClientAdapter>;

async function defaultSheetsAdapterFactory(userId: Types.ObjectId): Promise<SheetsClientAdapter> {
  const { client } = await getAuthorizedGoogleOAuthClient(userId);
  const { google } = await import("googleapis");
  const sheets = google.sheets({ version: "v4", auth: client });

  return {
    createSpreadsheet: async (requestBody) => {
      const res = await sheets.spreadsheets.create({ requestBody });
      return res.data;
    },
    getSpreadsheet: async (spreadsheetId) => {
      const res = await sheets.spreadsheets.get({ spreadsheetId });
      return res.data;
    },
    batchUpdateSpreadsheet: async (spreadsheetId, requests) => {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests },
      });
    },
    batchGetValues: async (spreadsheetId, ranges) => {
      const res = await sheets.spreadsheets.values.batchGet({
        spreadsheetId,
        ranges,
      });
      return res.data.valueRanges ?? [];
    },
    batchUpdateValues: async (spreadsheetId, valueInputOption, data) => {
      if (data.length === 0) return;
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption,
          data,
        },
      });
    },
    appendValues: async (spreadsheetId, range, valueInputOption, values) => {
      const res = await sheets.spreadsheets.values.append({
        spreadsheetId,
        range,
        valueInputOption,
        insertDataOption: "INSERT_ROWS",
        requestBody: { values },
      });
      return { updatedRange: res.data.updates?.updatedRange ?? null };
    },
  };
}

let adapterFactory: SheetsAdapterFactory = defaultSheetsAdapterFactory;

export function setSheetsAdapterFactoryForTests(factory: SheetsAdapterFactory | null): void {
  adapterFactory = factory ?? defaultSheetsAdapterFactory;
}

export function computeBackoffDelayMs(attemptCount: number): number {
  const exp = Math.max(0, attemptCount - 1);
  return Math.min(32_000, 2_000 * Math.pow(2, exp));
}

function isRetryableSheetsError(err: unknown): boolean {
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? (err as { status?: unknown }).status
      : typeof err === "object" && err !== null && "code" in err
        ? (err as { code?: unknown }).code
        : undefined;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();

  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /rate limit|quota|429|econnreset|etimedout|timeout|socket hang up|service unavailable/i.test(
      msg,
    )
  );
}

function formatDateYmd(date: Date | null | undefined): string {
  if (!date) return "";
  return date.toISOString().slice(0, 10);
}

function formatDateTimeYmdHm(date: Date | null | undefined): string {
  if (!date) return "";
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)}`;
}

/**
 * Produces both the sanitized RAW 50-column row (safe for values.append/batchUpdate RAW)
 * and the server-constructed hyperlink/numeric cells (safe for values.batchUpdate USER_ENTERED).
 */
export function mapJobToAllJobsCells(
  job: JobDocument,
  linkedCompany?: CompanyDocument | null,
  linkedContact?: RecruiterContactDocument | null,
  linkedMatch?: JobMatchDocument | null,
  linkedApplication?: ApplicationDocument | null,
  linkedEmailDraft?: CommunicationDraftDocument | null,
  linkedWhatsappDraft?: CommunicationDraftDocument | null,
  linkedFollowUp?: FollowUpDocument | null,
  linkedInterview?: InterviewDocument | null,
): {
  rawRow: string[];
  hyperlinkCells: Array<{ col: string; value: string }>;
  numericScore: number | null;
  hash: string;
} {
  const companyWebsite = job.companyWebsite ?? linkedCompany?.officialWebsite ?? null;
  const companyCareers = job.companyCareersPage ?? linkedCompany?.careersPage ?? null;
  const companyLinkedin = job.companyLinkedinUrl ?? linkedCompany?.linkedinPage ?? null;

  const rawRow: string[] = [
    sanitizeSheetCell(job.internalJobId), // A (0)
    formatDateYmd(job.dateDiscovered), // B (1)
    sanitizeSheetCell(job.companyName), // C (2)
    sanitizeSheetCell(companyWebsite ?? "Not Available"), // D (3) - replaced by HYPERLINK in USER_ENTERED
    sanitizeSheetCell(companyCareers ?? "Not Available"), // E (4)
    sanitizeSheetCell(companyLinkedin ?? "Not Available"), // F (5)
    sanitizeSheetCell(job.jobTitle), // G (6)
    sanitizeSheetCell(job.externalJobId ?? "Not Available"), // H (7)
    sanitizeSheetCell(job.jobSource), // I (8)
    sanitizeSheetCell(job.jobLocation || "Not Disclosed"), // J (9)
    sanitizeSheetCell(job.workMode), // K (10)
    sanitizeSheetCell(job.employmentType), // L (11)
    job.minSalary !== null && job.minSalary !== undefined ? String(job.minSalary) : "", // M (12)
    job.maxSalary !== null && job.maxSalary !== undefined ? String(job.maxSalary) : "", // N (13)
    sanitizeSheetCell(job.salaryDisplay || "Not Disclosed"), // O (14)
    sanitizeSheetCell(job.salaryCurrency || "Not Disclosed"), // P (15)
    job.minExperienceYears !== null && job.minExperienceYears !== undefined
      ? String(job.minExperienceYears)
      : "", // Q (16)
    job.maxExperienceYears !== null && job.maxExperienceYears !== undefined
      ? String(job.maxExperienceYears)
      : "", // R (17)
    sanitizeSheetCell(job.requiredQualification || "Not Disclosed"), // S (18)
    sanitizeSheetCell((job.requiredSkills ?? []).join(", ")), // T (19)
    sanitizeSheetCell((job.preferredSkills ?? []).join(", ")), // U (20)
    sanitizeSheetTextPreview(job.jobDescription, 4000), // V (21)
    sanitizeSheetTextPreview((job.jobResponsibilities ?? []).join("\n"), 2000), // W (22)
    sanitizeSheetCell(job.jobPostingDate || "Not Disclosed"), // X (23)
    sanitizeSheetCell(job.applicationDeadline || "Not Disclosed"), // Y (24)
    sanitizeSheetCell(job.originalJobUrl ?? "Not Available"), // Z (25)
    sanitizeSheetCell(job.directApplicationUrl ?? "Not Available"), // AA (26)
    sanitizeSheetCell(linkedContact?.recruiterName ?? "Not Available"), // AB (27) HR Name
    sanitizeSheetCell(linkedContact?.designation ?? "Not Available"), // AC (28) HR Designation
    sanitizeSheetCell(linkedContact?.officialRecruitmentEmail ?? "Not Available"), // AD (29) Recruitment Email
    sanitizeSheetCell(linkedContact?.publicRecruitmentPhone ?? ""), // AE (30) Recruitment Phone Number
    sanitizeSheetCell(linkedContact?.recruiterProfileUrl ?? "Not Available"), // AF (31) Recruiter Profile URL
    sanitizeSheetCell(linkedContact?.contactSourceUrl ?? "Not Available"), // AG (32) Contact Source URL
    sanitizeSheetCell(linkedContact?.verificationStatus ?? "Needs Verification"), // AH (33) Contact Verification Status
    sanitizeSheetTextPreview((linkedMatch?.matchedSkills ?? []).join(", "), 1000), // AI (34) Matched Skills
    sanitizeSheetTextPreview((linkedMatch?.missingSkills ?? []).join(", "), 1000), // AJ (35) Missing Skills
    linkedMatch && linkedMatch.overallScore !== null && linkedMatch.overallScore !== undefined
      ? String(linkedMatch.overallScore)
      : "Unknown", // AK (36) Job Matching Score
    linkedMatch
      ? linkedMatch.eligibilityConcerns.length > 0
        ? sanitizeSheetTextPreview(linkedMatch.eligibilityConcerns.join("; "), 1000)
        : "None"
      : "", // AL (37) Eligibility Concerns
    sanitizeSheetCell(job.priority), // AM (38)
    sanitizeSheetCell(job.applicationStatus), // AN (39)
    formatDateYmd(linkedApplication?.appliedAt ?? null), // AO Application Date
    sanitizeSheetCell(
      linkedApplication?.resumeVersionLabel ?? linkedMatch?.resumeVersionLabel ?? "",
    ), // AP Resume Version
    sanitizeSheetCell(linkedEmailDraft?.draftStatus ?? "Not Created"), // AQ Email Status
    sanitizeSheetCell(
      linkedWhatsappDraft
        ? linkedWhatsappDraft.sentStatus === "User Marked Sent"
          ? "User Marked Sent"
          : linkedWhatsappDraft.draftStatus
        : "Not Created",
    ), // AR WhatsApp Status
    sanitizeSheetCell(linkedFollowUp?.nextFollowUpDate ?? ""), // AS Follow-up Date
    sanitizeSheetCell(linkedInterview?.interviewStatus ?? "Not Scheduled"), // AT Interview Status
    sanitizeSheetCell(job.jobAvailability), // AU (46)
    formatDateTimeYmdHm(job.lastVerifiedAt), // AV (47)
    formatDateTimeYmdHm(job.updatedAt), // AW (48)
    sanitizeSheetCell(job.notes ?? ""), // AX (49)
  ];

  const hyperlinkCells: Array<{ col: string; value: string }> = [
    { col: "D", value: buildSafeHyperlinkFormula(companyWebsite, "Website") },
    { col: "E", value: buildSafeHyperlinkFormula(companyCareers, "Careers") },
    { col: "F", value: buildSafeHyperlinkFormula(companyLinkedin, "LinkedIn") },
    { col: "Z", value: buildSafeHyperlinkFormula(job.originalJobUrl, "Job Posting") },
    { col: "AA", value: buildSafeHyperlinkFormula(job.directApplicationUrl, "Apply") },
    { col: "AF", value: buildSafeHyperlinkFormula(linkedContact?.recruiterProfileUrl, "Profile") },
    { col: "AG", value: buildSafeHyperlinkFormula(linkedContact?.contactSourceUrl, "Source") },
  ];

  const numericScore =
    linkedMatch && linkedMatch.overallScore !== null && linkedMatch.overallScore !== undefined
      ? linkedMatch.overallScore
      : null;
  const hash = crypto.createHash("sha256").update(JSON.stringify(rawRow)).digest("hex");
  return { rawRow, hyperlinkCells, numericScore, hash };
}

export async function createTrackerSpreadsheet(userId: Types.ObjectId) {
  const adapter = await adapterFactory(userId);
  const created = await adapter.createSpreadsheet(buildCreateSpreadsheetRequestBody());

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetUrl =
    created.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  if (!spreadsheetId) {
    throw new AppError(
      502,
      "SHEETS_CREATE_FAILED",
      "Google Sheets did not return a spreadsheetId.",
    );
  }

  const sheetIdByTitle: Record<string, number> = {};
  for (const sheet of created.sheets ?? []) {
    if (sheet.properties?.title && typeof sheet.properties.sheetId === "number") {
      sheetIdByTitle[sheet.properties.title] = sheet.properties.sheetId;
    }
  }

  await adapter.batchUpdateValues(
    spreadsheetId,
    "USER_ENTERED",
    buildHeaderAndAnalyticsValuesData(),
  );

  const formatRequests = buildFormatSpreadsheetRequests(sheetIdByTitle);
  if (formatRequests.length > 0) {
    await adapter.batchUpdateSpreadsheet(spreadsheetId, formatRequests);
  }

  const connectedAt = new Date();
  await IntegrationModel.findOneAndUpdate(
    { userId, provider: "google" },
    {
      $set: {
        spreadsheetConfig: {
          spreadsheetId,
          spreadsheetUrl,
          spreadsheetTitle: TRACKER_SPREADSHEET_TITLE,
          connectedAt,
        },
      },
    },
    { new: true },
  );

  await recordAuditLog({
    actor: "User",
    action: "GOOGLE_SHEETS_CREATED",
    resourceType: "spreadsheet",
    resourceId: spreadsheetId,
    outcome: "Success",
    metadata: { title: TRACKER_SPREADSHEET_TITLE, tabs: WORKSHEET_SPECS.length },
  });

  return {
    spreadsheetId,
    spreadsheetUrl,
    spreadsheetTitle: TRACKER_SPREADSHEET_TITLE,
    connectedAt: connectedAt.toISOString(),
  };
}

export async function connectExistingSpreadsheet(userId: Types.ObjectId, spreadsheetId: string) {
  const adapter = await adapterFactory(userId);
  const spreadsheet = await adapter.getSpreadsheet(spreadsheetId);
  const existingTitles = new Set(
    (spreadsheet.sheets ?? [])
      .map((s) => s.properties?.title)
      .filter((t): t is string => typeof t === "string"),
  );

  const missingSpecs = WORKSHEET_SPECS.filter((spec) => !existingTitles.has(spec.title));
  if (missingSpecs.length > 0) {
    await adapter.batchUpdateSpreadsheet(
      spreadsheetId,
      missingSpecs.map((spec) => ({
        addSheet: {
          properties: {
            title: spec.title,
            gridProperties: {
              rowCount: 1000,
              columnCount: Math.max(spec.headers.length, 3),
              frozenRowCount: 1,
            },
          },
        },
      })),
    );
    await adapter.batchUpdateValues(
      spreadsheetId,
      "USER_ENTERED",
      buildHeaderAndAnalyticsValuesData(),
    );
  }

  const connectedAt = new Date();
  const spreadsheetTitle = spreadsheet.properties?.title ?? TRACKER_SPREADSHEET_TITLE;
  const spreadsheetUrl =
    spreadsheet.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

  await IntegrationModel.findOneAndUpdate(
    { userId, provider: "google" },
    {
      $set: {
        spreadsheetConfig: {
          spreadsheetId,
          spreadsheetUrl,
          spreadsheetTitle,
          connectedAt,
        },
      },
    },
    { new: true },
  );

  await recordAuditLog({
    actor: "User",
    action: "GOOGLE_SHEETS_CONNECTED",
    resourceType: "spreadsheet",
    resourceId: spreadsheetId,
    outcome: "Success",
    metadata: { title: spreadsheetTitle, initializedTabs: missingSpecs.length },
  });

  return {
    spreadsheetId,
    spreadsheetUrl,
    spreadsheetTitle,
    connectedAt: connectedAt.toISOString(),
  };
}

function parseAppendedStartRow(updatedRange: string | null | undefined): number | null {
  if (!updatedRange) return null;
  const match = updatedRange.match(/![A-Z]+(\d+):/);
  return match?.[1] ? Number(match[1]) : null;
}

export async function enqueueSyncJob(
  userId: Types.ObjectId,
  spreadsheetId: string,
  jobType:
    "PushEntities" | "PullEditableFields" | "FormatSheet" | "RebuildAnalytics" = "PushEntities",
  payload: Record<string, unknown> = {},
) {
  return SynchronizationJobModel.create({
    userId,
    spreadsheetId,
    jobType,
    payload,
    status: "Pending",
    attemptCount: 0,
    maxAttempts: 5,
    nextRetryAt: new Date(),
  });
}

export async function synchronizeJobsWithSheets(
  userId: Types.ObjectId,
): Promise<SheetsSyncResultDto> {
  const integration = await IntegrationModel.findOne({ userId, provider: "google" });
  if (!integration?.spreadsheetConfig?.spreadsheetId) {
    throw new AppError(
      400,
      "SPREADSHEET_NOT_CONNECTED",
      "Create or connect a CareerPilot AI Google Spreadsheet first.",
    );
  }

  const { spreadsheetId, spreadsheetUrl } = integration.spreadsheetConfig;
  const syncJob = await enqueueSyncJob(userId, spreadsheetId, "PushEntities");
  syncJob.status = "Processing";
  syncJob.attemptCount += 1;
  await syncJob.save();

  try {
    const adapter = await adapterFactory(userId);
    const valueRanges = await adapter.batchGetValues(spreadsheetId, [
      "'All Jobs'!A2:A",
      "'All Jobs'!AM2:AN",
      "'All Jobs'!AX2:AX",
    ]);

    const colA = valueRanges[0]?.values ?? [];
    const colAmAn = valueRanges[1]?.values ?? [];
    const colAx = valueRanges[2]?.values ?? [];

    const sheetRowsById = new Map<
      string,
      { rowNumber: number; priority: string; applicationStatus: string; notes: string }
    >();

    for (let i = 0; i < colA.length; i++) {
      const id = String(colA[i]?.[0] ?? "").trim();
      if (!id) continue;
      sheetRowsById.set(id, {
        rowNumber: i + 2,
        priority: String(colAmAn[i]?.[0] ?? "").trim(),
        applicationStatus: String(colAmAn[i]?.[1] ?? "").trim(),
        notes: String(colAx[i]?.[0] ?? "").trim(),
      });
    }

    const [
      jobs,
      companies,
      contacts,
      activeResume,
      jobMatches,
      applications,
      emailDrafts,
      whatsappDrafts,
      interviews,
      followUps,
      agentRuns,
      existingSyncRecords,
    ] = await Promise.all([
      JobModel.find({ userId }).sort({ dateDiscovered: 1, createdAt: 1 }),
      CompanyModel.find({ userId }).sort({ createdAt: 1 }),
      RecruiterContactModel.find({ userId }).sort({ createdAt: 1 }),
      ResumeModel.findOne({ userId, isActiveApproved: true, verificationStatus: "Approved" })
        .select("_id")
        .lean(),
      JobMatchModel.find({ userId }).sort({ evaluatedAt: -1 }),
      ApplicationModel.find({ userId }).sort({ createdAt: 1 }),
      CommunicationDraftModel.find({ userId, channel: "gmail" }).sort({ createdAt: 1 }),
      CommunicationDraftModel.find({ userId, channel: "whatsapp" }).sort({ createdAt: 1 }),
      InterviewModel.find({ userId }).sort({ createdAt: 1 }),
      FollowUpModel.find({ userId }).sort({ createdAt: 1 }),
      AgentRunModel.find({ userId }).sort({ startTime: 1 }).limit(100),
      SpreadsheetSyncRecordModel.find({
        userId,
        spreadsheetId,
        worksheetName: "All Jobs",
        entityType: "job",
      }),
    ]);

    const jobById = new Map(jobs.map((j) => [String(j._id), j]));
    const companyById = new Map(companies.map((c) => [String(c._id), c]));
    const contactById = new Map(contacts.map((c) => [String(c._id), c]));
    const contactByJobId = new Map<string, RecruiterContactDocument>();
    for (const c of contacts) {
      for (const jid of c.associatedJobIds ?? []) {
        if (!contactByJobId.has(jid)) contactByJobId.set(jid, c);
      }
    }

    const matchByJobId = new Map<string, JobMatchDocument>();
    for (const m of jobMatches) {
      const key = String(m.jobId);
      if (activeResume && String(m.resumeId) === String(activeResume._id)) {
        matchByJobId.set(key, m);
      } else if (!matchByJobId.has(key)) {
        matchByJobId.set(key, m);
      }
    }

    const appByJobId = new Map<string, ApplicationDocument>();
    for (const app of applications) {
      const key = String(app.jobId);
      if (app.applicationStatus !== "Withdrawn" || !appByJobId.has(key)) {
        appByJobId.set(key, app);
      }
    }

    const emailDraftByJobId = new Map<string, CommunicationDraftDocument>();
    for (const draft of emailDrafts) {
      emailDraftByJobId.set(String(draft.jobId), draft);
    }
    const whatsappDraftByJobId = new Map<string, CommunicationDraftDocument>();
    for (const draft of whatsappDrafts) {
      whatsappDraftByJobId.set(String(draft.jobId), draft);
    }
    const interviewByJobId = new Map<string, InterviewDocument>();
    const interviewByAppId = new Map<string, InterviewDocument>();
    for (const iv of interviews) {
      interviewByJobId.set(String(iv.jobId), iv);
      interviewByAppId.set(String(iv.applicationId), iv);
    }
    const followUpByJobId = new Map<string, FollowUpDocument>();
    const followUpByAppId = new Map<string, FollowUpDocument>();
    for (const fu of followUps) {
      followUpByJobId.set(String(fu.jobId), fu);
      followUpByAppId.set(String(fu.applicationId), fu);
    }

    const recordByInternalId = new Map(
      existingSyncRecords.map((rec) => [rec.entityInternalId, rec]),
    );

    let pulledUpdates = 0;
    let conflictsDetected = 0;
    let pushedCreated = 0;
    let pushedUpdated = 0;

    const rawUpdates: sheets_v4.Schema$ValueRange[] = [];
    const hyperlinkUpdates: sheets_v4.Schema$ValueRange[] = [];
    const newJobsToAppend: Array<{
      job: JobDocument;
      rawRow: string[];
      hyperlinkCells: Array<{ col: string; value: string }>;
      numericScore: number | null;
      hash: string;
    }> = [];

    for (const job of jobs) {
      const sheetEntry = sheetRowsById.get(job.internalJobId);
      const syncRecord = recordByInternalId.get(job.internalJobId);
      const linkedCompany = job.companyId ? (companyById.get(String(job.companyId)) ?? null) : null;
      const linkedContact =
        (job.recruiterContactId ? contactById.get(String(job.recruiterContactId)) : null) ??
        contactByJobId.get(job.internalJobId) ??
        contactByJobId.get(String(job._id)) ??
        null;
      const linkedMatch = matchByJobId.get(String(job._id)) ?? null;
      const linkedApplication = appByJobId.get(String(job._id)) ?? null;
      const linkedEmailDraft = emailDraftByJobId.get(String(job._id)) ?? null;
      const linkedWhatsappDraft = whatsappDraftByJobId.get(String(job._id)) ?? null;
      const linkedFollowUp = followUpByJobId.get(String(job._id)) ?? null;
      const linkedInterview = interviewByJobId.get(String(job._id)) ?? null;

      // Step 1: Controlled 2-way pull / conflict detection for existing rows
      if (sheetEntry && syncRecord) {
        const lastPulled = syncRecord.lastPulledEditableValues ?? {};
        const mongoEditable = {
          priority: job.priority,
          applicationStatus: job.applicationStatus,
          notes: job.notes ?? "",
        };
        const sheetEditable = {
          priority: sheetEntry.priority || job.priority,
          applicationStatus: sheetEntry.applicationStatus || job.applicationStatus,
          notes: sheetEntry.notes,
        };

        const sheetChanged =
          sheetEditable.priority !== (lastPulled.priority ?? mongoEditable.priority) ||
          sheetEditable.applicationStatus !==
            (lastPulled.applicationStatus ?? mongoEditable.applicationStatus) ||
          sheetEditable.notes !== (lastPulled.notes ?? mongoEditable.notes);

        const mappedNow = mapJobToAllJobsCells(
          job,
          linkedCompany,
          linkedContact,
          linkedMatch,
          linkedApplication,
          linkedEmailDraft,
          linkedWhatsappDraft,
          linkedFollowUp,
          linkedInterview,
        );
        const mongoChanged = mappedNow.hash !== syncRecord.lastPushedHash;

        if (sheetChanged && mongoChanged) {
          syncRecord.syncStatus = "Conflict";
          syncRecord.pendingConflictValues = sheetEditable;
          syncRecord.lastKnownRowNumber = sheetEntry.rowNumber;
          await syncRecord.save();
          conflictsDetected += 1;
          continue;
        }

        if (sheetChanged && !mongoChanged) {
          const validPriority = jobPrioritySchema.safeParse(sheetEditable.priority);
          const validStatus = jobApplicationStatusSchema.safeParse(sheetEditable.applicationStatus);
          if (validPriority.success) job.priority = validPriority.data;
          if (validStatus.success) job.applicationStatus = validStatus.data;
          job.notes = sheetEditable.notes;
          await job.save();
          if (job.applicationStatus === "Rejected" || job.applicationStatus === "Withdrawn") {
            await enforceAutoStopForTerminalApplications(userId);
          }
          pulledUpdates += 1;

          await recordAuditLog({
            actor: "User",
            action: "SHEETS_TWO_WAY_PULL",
            resourceType: "job",
            resourceId: job.internalJobId,
            outcome: "Allowed",
            metadata: { sheetEditable },
          });
        }
      }

      if (syncRecord?.syncStatus === "Conflict") {
        continue;
      }

      // Step 2: Push MongoDB state to Google Sheets
      const { rawRow, hyperlinkCells, numericScore, hash } = mapJobToAllJobsCells(
        job,
        linkedCompany,
        linkedContact,
        linkedMatch,
        linkedApplication,
        linkedEmailDraft,
        linkedWhatsappDraft,
        linkedFollowUp,
        linkedInterview,
      );

      if (!sheetEntry) {
        newJobsToAppend.push({ job, rawRow, hyperlinkCells, numericScore, hash });
      } else if (!syncRecord || syncRecord.lastPushedHash !== hash) {
        const rowNum = sheetEntry.rowNumber;
        rawUpdates.push({
          range: `'All Jobs'!A${rowNum}:AX${rowNum}`,
          values: [rawRow],
        });
        for (const h of hyperlinkCells) {
          if (h.value.startsWith("=HYPERLINK")) {
            hyperlinkUpdates.push({
              range: `'All Jobs'!${h.col}${rowNum}`,
              values: [[h.value]],
            });
          }
        }
        if (numericScore !== null) {
          hyperlinkUpdates.push({
            range: `'All Jobs'!AK${rowNum}`,
            values: [[numericScore]],
          });
        }
        pushedUpdated += 1;

        await SpreadsheetSyncRecordModel.findOneAndUpdate(
          { spreadsheetId, worksheetName: "All Jobs", entityInternalId: job.internalJobId },
          {
            $set: {
              userId,
              entityType: "job",
              lastKnownRowNumber: rowNum,
              lastPushedHash: hash,
              lastPulledEditableValues: {
                priority: job.priority,
                applicationStatus: job.applicationStatus,
                notes: job.notes ?? "",
              },
              pendingConflictValues: null,
              syncStatus: "Synced",
              lastSyncedAt: new Date(),
              lastError: null,
            },
          },
          { upsert: true, new: true },
        );
      }
    }

    if (rawUpdates.length > 0) {
      await adapter.batchUpdateValues(spreadsheetId, "RAW", rawUpdates);
    }

    if (newJobsToAppend.length > 0) {
      const appendRes = await adapter.appendValues(
        spreadsheetId,
        "'All Jobs'!A1",
        "RAW",
        newJobsToAppend.map((item) => item.rawRow),
      );
      const startRow = parseAppendedStartRow(appendRes.updatedRange) ?? colA.length + 2;

      for (let i = 0; i < newJobsToAppend.length; i++) {
        const item = newJobsToAppend[i]!;
        const rowNum = startRow + i;
        pushedCreated += 1;

        for (const h of item.hyperlinkCells) {
          if (h.value.startsWith("=HYPERLINK")) {
            hyperlinkUpdates.push({
              range: `'All Jobs'!${h.col}${rowNum}`,
              values: [[h.value]],
            });
          }
        }
        if (item.numericScore !== null) {
          hyperlinkUpdates.push({
            range: `'All Jobs'!AK${rowNum}`,
            values: [[item.numericScore]],
          });
        }

        await SpreadsheetSyncRecordModel.findOneAndUpdate(
          { spreadsheetId, worksheetName: "All Jobs", entityInternalId: item.job.internalJobId },
          {
            $set: {
              userId,
              entityType: "job",
              lastKnownRowNumber: rowNum,
              lastPushedHash: item.hash,
              lastPulledEditableValues: {
                priority: item.job.priority,
                applicationStatus: item.job.applicationStatus,
                notes: item.job.notes ?? "",
              },
              pendingConflictValues: null,
              syncStatus: "Synced",
              lastSyncedAt: new Date(),
              lastError: null,
            },
          },
          { upsert: true, new: true },
        );
      }
    }

    if (hyperlinkUpdates.length > 0) {
      await adapter.batchUpdateValues(spreadsheetId, "USER_ENTERED", hyperlinkUpdates);
    }

    const entitySyncCounts = await syncCompaniesAndContactsTabs({
      adapter,
      userId,
      spreadsheetId,
      companies,
      contacts,
      jobs,
      emailDrafts,
      whatsappDrafts,
    });
    pushedCreated += entitySyncCounts.created;
    pushedUpdated += entitySyncCounts.updated;

    const appliedSyncCounts = await syncAppliedJobsTab({
      adapter,
      userId,
      spreadsheetId,
      applications,
      jobById,
      matchByJobId,
      contactById,
      contactByJobId,
      followUpByAppId,
      interviewByAppId,
    });
    pushedCreated += appliedSyncCounts.created;
    pushedUpdated += appliedSyncCounts.updated;

    const emailDraftSyncCounts = await syncEmailDraftsTab({
      adapter,
      userId,
      spreadsheetId,
      emailDrafts,
    });
    pushedCreated += emailDraftSyncCounts.created;
    pushedUpdated += emailDraftSyncCounts.updated;

    const whatsappDraftSyncCounts = await syncWhatsappDraftsTab({
      adapter,
      userId,
      spreadsheetId,
      whatsappDrafts,
    });
    pushedCreated += whatsappDraftSyncCounts.created;
    pushedUpdated += whatsappDraftSyncCounts.updated;

    const agentLogsSyncCounts = await syncAgentActivityLogsTab({
      adapter,
      userId,
      spreadsheetId,
      agentRuns,
    });
    pushedCreated += agentLogsSyncCounts.created;
    pushedUpdated += agentLogsSyncCounts.updated;

    const interviewSyncCounts = await syncInterviewTrackerTab({
      adapter,
      userId,
      spreadsheetId,
      interviews,
    });
    pushedCreated += interviewSyncCounts.created;
    pushedUpdated += interviewSyncCounts.updated;
    pulledUpdates += interviewSyncCounts.pulled;
    conflictsDetected += interviewSyncCounts.conflicts;

    const followUpSyncCounts = await syncFollowUpTrackerTab({
      adapter,
      userId,
      spreadsheetId,
      followUps,
    });
    pushedCreated += followUpSyncCounts.created;
    pushedUpdated += followUpSyncCounts.updated;
    pulledUpdates += followUpSyncCounts.pulled;
    conflictsDetected += followUpSyncCounts.conflicts;

    const syncedAt = new Date();
    syncJob.status = "Completed";
    syncJob.completedAt = syncedAt;
    syncJob.lastError = null;
    await syncJob.save();

    return {
      spreadsheetId,
      spreadsheetUrl,
      pushedCreated,
      pushedUpdated,
      pulledUpdates,
      conflictsDetected,
      syncedAt: syncedAt.toISOString(),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Google Sheets sync failed.";
    if (isRetryableSheetsError(err) && syncJob.attemptCount < syncJob.maxAttempts) {
      syncJob.status = "Failed";
      syncJob.nextRetryAt = new Date(Date.now() + computeBackoffDelayMs(syncJob.attemptCount));
    } else if (isRetryableSheetsError(err)) {
      syncJob.status = "DeadLetter";
      syncJob.nextRetryAt = null;
    } else {
      syncJob.status = "DeadLetter";
      syncJob.nextRetryAt = null;
    }
    syncJob.lastError = message;
    await syncJob.save();
    if (err instanceof AppError) throw err;
    if (isRetryableSheetsError(err)) {
      const status =
        typeof err === "object" &&
        err !== null &&
        "status" in err &&
        (err as { status?: unknown }).status === 429
          ? 429
          : 502;
      throw new AppError(
        status,
        "SHEETS_SYNC_RETRY_SCHEDULED",
        `Google Sheets sync encountered a transient error and has been queued for retry (${syncJob.attemptCount}/${syncJob.maxAttempts}).`,
      );
    }
    throw err;
  }
}

export async function getSheetsSyncStatus(userId: Types.ObjectId): Promise<SheetsStatusDto> {
  const integration = await IntegrationModel.findOne({ userId, provider: "google" }).lean();
  const spreadsheetId = integration?.spreadsheetConfig?.spreadsheetId;

  const [pendingCount, failedCount, conflictCount, syncedRecordsCount, recentJobs, lastCompleted] =
    await Promise.all([
      SynchronizationJobModel.countDocuments({
        userId,
        status: { $in: ["Pending", "Processing"] },
      }),
      SynchronizationJobModel.countDocuments({
        userId,
        status: { $in: ["Failed", "DeadLetter"] },
      }),
      SpreadsheetSyncRecordModel.countDocuments({
        userId,
        syncStatus: "Conflict",
        ...(spreadsheetId ? { spreadsheetId } : {}),
      }),
      SpreadsheetSyncRecordModel.countDocuments({
        userId,
        syncStatus: "Synced",
        ...(spreadsheetId ? { spreadsheetId } : {}),
      }),
      SynchronizationJobModel.find({ userId }).sort({ createdAt: -1 }).limit(10).lean(),
      SynchronizationJobModel.findOne({ userId, status: "Completed" })
        .sort({ completedAt: -1 })
        .lean(),
    ]);

  return {
    oauthConfigured: isGoogleOAuthConfigured(),
    integrationStatus: integration?.status ?? "Disconnected",
    scopes: integration?.scopes ?? [],
    spreadsheet: integration?.spreadsheetConfig
      ? {
          spreadsheetId: integration.spreadsheetConfig.spreadsheetId,
          spreadsheetUrl: integration.spreadsheetConfig.spreadsheetUrl,
          spreadsheetTitle: integration.spreadsheetConfig.spreadsheetTitle,
          connectedAt: integration.spreadsheetConfig.connectedAt.toISOString(),
        }
      : null,
    lastSyncedAt: lastCompleted?.completedAt ? lastCompleted.completedAt.toISOString() : null,
    pendingCount,
    failedCount,
    conflictCount,
    syncedRecordsCount,
    recentJobs: recentJobs.map((j) => ({
      _id: String(j._id),
      jobType: j.jobType,
      status: j.status,
      attemptCount: j.attemptCount,
      maxAttempts: j.maxAttempts,
      nextRetryAt: j.nextRetryAt ? j.nextRetryAt.toISOString() : null,
      lastError: j.lastError ?? null,
      createdAt: j.createdAt.toISOString(),
      completedAt: j.completedAt ? j.completedAt.toISOString() : null,
    })),
  };
}

export async function listSheetsConflicts(userId: Types.ObjectId): Promise<SheetSyncConflictDto[]> {
  const conflicts = await SpreadsheetSyncRecordModel.find({
    userId,
    syncStatus: "Conflict",
  }).sort({ updatedAt: -1 });

  const results: SheetSyncConflictDto[] = [];
  for (const rec of conflicts) {
    let mongoValues: Record<string, string> = {};
    if (rec.entityType === "interview") {
      const iv = await InterviewModel.findOne({
        userId,
        internalInterviewId: rec.entityInternalId,
      }).lean();
      mongoValues = {
        interviewDate: iv?.interviewDate ?? "",
        interviewTime: iv?.interviewTime ?? "",
        feedback: iv?.feedback ?? "",
        nextRound: iv?.nextRound ?? "",
        finalResult: iv?.finalResult ?? "",
        notes: iv?.notes ?? "",
      };
    } else if (rec.entityType === "followUp") {
      const fu = await FollowUpModel.findOne({
        userId,
        internalFollowUpId: rec.entityInternalId,
      }).lean();
      mongoValues = {
        nextFollowUpDate: fu?.nextFollowUpDate ?? "",
        recruiterResponse: fu?.recruiterResponse ?? "",
        notes: fu?.notes ?? "",
      };
    } else {
      const job = await JobModel.findOne({ userId, internalJobId: rec.entityInternalId }).lean();
      mongoValues = {
        priority: job?.priority ?? "",
        applicationStatus: job?.applicationStatus ?? "",
        notes: job?.notes ?? "",
      };
    }

    results.push({
      _id: String(rec._id),
      spreadsheetId: rec.spreadsheetId,
      worksheetName: rec.worksheetName,
      entityType: rec.entityType,
      entityInternalId: rec.entityInternalId,
      mongoValues,
      sheetValues: rec.pendingConflictValues ?? {},
      detectedAt: rec.updatedAt.toISOString(),
    });
  }
  return results;
}

export async function resolveSheetsConflict(
  userId: Types.ObjectId,
  conflictId: string,
  resolution: "keep_mongo" | "accept_sheet",
) {
  const record = await SpreadsheetSyncRecordModel.findOne({
    _id: conflictId,
    userId,
    syncStatus: "Conflict",
  });
  if (!record) {
    throw new AppError(404, "SYNC_CONFLICT_NOT_FOUND", "Sync conflict record not found.");
  }

  if (record.entityType === "interview") {
    const iv = await InterviewModel.findOne({
      userId,
      internalInterviewId: record.entityInternalId,
    });
    if (!iv) throw new AppError(404, "INTERVIEW_NOT_FOUND", "Associated interview not found.");
    if (resolution === "accept_sheet" && record.pendingConflictValues) {
      const sv = record.pendingConflictValues;
      if (typeof sv.interviewDate === "string" && sv.interviewDate)
        iv.interviewDate = sv.interviewDate;
      if (typeof sv.interviewTime === "string") iv.interviewTime = sv.interviewTime;
      if (typeof sv.feedback === "string") iv.feedback = sv.feedback;
      if (typeof sv.nextRound === "string") iv.nextRound = sv.nextRound;
      if (typeof sv.finalResult === "string") iv.finalResult = sv.finalResult;
      if (typeof sv.notes === "string") iv.notes = sv.notes;
      await iv.save();
    }
    record.lastPulledEditableValues = {
      interviewDate: iv.interviewDate,
      interviewTime: iv.interviewTime ?? "",
      feedback: iv.feedback ?? "",
      nextRound: iv.nextRound ?? "",
      finalResult: iv.finalResult ?? "",
      notes: iv.notes ?? "",
    };
  } else if (record.entityType === "followUp") {
    const fu = await FollowUpModel.findOne({
      userId,
      internalFollowUpId: record.entityInternalId,
    });
    if (!fu) throw new AppError(404, "FOLLOWUP_NOT_FOUND", "Associated follow-up not found.");
    if (resolution === "accept_sheet" && record.pendingConflictValues) {
      const sv = record.pendingConflictValues;
      if (typeof sv.nextFollowUpDate === "string" && sv.nextFollowUpDate)
        fu.nextFollowUpDate = sv.nextFollowUpDate;
      if (typeof sv.recruiterResponse === "string") fu.recruiterResponse = sv.recruiterResponse;
      if (typeof sv.notes === "string") fu.notes = sv.notes;
      await fu.save();
    }
    record.lastPulledEditableValues = {
      nextFollowUpDate: fu.nextFollowUpDate,
      recruiterResponse: fu.recruiterResponse || "No Response",
      notes: fu.notes ?? "",
    };
  } else {
    const job = await JobModel.findOne({ userId, internalJobId: record.entityInternalId });
    if (!job) {
      throw new AppError(404, "JOB_NOT_FOUND", "Associated job record not found.");
    }

    if (resolution === "accept_sheet" && record.pendingConflictValues) {
      const sheetVals = record.pendingConflictValues;
      const validPriority = jobPrioritySchema.safeParse(sheetVals.priority);
      const validStatus = jobApplicationStatusSchema.safeParse(sheetVals.applicationStatus);
      if (validPriority.success) job.priority = validPriority.data;
      if (validStatus.success) job.applicationStatus = validStatus.data;
      if (typeof sheetVals.notes === "string") job.notes = sheetVals.notes;
      await job.save();
      if (job.applicationStatus === "Rejected" || job.applicationStatus === "Withdrawn") {
        await enforceAutoStopForTerminalApplications(userId);
      }
    }

    record.lastPulledEditableValues = {
      priority: job.priority,
      applicationStatus: job.applicationStatus,
      notes: job.notes ?? "",
    };
  }

  record.syncStatus = "Pending";
  record.pendingConflictValues = null;
  record.lastPushedHash = "";
  await record.save();

  await recordAuditLog({
    actor: "User",
    action: "SHEETS_CONFLICT_RESOLVED",
    resourceType: "spreadsheetSyncRecord",
    resourceId: String(record._id),
    outcome: "Success",
    metadata: { resolution, entityInternalId: record.entityInternalId },
  });

  return { resolvedId: String(record._id), resolution };
}
