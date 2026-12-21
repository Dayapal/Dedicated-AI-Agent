import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export type SyncEntityType =
  | "job"
  | "company"
  | "application"
  | "contact"
  | "emailDraft"
  | "whatsappDraft"
  | "interview"
  | "followUp"
  | "agentRun";

export interface SpreadsheetSyncRecordDocument extends Document {
  userId: Types.ObjectId;
  spreadsheetId: string;
  worksheetName: string;
  entityType: SyncEntityType;
  entityInternalId: string;
  lastKnownRowNumber: number | null;
  lastPushedHash: string;
  lastPulledEditableValues: Record<string, string>;
  pendingConflictValues: Record<string, string> | null;
  syncStatus: "Synced" | "Pending" | "Conflict" | "Failed";
  lastSyncedAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const spreadsheetSyncRecordSchema = new Schema<SpreadsheetSyncRecordDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    spreadsheetId: { type: String, required: true },
    worksheetName: { type: String, required: true },
    entityType: {
      type: String,
      enum: [
        "job",
        "company",
        "application",
        "contact",
        "emailDraft",
        "whatsappDraft",
        "interview",
        "followUp",
        "agentRun",
      ],
      required: true,
    },
    entityInternalId: { type: String, required: true },
    lastKnownRowNumber: { type: Number, default: null },
    lastPushedHash: { type: String, default: "" },
    lastPulledEditableValues: { type: Schema.Types.Mixed, default: {} },
    pendingConflictValues: { type: Schema.Types.Mixed, default: null },
    syncStatus: {
      type: String,
      enum: ["Synced", "Pending", "Conflict", "Failed"],
      default: "Pending",
    },
    lastSyncedAt: { type: Date, default: null },
    lastError: { type: String, default: null },
  },
  {
    collection: "spreadsheetSyncRecords",
    timestamps: true,
  },
);

spreadsheetSyncRecordSchema.index(
  { spreadsheetId: 1, worksheetName: 1, entityInternalId: 1 },
  { unique: true },
);
spreadsheetSyncRecordSchema.index({ userId: 1, syncStatus: 1 });

export const SpreadsheetSyncRecordModel: Model<SpreadsheetSyncRecordDocument> =
  mongoose.models.SpreadsheetSyncRecord ??
  mongoose.model<SpreadsheetSyncRecordDocument>(
    "SpreadsheetSyncRecord",
    spreadsheetSyncRecordSchema,
  );
