import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  ResumeAiProposal,
  ResumeStructuredData,
  ResumeVerificationStatus,
} from "@careerpilot/shared";

export interface ResumeDocument extends Document {
  userId: Types.ObjectId;
  versionLabel: string;
  fileName: string;
  storagePath: string;
  fileSha256: string;
  fileSizeBytes: number;
  extractedRawText: string;
  structuredData: ResumeStructuredData;
  aiProposal: ResumeAiProposal | null;
  verificationStatus: ResumeVerificationStatus;
  isActiveApproved: boolean;
  parseSource: "local-deterministic" | "gemini-ai";
  extractionWarning: string | null;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const resumeSchema = new Schema<ResumeDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    versionLabel: { type: String, required: true, trim: true },
    fileName: { type: String, required: true },
    storagePath: { type: String, required: true },
    fileSha256: { type: String, required: true },
    fileSizeBytes: { type: Number, required: true },
    extractedRawText: { type: String, default: "" },
    structuredData: {
      type: Schema.Types.Mixed,
      required: true,
    },
    aiProposal: {
      type: Schema.Types.Mixed,
      default: null,
    },
    verificationStatus: {
      type: String,
      enum: ["Pending Review", "Approved", "Archived"],
      default: "Pending Review",
    },
    isActiveApproved: { type: Boolean, default: false },
    parseSource: {
      type: String,
      enum: ["local-deterministic", "gemini-ai"],
      default: "local-deterministic",
    },
    extractionWarning: { type: String, default: null },
    approvedAt: { type: Date, default: null },
  },
  {
    collection: "resumes",
    timestamps: true,
  },
);

resumeSchema.index({ userId: 1, versionLabel: 1 }, { unique: true });
resumeSchema.index({ userId: 1, fileSha256: 1 });
resumeSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { isActiveApproved: true },
  },
);

export const ResumeModel: Model<ResumeDocument> =
  mongoose.models.Resume ?? mongoose.model<ResumeDocument>("Resume", resumeSchema);
