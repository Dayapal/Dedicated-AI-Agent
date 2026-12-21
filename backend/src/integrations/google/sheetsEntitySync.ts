import crypto from "node:crypto";
import type { sheets_v4 } from "googleapis";
import type { Types } from "mongoose";
import type { ApplicationDocument } from "../../models/Application.js";
import type { AgentRunDocument } from "../../models/AgentRun.js";
import type { CommunicationDraftDocument } from "../../models/CommunicationDraft.js";
import type { CompanyDocument } from "../../models/Company.js";
import type { JobDocument } from "../../models/Job.js";
import type { JobMatchDocument } from "../../models/JobMatch.js";
import type { RecruiterContactDocument } from "../../models/RecruiterContact.js";
import { SpreadsheetSyncRecordModel } from "../../models/SpreadsheetSyncRecord.js";
import {
  buildSafeHyperlinkFormula,
  sanitizeSheetCell,
  sanitizeSheetTextPreview,
} from "../../utils/sheetSanitizer.js";
import type { SheetsClientAdapter } from "./sheetsSyncService.js";

function formatDateYmd(date: Date | null | undefined): string {
  if (!date) return "";
  return date.toISOString().slice(0, 10);
}

function formatDateTimeYmdHm(date: Date | null | undefined): string {
  if (!date) return "";
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)}`;
}

function parseAppendedStartRow(updatedRange: string | null | undefined): number | null {
  if (!updatedRange) return null;
  const match = updatedRange.match(/![A-Z]+(\d+):/);
  return match?.[1] ? Number(match[1]) : null;
}

export function mapCompanyToResearchCells(company: CompanyDocument): {
  rawRow: string[];
  hyperlinkCells: Array<{ col: string; value: string }>;
  hash: string;
} {
  const rawRow: string[] = [
    sanitizeSheetCell(company.internalCompanyId), // A (0)
    sanitizeSheetCell(company.companyName), // B (1)
    sanitizeSheetCell(company.officialWebsite ?? "Not Available"), // C (2)
    sanitizeSheetCell(company.careersPage ?? "Not Available"), // D (3)
    sanitizeSheetCell(company.linkedinPage ?? "Not Available"), // E (4)
    sanitizeSheetCell(company.industry || "Not Disclosed"), // F (5)
    sanitizeSheetCell(company.companySize || "Not Disclosed"), // G (6)
    sanitizeSheetTextPreview(company.briefDescription, 2000), // H (7)
    sanitizeSheetCell(company.officeLocation || "Not Disclosed"), // I (8)
    sanitizeSheetCell(company.publicOfficeAddress ?? "Not Available"), // J (9)
    String(company.relevantOpeningsCount ?? 0), // K (10)
    sanitizeSheetCell(company.researchSourceUrl ?? "Not Available"), // L (11)
    sanitizeSheetCell(company.verificationStatus), // M (12)
    formatDateTimeYmdHm(company.lastVerifiedAt), // N (13)
    sanitizeSheetCell(company.notes ?? ""), // O (14)
  ];

  const hyperlinkCells: Array<{ col: string; value: string }> = [
    { col: "C", value: buildSafeHyperlinkFormula(company.officialWebsite, "Website") },
    { col: "D", value: buildSafeHyperlinkFormula(company.careersPage, "Careers") },
    { col: "E", value: buildSafeHyperlinkFormula(company.linkedinPage, "LinkedIn") },
    { col: "L", value: buildSafeHyperlinkFormula(company.researchSourceUrl, "Source") },
  ];

  const hash = crypto.createHash("sha256").update(JSON.stringify(rawRow)).digest("hex");
  return { rawRow, hyperlinkCells, hash };
}

export function mapContactToSheetsCells(
  contact: RecruiterContactDocument,
  jobTitleLookup: Map<string, string>,
  emailDraftStatus = "Not Created",
  whatsappDraftStatus = "Not Created",
): {
  rawRow: string[];
  hyperlinkCells: Array<{ col: string; value: string }>;
  hash: string;
} {
  const associatedJobIds = contact.associatedJobIds ?? [];
  const associatedTitles = associatedJobIds
    .map((id) => jobTitleLookup.get(id))
    .filter((t): t is string => Boolean(t));

  const rawRow: string[] = [
    sanitizeSheetCell(contact.internalContactId), // A (0)
    sanitizeSheetCell(contact.companyName), // B (1)
    sanitizeSheetCell(contact.recruiterName || "Needs Verification"), // C (2)
    sanitizeSheetCell(contact.designation || "Not Disclosed"), // D (3)
    sanitizeSheetCell(contact.officialRecruitmentEmail ?? "Not Available"), // E (4)
    sanitizeSheetCell(contact.publicRecruitmentPhone ?? ""), // F (5) - blank if unverified
    sanitizeSheetCell(contact.recruiterProfileUrl ?? "Not Available"), // G (6)
    sanitizeSheetCell(associatedJobIds.join(", ")), // H (7)
    sanitizeSheetCell(associatedTitles.join(", ")), // I (8)
    sanitizeSheetCell(contact.contactSourceUrl ?? "Not Available"), // J (9)
    sanitizeSheetCell(contact.verificationStatus), // K (10)
    formatDateTimeYmdHm(contact.lastVerifiedAt), // L (11)
    sanitizeSheetCell(emailDraftStatus), // M (12) Email Draft Status
    sanitizeSheetCell(whatsappDraftStatus), // N (13) WhatsApp Draft Status
    formatDateTimeYmdHm(contact.lastContactedAt), // O (14)
    sanitizeSheetCell(contact.responseStatus || "Not Contacted"), // P (15)
    formatDateTimeYmdHm(contact.nextFollowUpDate), // Q (16)
    sanitizeSheetCell(contact.notes ?? ""), // R (17)
  ];

  const hyperlinkCells: Array<{ col: string; value: string }> = [
    { col: "G", value: buildSafeHyperlinkFormula(contact.recruiterProfileUrl, "Profile") },
    { col: "J", value: buildSafeHyperlinkFormula(contact.contactSourceUrl, "Source") },
  ];

  const hash = crypto.createHash("sha256").update(JSON.stringify(rawRow)).digest("hex");
  return { rawRow, hyperlinkCells, hash };
}

export function mapApplicationToAppliedJobsCells(
  app: ApplicationDocument,
  linkedJob?: JobDocument | null,
  linkedMatch?: JobMatchDocument | null,
  linkedContact?: RecruiterContactDocument | null,
): {
  rawRow: string[];
  hyperlinkCells: Array<{ col: string; value: string }>;
  numericCells: Array<{ col: string; value: number }>;
  hash: string;
} {
  const applyUrl = linkedJob?.directApplicationUrl ?? linkedJob?.originalJobUrl ?? null;
  const matchScoreVal =
    linkedMatch && linkedMatch.overallScore !== null && linkedMatch.overallScore !== undefined
      ? linkedMatch.overallScore
      : null;

  const rawRow: string[] = [
    sanitizeSheetCell(app.internalApplicationId), // A (0) Application ID
    sanitizeSheetCell(app.internalJobId), // B (1) Internal Job ID
    sanitizeSheetCell(app.companyName), // C (2) Company Name
    sanitizeSheetCell(app.jobTitle), // D (3) Job Title
    formatDateYmd(app.appliedAt), // E (4) Application Date
    sanitizeSheetCell(linkedJob?.jobSource ?? app.submissionMode), // F (5) Application Source
    sanitizeSheetCell(applyUrl ?? "Not Available"), // G (6) Application URL
    sanitizeSheetCell(linkedJob?.salaryDisplay || "Not Disclosed"), // H (7) Salary Range
    sanitizeSheetCell(linkedJob?.jobLocation || "Not Disclosed"), // I (8) Location
    matchScoreVal !== null ? String(matchScoreVal) : "Unknown", // J (9) Match Score
    sanitizeSheetCell(app.resumeVersionLabel), // K (10) Resume Version
    sanitizeSheetCell(app.coverLetterStatus), // L (11) Cover Letter Status
    sanitizeSheetCell(app.applicationConfirmation), // M (12) Application Confirmation
    sanitizeSheetCell(app.applicationStatus), // N (13) Application Status
    sanitizeSheetCell(linkedContact?.officialRecruitmentEmail ?? "Not Available"), // O (14) Recruiter Email
    sanitizeSheetCell(linkedContact?.publicRecruitmentPhone ?? ""), // P (15) Recruiter Phone Number
    "", // Q (16) Follow-up Date (Phase 14)
    sanitizeSheetCell(app.recruiterResponse || "No Response"), // R (17) Recruiter Response
    "Not Scheduled", // S (18) Interview Status (Phase 14)
    sanitizeSheetCell(app.finalOutcome || "Pending"), // T (19) Final Outcome
    sanitizeSheetCell(app.notes ?? ""), // U (20) Notes
  ];

  const hyperlinkCells: Array<{ col: string; value: string }> = [
    { col: "G", value: buildSafeHyperlinkFormula(applyUrl, "Application Link") },
  ];
  const numericCells: Array<{ col: string; value: number }> =
    matchScoreVal !== null ? [{ col: "J", value: matchScoreVal }] : [];

  const hash = crypto.createHash("sha256").update(JSON.stringify(rawRow)).digest("hex");
  return { rawRow, hyperlinkCells, numericCells, hash };
}

export function mapDraftToEmailDraftsCells(draft: CommunicationDraftDocument): {
  rawRow: string[];
  hash: string;
} {
  const rawRow: string[] = [
    sanitizeSheetCell(draft.internalDraftId), // A (0) Draft Record ID
    sanitizeSheetCell(draft.internalJobId), // B (1) Internal Job ID
    sanitizeSheetCell(draft.companyName), // C (2) Company Name
    sanitizeSheetCell(draft.jobTitle), // D (3) Job Title
    sanitizeSheetCell(draft.recruiterName || "Hiring Team"), // E (4) Recruiter Name
    sanitizeSheetCell(draft.recipientAddressOrPhone), // F (5) Recipient Email
    sanitizeSheetTextPreview(draft.subject, 300), // G (6) Email Subject
    sanitizeSheetTextPreview(draft.bodyText, 2000), // H (7) Email Body
    sanitizeSheetCell(draft.resumeVersionLabel || "Not Attached"), // I (8) Resume Attachment Version
    sanitizeSheetCell(draft.gmailDraftId ?? "Not Pushed"), // J (9) Gmail Draft ID
    formatDateYmd(draft.createdAt), // K (10) Draft Creation Date
    sanitizeSheetCell(draft.draftStatus), // L (11) Draft Status
    sanitizeSheetCell(draft.sentStatus), // M (12) Sent Status
    formatDateYmd(draft.followUpDate), // N (13) Follow-up Date
    sanitizeSheetCell(draft.notes ?? ""), // O (14) Notes
  ];

  const hash = crypto.createHash("sha256").update(JSON.stringify(rawRow)).digest("hex");
  return { rawRow, hash };
}

export function mapDraftToWhatsappDraftsCells(draft: CommunicationDraftDocument): {
  rawRow: string[];
  hyperlinkCells: Array<{ col: string; value: string }>;
  hash: string;
} {
  const clickUrl = draft.whatsappClickToChatUrl ?? null;
  const messageStatus =
    draft.sentStatus === "User Marked Sent" ? "User Marked Sent" : draft.draftStatus;
  const rawRow: string[] = [
    sanitizeSheetCell(draft.internalDraftId), // A (0) Message ID
    sanitizeSheetCell(draft.internalJobId), // B (1) Internal Job ID
    sanitizeSheetCell(draft.companyName), // C (2) Company Name
    sanitizeSheetCell(draft.jobTitle), // D (3) Job Title
    sanitizeSheetCell(draft.recruiterName || "Hiring Team"), // E (4) Recruiter Name
    sanitizeSheetCell(draft.recipientAddressOrPhone), // F (5) Verified Recruitment Number
    sanitizeSheetTextPreview(draft.bodyText, 2000), // G (6) Generated Message
    sanitizeSheetCell(clickUrl ?? "Not Available"), // H (7) WhatsApp Click-to-Chat URL
    formatDateYmd(draft.createdAt), // I (8) Draft Creation Date
    sanitizeSheetCell(messageStatus), // J (9) Message Status
    formatDateYmd(draft.contactedAt), // K (10) Contacted Date
    sanitizeSheetCell(draft.responseStatus || "No Response"), // L (11) Response Status
    formatDateYmd(draft.followUpDate), // M (12) Follow-up Date
    sanitizeSheetCell(draft.notes ?? ""), // N (13) Notes
  ];

  const hyperlinkCells: Array<{ col: string; value: string }> = [
    { col: "H", value: buildSafeHyperlinkFormula(clickUrl, "Open WhatsApp") },
  ];

  const hash = crypto.createHash("sha256").update(JSON.stringify(rawRow)).digest("hex");
  return { rawRow, hyperlinkCells, hash };
}

export function mapAgentRunToActivityLogsCells(run: AgentRunDocument): {
  rawRow: string[];
  hash: string;
} {
  const rawRow: string[] = [
    sanitizeSheetCell(run.executionId), // A (0) Execution ID
    formatDateYmd(run.startTime), // B (1) Date
    formatDateTimeYmdHm(run.startTime), // C (2) Start Time
    formatDateTimeYmdHm(run.endTime), // D (3) End Time
    sanitizeSheetCell(run.agentName || "OrchestratorService"), // E (4) Agent Name
    sanitizeSheetCell(run.platform || "All Permitted"), // F (5) Platform
    sanitizeSheetCell(run.taskName || "Full Pipeline Run"), // G (6) Task Name
    String(run.metrics?.jobsDiscovered ?? 0), // H (7) Jobs Discovered
    String(run.metrics?.jobsAnalyzed ?? 0), // I (8) Jobs Analyzed
    String(run.metrics?.applicationsPrepared ?? 0), // J (9) Applications Prepared
    String(run.metrics?.applicationsConfirmed ?? 0), // K (10) Applications Confirmed
    String(run.metrics?.emailDraftsCreated ?? 0), // L (11) Email Drafts Created
    String(run.metrics?.whatsappDraftsCreated ?? 0), // M (12) WhatsApp Drafts Created
    sanitizeSheetCell(run.sheetsSyncStatus || "Pending"), // N (13) Google Sheets Sync Status
    sanitizeSheetCell(run.executionStatus), // O (14) Execution Status
    sanitizeSheetTextPreview(run.sanitizedErrorSummary || "", 400), // P (15) Sanitized Error Summary
    sanitizeSheetCell(run.notes ?? ""), // Q (16) Notes
  ];

  const hash = crypto.createHash("sha256").update(JSON.stringify(rawRow)).digest("hex");
  return { rawRow, hash };
}

async function syncMappedTabRows(options: {
  adapter: SheetsClientAdapter;
  userId: Types.ObjectId;
  spreadsheetId: string;
  worksheetName:
    | "Company Research"
    | "HR and Recruiter Contacts"
    | "Applied Jobs"
    | "Email Drafts"
    | "WhatsApp Drafts"
    | "Agent Activity Logs";
  entityType: "company" | "contact" | "application" | "emailDraft" | "whatsappDraft" | "agentRun";
  lastColLetter: string;
  items: Array<{
    internalId: string;
    rawRow: string[];
    hyperlinkCells: Array<{ col: string; value: string }>;
    numericCells?: Array<{ col: string; value: number }>;
    hash: string;
    notes: string;
  }>;
}): Promise<{ created: number; updated: number }> {
  if (options.items.length === 0) return { created: 0, updated: 0 };

  const ranges = await options.adapter.batchGetValues(options.spreadsheetId, [
    `'${options.worksheetName}'!A2:A`,
  ]);
  const colA = ranges[0]?.values ?? [];
  const rowById = new Map<string, number>();
  for (let i = 0; i < colA.length; i++) {
    const id = String(colA[i]?.[0] ?? "").trim();
    if (id) rowById.set(id, i + 2);
  }

  const existingRecords = await SpreadsheetSyncRecordModel.find({
    userId: options.userId,
    spreadsheetId: options.spreadsheetId,
    worksheetName: options.worksheetName,
    entityType: options.entityType,
  });
  const recordById = new Map(existingRecords.map((r) => [r.entityInternalId, r]));

  const rawUpdates: sheets_v4.Schema$ValueRange[] = [];
  const hyperlinkUpdates: sheets_v4.Schema$ValueRange[] = [];
  const toAppend: typeof options.items = [];
  let updated = 0;

  for (const item of options.items) {
    const existingRow = rowById.get(item.internalId);
    const rec = recordById.get(item.internalId);

    if (!existingRow) {
      toAppend.push(item);
    } else if (!rec || rec.lastPushedHash !== item.hash) {
      rawUpdates.push({
        range: `'${options.worksheetName}'!A${existingRow}:${options.lastColLetter}${existingRow}`,
        values: [item.rawRow],
      });
      for (const h of item.hyperlinkCells) {
        if (h.value.startsWith("=HYPERLINK")) {
          hyperlinkUpdates.push({
            range: `'${options.worksheetName}'!${h.col}${existingRow}`,
            values: [[h.value]],
          });
        }
      }
      for (const n of item.numericCells ?? []) {
        hyperlinkUpdates.push({
          range: `'${options.worksheetName}'!${n.col}${existingRow}`,
          values: [[n.value]],
        });
      }
      updated += 1;

      await SpreadsheetSyncRecordModel.findOneAndUpdate(
        {
          spreadsheetId: options.spreadsheetId,
          worksheetName: options.worksheetName,
          entityInternalId: item.internalId,
        },
        {
          $set: {
            userId: options.userId,
            entityType: options.entityType,
            lastKnownRowNumber: existingRow,
            lastPushedHash: item.hash,
            lastPulledEditableValues: { notes: item.notes },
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
    await options.adapter.batchUpdateValues(options.spreadsheetId, "RAW", rawUpdates);
  }

  let created = 0;
  if (toAppend.length > 0) {
    const appendRes = await options.adapter.appendValues(
      options.spreadsheetId,
      `'${options.worksheetName}'!A1`,
      "RAW",
      toAppend.map((i) => i.rawRow),
    );
    const startRow = parseAppendedStartRow(appendRes.updatedRange) ?? colA.length + 2;

    for (let i = 0; i < toAppend.length; i++) {
      const item = toAppend[i]!;
      const rowNum = startRow + i;
      created += 1;

      for (const h of item.hyperlinkCells) {
        if (h.value.startsWith("=HYPERLINK")) {
          hyperlinkUpdates.push({
            range: `'${options.worksheetName}'!${h.col}${rowNum}`,
            values: [[h.value]],
          });
        }
      }
      for (const n of item.numericCells ?? []) {
        hyperlinkUpdates.push({
          range: `'${options.worksheetName}'!${n.col}${rowNum}`,
          values: [[n.value]],
        });
      }

      await SpreadsheetSyncRecordModel.findOneAndUpdate(
        {
          spreadsheetId: options.spreadsheetId,
          worksheetName: options.worksheetName,
          entityInternalId: item.internalId,
        },
        {
          $set: {
            userId: options.userId,
            entityType: options.entityType,
            lastKnownRowNumber: rowNum,
            lastPushedHash: item.hash,
            lastPulledEditableValues: { notes: item.notes },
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
    await options.adapter.batchUpdateValues(
      options.spreadsheetId,
      "USER_ENTERED",
      hyperlinkUpdates,
    );
  }

  return { created, updated };
}

export async function syncCompaniesAndContactsTabs(options: {
  adapter: SheetsClientAdapter;
  userId: Types.ObjectId;
  spreadsheetId: string;
  companies: CompanyDocument[];
  contacts: RecruiterContactDocument[];
  jobs: JobDocument[];
  emailDrafts?: CommunicationDraftDocument[];
  whatsappDrafts?: CommunicationDraftDocument[];
}): Promise<{ created: number; updated: number }> {
  const jobTitleLookup = new Map<string, string>();
  for (const j of options.jobs) {
    jobTitleLookup.set(j.internalJobId, j.jobTitle);
    jobTitleLookup.set(String(j._id), j.jobTitle);
  }
  const emailStatusByContact = new Map<string, string>();
  for (const d of options.emailDrafts ?? []) {
    if (d.channel === "gmail" && d.recruiterContactId) {
      emailStatusByContact.set(String(d.recruiterContactId), d.draftStatus);
    }
  }
  const whatsappStatusByContact = new Map<string, string>();
  for (const d of options.whatsappDrafts ?? []) {
    if (d.channel === "whatsapp" && d.recruiterContactId) {
      const status = d.sentStatus === "User Marked Sent" ? "User Marked Sent" : d.draftStatus;
      whatsappStatusByContact.set(String(d.recruiterContactId), status);
    }
  }

  const companyRes = await syncMappedTabRows({
    adapter: options.adapter,
    userId: options.userId,
    spreadsheetId: options.spreadsheetId,
    worksheetName: "Company Research",
    entityType: "company",
    lastColLetter: "O",
    items: options.companies.map((c) => {
      const mapped = mapCompanyToResearchCells(c);
      return {
        internalId: c.internalCompanyId,
        rawRow: mapped.rawRow,
        hyperlinkCells: mapped.hyperlinkCells,
        hash: mapped.hash,
        notes: c.notes ?? "",
      };
    }),
  });

  const contactRes = await syncMappedTabRows({
    adapter: options.adapter,
    userId: options.userId,
    spreadsheetId: options.spreadsheetId,
    worksheetName: "HR and Recruiter Contacts",
    entityType: "contact",
    lastColLetter: "R",
    items: options.contacts.map((c) => {
      const mapped = mapContactToSheetsCells(
        c,
        jobTitleLookup,
        emailStatusByContact.get(String(c._id)) ?? "Not Created",
        whatsappStatusByContact.get(String(c._id)) ?? "Not Created",
      );
      return {
        internalId: c.internalContactId,
        rawRow: mapped.rawRow,
        hyperlinkCells: mapped.hyperlinkCells,
        hash: mapped.hash,
        notes: c.notes ?? "",
      };
    }),
  });

  return {
    created: companyRes.created + contactRes.created,
    updated: companyRes.updated + contactRes.updated,
  };
}

export async function syncAppliedJobsTab(options: {
  adapter: SheetsClientAdapter;
  userId: Types.ObjectId;
  spreadsheetId: string;
  applications: ApplicationDocument[];
  jobById: Map<string, JobDocument>;
  matchByJobId: Map<string, JobMatchDocument>;
  contactById: Map<string, RecruiterContactDocument>;
  contactByJobId: Map<string, RecruiterContactDocument>;
}): Promise<{ created: number; updated: number }> {
  const submittedApps = options.applications.filter(
    (app) =>
      app.appliedAt !== null ||
      app.applicationStatus === "Applied" ||
      app.applicationStatus === "Interview Scheduled" ||
      app.applicationStatus === "Rejected" ||
      app.applicationStatus === "Offer Received" ||
      app.applicationStatus === "Follow-up Pending" ||
      app.applicationStatus === "Withdrawn",
  );

  return syncMappedTabRows({
    adapter: options.adapter,
    userId: options.userId,
    spreadsheetId: options.spreadsheetId,
    worksheetName: "Applied Jobs",
    entityType: "application",
    lastColLetter: "U",
    items: submittedApps.map((app) => {
      const linkedJob = options.jobById.get(String(app.jobId)) ?? null;
      const linkedMatch = options.matchByJobId.get(String(app.jobId)) ?? null;
      const linkedContact =
        (linkedJob?.recruiterContactId
          ? options.contactById.get(String(linkedJob.recruiterContactId))
          : null) ??
        options.contactByJobId.get(app.internalJobId) ??
        options.contactByJobId.get(String(app.jobId)) ??
        null;
      const mapped = mapApplicationToAppliedJobsCells(app, linkedJob, linkedMatch, linkedContact);
      return {
        internalId: app.internalApplicationId,
        rawRow: mapped.rawRow,
        hyperlinkCells: mapped.hyperlinkCells,
        numericCells: mapped.numericCells,
        hash: mapped.hash,
        notes: app.notes ?? "",
      };
    }),
  });
}

export async function syncEmailDraftsTab(options: {
  adapter: SheetsClientAdapter;
  userId: Types.ObjectId;
  spreadsheetId: string;
  emailDrafts: CommunicationDraftDocument[];
}): Promise<{ created: number; updated: number }> {
  return syncMappedTabRows({
    adapter: options.adapter,
    userId: options.userId,
    spreadsheetId: options.spreadsheetId,
    worksheetName: "Email Drafts",
    entityType: "emailDraft",
    lastColLetter: "O",
    items: options.emailDrafts.map((d) => {
      const mapped = mapDraftToEmailDraftsCells(d);
      return {
        internalId: d.internalDraftId,
        rawRow: mapped.rawRow,
        hyperlinkCells: [],
        hash: mapped.hash,
        notes: d.notes ?? "",
      };
    }),
  });
}

export async function syncWhatsappDraftsTab(options: {
  adapter: SheetsClientAdapter;
  userId: Types.ObjectId;
  spreadsheetId: string;
  whatsappDrafts: CommunicationDraftDocument[];
}): Promise<{ created: number; updated: number }> {
  return syncMappedTabRows({
    adapter: options.adapter,
    userId: options.userId,
    spreadsheetId: options.spreadsheetId,
    worksheetName: "WhatsApp Drafts",
    entityType: "whatsappDraft",
    lastColLetter: "N",
    items: options.whatsappDrafts.map((d) => {
      const mapped = mapDraftToWhatsappDraftsCells(d);
      return {
        internalId: d.internalDraftId,
        rawRow: mapped.rawRow,
        hyperlinkCells: mapped.hyperlinkCells,
        hash: mapped.hash,
        notes: d.notes ?? "",
      };
    }),
  });
}

export async function syncAgentActivityLogsTab(options: {
  adapter: SheetsClientAdapter;
  userId: Types.ObjectId;
  spreadsheetId: string;
  agentRuns: AgentRunDocument[];
}): Promise<{ created: number; updated: number }> {
  return syncMappedTabRows({
    adapter: options.adapter,
    userId: options.userId,
    spreadsheetId: options.spreadsheetId,
    worksheetName: "Agent Activity Logs",
    entityType: "agentRun",
    lastColLetter: "Q",
    items: options.agentRuns.map((run) => {
      const mapped = mapAgentRunToActivityLogsCells(run);
      return {
        internalId: run.executionId,
        rawRow: mapped.rawRow,
        hyperlinkCells: [],
        hash: mapped.hash,
        notes: run.notes ?? "",
      };
    }),
  });
}
