import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { CompanyVerificationStatus } from "@careerpilot/shared";
import { generateNextSequenceNumber } from "./Counter.js";

export async function generateNextInternalCompanyId(): Promise<string> {
  const seq = await generateNextSequenceNumber("company_seq");
  return `CMP-${String(seq).padStart(4, "0")}`;
}

export function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|pvt|private|limited|corp|corporation)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, "-");
}

export interface CompanyDocument extends Document {
  userId: Types.ObjectId;
  internalCompanyId: string;
  companyName: string;
  normalizedName: string;
  officialWebsite: string | null;
  careersPage: string | null;
  linkedinPage: string | null;
  industry: string;
  companySize: string;
  briefDescription: string;
  officeLocation: string;
  publicOfficeAddress: string | null;
  relevantOpeningsCount: number;
  researchSourceUrl: string | null;
  verificationStatus: CompanyVerificationStatus;
  suspiciousFlags: string[];
  lastVerifiedAt: Date | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const companySchema = new Schema<CompanyDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    internalCompanyId: { type: String, required: true, unique: true },
    companyName: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true },
    officialWebsite: { type: String, default: null },
    careersPage: { type: String, default: null },
    linkedinPage: { type: String, default: null },
    industry: { type: String, default: "Not Disclosed" },
    companySize: { type: String, default: "Not Disclosed" },
    briefDescription: { type: String, default: "" },
    officeLocation: { type: String, default: "Not Disclosed" },
    publicOfficeAddress: { type: String, default: null },
    relevantOpeningsCount: { type: Number, default: 0, min: 0 },
    researchSourceUrl: { type: String, default: null },
    verificationStatus: {
      type: String,
      enum: ["Verified", "Needs Verification", "Flagged"],
      default: "Needs Verification",
    },
    suspiciousFlags: { type: [String], default: [] },
    lastVerifiedAt: { type: Date, default: null },
    notes: { type: String, default: "" },
  },
  {
    collection: "companies",
    timestamps: true,
  },
);

companySchema.index({ userId: 1, normalizedName: 1 }, { unique: true });

export const CompanyModel: Model<CompanyDocument> =
  mongoose.models.Company ?? mongoose.model<CompanyDocument>("Company", companySchema);
