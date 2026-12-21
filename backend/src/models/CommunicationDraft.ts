import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { DraftChannel, DraftSentStatus, DraftStatus } from "@careerpilot/shared";
import { generateNextSequenceNumber } from "./Counter.js";

export async function generateNextInternalDraftId(channel: DraftChannel): Promise<string> {
  const seq = await generateNextSequenceNumber(`draft_${channel}`);
  const prefix = channel === "gmail" ? "EML" : "WAD";
  return `${prefix}-${String(seq).padStart(4, "0")}`;
}

export interface CommunicationDraftDocument extends Document {
  userId: Types.ObjectId;
  internalDraftId: string;
  channel: DraftChannel;
  jobId: Types.ObjectId;
  internalJobId: string;
  companyName: string;
  jobTitle: string;
  applicationId: Types.ObjectId | null;
  recruiterContactId: Types.ObjectId | null;
  recruiterName: string;
  recipientAddressOrPhone: string;
  subject: string;
  bodyText: string;
  resumeVersionLabel: string;
  resumeAttached: boolean;
  gmailDraftId: string | null;
  whatsappClickToChatUrl: string | null;
  draftStatus: DraftStatus;
  sentStatus: DraftSentStatus;
  contactedAt: Date | null;
  responseStatus: string;
  followUpDate: Date | null;
  notes: string;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const communicationDraftSchema = new Schema<CommunicationDraftDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    internalDraftId: { type: String, required: true, unique: true },
    channel: { type: String, enum: ["gmail", "whatsapp"], required: true },
    jobId: { type: Schema.Types.ObjectId, ref: "Job", required: true },
    internalJobId: { type: String, required: true },
    companyName: { type: String, required: true, trim: true },
    jobTitle: { type: String, required: true, trim: true },
    applicationId: { type: Schema.Types.ObjectId, ref: "Application", default: null },
    recruiterContactId: { type: Schema.Types.ObjectId, ref: "RecruiterContact", default: null },
    recruiterName: { type: String, default: "Hiring Team" },
    recipientAddressOrPhone: { type: String, required: true, trim: true },
    subject: { type: String, default: "" },
    bodyText: { type: String, required: true },
    resumeVersionLabel: { type: String, default: "" },
    resumeAttached: { type: Boolean, default: false },
    gmailDraftId: { type: String, default: null },
    whatsappClickToChatUrl: { type: String, default: null },
    draftStatus: {
      type: String,
      enum: ["Prepared", "Created in Gmail", "Ready to Open", "Failed"],
      default: "Prepared",
    },
    sentStatus: {
      type: String,
      enum: ["Not Sent", "User Marked Sent"],
      default: "Not Sent",
    },
    contactedAt: { type: Date, default: null },
    responseStatus: { type: String, default: "No Response" },
    followUpDate: { type: Date, default: null },
    notes: { type: String, default: "" },
    lastError: { type: String, default: null },
  },
  {
    collection: "communicationDrafts",
    timestamps: true,
  },
);

communicationDraftSchema.index({ userId: 1, channel: 1, jobId: 1 });
communicationDraftSchema.index({ userId: 1, channel: 1, createdAt: -1 });

export const CommunicationDraftModel: Model<CommunicationDraftDocument> =
  mongoose.models.CommunicationDraft ??
  mongoose.model<CommunicationDraftDocument>("CommunicationDraft", communicationDraftSchema);
