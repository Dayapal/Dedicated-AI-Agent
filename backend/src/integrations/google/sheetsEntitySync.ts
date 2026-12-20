import crypto from "node:crypto";
import type { sheets_v4 } from "googleapis";
import type { Types } from "mongoose";
import type { CompanyDocument } from "../../models/Company.js";
import type { JobDocument } from "../../models/Job.js";
import type { RecruiterContactDocument } from "../../models/RecruiterContact.js";
import { SpreadsheetSyncRecordModel } from "../../models/SpreadsheetSyncRecord.js";
import {
  buildSafeHyperlinkFormula,
  sanitizeSheetCell,
  sanitizeSheetTextPreview,
} from "../../utils/sheetSanitizer.js";
import type { SheetsClientAdapter } from "./sheetsSyncService.js";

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
    "Not Created", // M (12) Email Draft Status
    "Not Created", // N (13) WhatsApp Draft Status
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

async function syncMappedTabRows(options: {
  adapter: SheetsClientAdapter;
  userId: Types.ObjectId;
  spreadsheetId: string;
  worksheetName: "Company Research" | "HR and Recruiter Contacts";
  entityType: "company" | "contact";
  lastColLetter: string;
  items: Array<{
    internalId: string;
    rawRow: string[];
    hyperlinkCells: Array<{ col: string; value: string }>;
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
}): Promise<{ created: number; updated: number }> {
  const jobTitleLookup = new Map<string, string>();
  for (const j of options.jobs) {
    jobTitleLookup.set(j.internalJobId, j.jobTitle);
    jobTitleLookup.set(String(j._id), j.jobTitle);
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
      const mapped = mapContactToSheetsCells(c, jobTitleLookup);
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
