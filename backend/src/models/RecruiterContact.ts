import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { ContactVerificationStatus } from "@careerpilot/shared";
import { generateNextSequenceNumber } from "./Counter.js";

export async function generateNextInternalContactId(): Promise<string> {
  const seq = await generateNextSequenceNumber("contact_seq");
  return `HRC-${String(seq).padStart(4, "0")}`;
}

export interface RecruiterContactDocument extends Document {
  userId: Types.ObjectId;
  internalContactId: string;
  companyId: Types.ObjectId;
  companyName: string;
  associatedJobIds: string[];
  recruiterName: string;
  designation: string;
  officialRecruitmentEmail: string | null;
  publicRecruitmentPhone: string;
  recruiterProfileUrl: string | null;
  contactSourceUrl: string | null;
  verificationStatus: ContactVerificationStatus;
  suspiciousFlags: string[];
  lastVerifiedAt: Date | null;
  lastContactedAt: Date | null;
  responseStatus: string;
  nextFollowUpDate: Date | null;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const recruiterContactSchema = new Schema<RecruiterContactDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    internalContactId: { type: String, required: true, unique: true },
    companyId: { type: Schema.Types.ObjectId, ref: "Company", required: true },
    companyName: { type: String, required: true, trim: true },
    associatedJobIds: { type: [String], default: [] },
    recruiterName: { type: String, default: "Needs Verification", trim: true },
    designation: { type: String, default: "Not Disclosed", trim: true },
    officialRecruitmentEmail: { type: String, default: null, lowercase: true, trim: true },
    publicRecruitmentPhone: { type: String, default: "", trim: true },
    recruiterProfileUrl: { type: String, default: null, trim: true },
    contactSourceUrl: { type: String, default: null, trim: true },
    verificationStatus: {
      type: String,
      enum: ["Verified", "User Supplied", "Needs Verification", "Flagged"],
      default: "Needs Verification",
    },
    suspiciousFlags: { type: [String], default: [] },
    lastVerifiedAt: { type: Date, default: null },
    lastContactedAt: { type: Date, default: null },
    responseStatus: { type: String, default: "Not Contacted" },
    nextFollowUpDate: { type: Date, default: null },
    notes: { type: String, default: "" },
  },
  {
    collection: "recruiterContacts",
    timestamps: true,
  },
);

recruiterContactSchema.index(
  { userId: 1, companyId: 1, officialRecruitmentEmail: 1 },
  {
    unique: true,
    partialFilterExpression: { officialRecruitmentEmail: { $type: "string" } },
  },
);
recruiterContactSchema.index(
  { userId: 1, companyId: 1, recruiterProfileUrl: 1 },
  {
    unique: true,
    partialFilterExpression: { recruiterProfileUrl: { $type: "string" } },
  },
);

export const RecruiterContactModel: Model<RecruiterContactDocument> =
  mongoose.models.RecruiterContact ??
  mongoose.model<RecruiterContactDocument>("RecruiterContact", recruiterContactSchema);
