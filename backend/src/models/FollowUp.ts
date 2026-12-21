import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { FollowUpDto, FollowUpMethod, FollowUpStatus } from "@careerpilot/shared";
import { generateNextSequenceNumber } from "./Counter.js";

export async function generateNextInternalFollowUpId(): Promise<string> {
  const seq = await generateNextSequenceNumber("follow_up");
  return `FUP-${String(seq).padStart(4, "0")}`;
}

export interface FollowUpDocument extends Document {
  userId: Types.ObjectId;
  internalFollowUpId: string;
  applicationId: Types.ObjectId;
  internalApplicationId: string;
  jobId: Types.ObjectId;
  internalJobId: string;
  companyName: string;
  jobTitle: string;
  recruiterContactId: Types.ObjectId | null;
  recruiterName: string;
  applicationDate: string;
  lastContactDate: string;
  nextFollowUpDate: string;
  followUpMethod: FollowUpMethod;
  followUpDraft: string;
  followUpStatus: FollowUpStatus;
  stopReason: string;
  recruiterResponse: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const followUpSchema = new Schema<FollowUpDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    internalFollowUpId: { type: String, required: true, unique: true },
    applicationId: { type: Schema.Types.ObjectId, ref: "Application", required: true },
    internalApplicationId: { type: String, required: true },
    jobId: { type: Schema.Types.ObjectId, ref: "Job", required: true },
    internalJobId: { type: String, required: true },
    companyName: { type: String, required: true, trim: true },
    jobTitle: { type: String, required: true, trim: true },
    recruiterContactId: { type: Schema.Types.ObjectId, ref: "RecruiterContact", default: null },
    recruiterName: { type: String, default: "Hiring Team" },
    applicationDate: { type: String, default: "" },
    lastContactDate: { type: String, default: "" },
    nextFollowUpDate: { type: String, required: true, trim: true },
    followUpMethod: {
      type: String,
      enum: ["Email", "WhatsApp", "Portal"],
      default: "Email",
    },
    followUpDraft: { type: String, default: "" },
    followUpStatus: {
      type: String,
      enum: ["Scheduled", "Due", "Draft Ready", "Completed", "Stopped"],
      default: "Scheduled",
    },
    stopReason: { type: String, default: "" },
    recruiterResponse: { type: String, default: "No Response" },
    notes: { type: String, default: "" },
  },
  {
    collection: "followUps",
    timestamps: true,
  },
);

followUpSchema.index({ userId: 1, followUpStatus: 1, nextFollowUpDate: 1 });

export function toFollowUpDto(doc: FollowUpDocument): FollowUpDto {
  return {
    _id: String(doc._id),
    internalFollowUpId: doc.internalFollowUpId,
    applicationId: String(doc.applicationId),
    internalApplicationId: doc.internalApplicationId,
    jobId: String(doc.jobId),
    internalJobId: doc.internalJobId,
    companyName: doc.companyName,
    jobTitle: doc.jobTitle,
    recruiterContactId: doc.recruiterContactId ? String(doc.recruiterContactId) : null,
    recruiterName: doc.recruiterName || "Hiring Team",
    applicationDate: doc.applicationDate || "",
    lastContactDate: doc.lastContactDate || "",
    nextFollowUpDate: doc.nextFollowUpDate,
    followUpMethod: doc.followUpMethod,
    followUpDraft: doc.followUpDraft || "",
    followUpStatus: doc.followUpStatus,
    stopReason: doc.stopReason || "",
    recruiterResponse: doc.recruiterResponse || "No Response",
    notes: doc.notes || "",
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export const FollowUpModel: Model<FollowUpDocument> =
  mongoose.models.FollowUp ?? mongoose.model<FollowUpDocument>("FollowUp", followUpSchema);
