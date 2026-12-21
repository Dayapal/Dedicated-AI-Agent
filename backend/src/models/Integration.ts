import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { GoogleIntegrationStatus } from "@careerpilot/shared";
import type { EncryptedPayload } from "../utils/crypto.js";

export type IntegrationProvider =
  | "google"
  | "browser_naukri"
  | "browser_linkedin"
  | "browser_instahyre"
  | "browser_workindia"
  | "browser_mock"
  | "browser_ats";

export interface SpreadsheetConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  connectedAt: Date;
}

export interface BrowserConfig {
  profilePath: string;
  allowedDomains: string[];
  permittedActions: string[];
  lastVerifiedAt: Date | null;
}

export interface IntegrationDocument extends Document {
  userId: Types.ObjectId;
  provider: IntegrationProvider;
  status: GoogleIntegrationStatus;
  encryptedTokens: EncryptedPayload | null;
  scopes: string[];
  tokenExpiryAt: Date | null;
  spreadsheetConfig: SpreadsheetConfig | null;
  browserConfig: BrowserConfig | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const encryptedPayloadSchema = new Schema<EncryptedPayload>(
  {
    ciphertext: { type: String, required: true },
    iv: { type: String, required: true },
    authTag: { type: String, required: true },
  },
  { _id: false },
);

const spreadsheetConfigSchema = new Schema<SpreadsheetConfig>(
  {
    spreadsheetId: { type: String, required: true },
    spreadsheetUrl: { type: String, required: true },
    spreadsheetTitle: { type: String, required: true },
    connectedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false },
);

const browserConfigSchema = new Schema<BrowserConfig>(
  {
    profilePath: { type: String, required: true },
    allowedDomains: { type: [String], default: [] },
    permittedActions: { type: [String], default: [] },
    lastVerifiedAt: { type: Date, default: null },
  },
  { _id: false },
);

const integrationSchema = new Schema<IntegrationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: {
      type: String,
      enum: [
        "google",
        "browser_naukri",
        "browser_linkedin",
        "browser_instahyre",
        "browser_workindia",
        "browser_mock",
        "browser_ats",
      ],
      required: true,
    },
    status: {
      type: String,
      enum: ["Connected", "Disconnected", "Expired", "Paused"],
      default: "Disconnected",
    },
    encryptedTokens: { type: encryptedPayloadSchema, default: null },
    scopes: { type: [String], default: [] },
    tokenExpiryAt: { type: Date, default: null },
    spreadsheetConfig: { type: spreadsheetConfigSchema, default: null },
    browserConfig: { type: browserConfigSchema, default: null },
    lastError: { type: String, default: null },
  },
  {
    collection: "integrations",
    timestamps: true,
  },
);

integrationSchema.index({ userId: 1, provider: 1 }, { unique: true });

export const IntegrationModel: Model<IntegrationDocument> =
  mongoose.models.Integration ??
  mongoose.model<IntegrationDocument>("Integration", integrationSchema);
