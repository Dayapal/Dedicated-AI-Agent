import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { InterviewDto, InterviewMode, InterviewStatus } from "@careerpilot/shared";
import { generateNextSequenceNumber } from "./Counter.js";

export async function generateNextInternalInterviewId(): Promise<string> {
  const seq = await generateNextSequenceNumber("interview");
  return `INT-${String(seq).padStart(4, "0")}`;
}

export interface InterviewDocument extends Document {
  userId: Types.ObjectId;
  internalInterviewId: string;
  applicationId: Types.ObjectId;
  internalApplicationId: string;
  jobId: Types.ObjectId;
  internalJobId: string;
  companyName: string;
  jobTitle: string;
  recruiterContactId: Types.ObjectId | null;
  recruiterName: string;
  interviewDate: string;
  interviewTime: string;
  timeZone: string;
  interviewMode: InterviewMode;
  interviewRound: string;
  locationOrAddress: string;
  meetingLink: string | null;
  interviewStatus: InterviewStatus;
  preparationTopics: string[];
  feedback: string;
  nextRound: string;
  finalResult: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const interviewSchema = new Schema<InterviewDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    internalInterviewId: { type: String, required: true, unique: true },
    applicationId: { type: Schema.Types.ObjectId, ref: "Application", required: true },
    internalApplicationId: { type: String, required: true },
    jobId: { type: Schema.Types.ObjectId, ref: "Job", required: true },
    internalJobId: { type: String, required: true },
    companyName: { type: String, required: true, trim: true },
    jobTitle: { type: String, required: true, trim: true },
    recruiterContactId: { type: Schema.Types.ObjectId, ref: "RecruiterContact", default: null },
    recruiterName: { type: String, default: "Hiring Team" },
    interviewDate: { type: String, required: true, trim: true },
    interviewTime: { type: String, default: "10:00" },
    timeZone: { type: String, default: "IST" },
    interviewMode: { type: String, enum: ["Video", "Phone", "Onsite"], default: "Video" },
    interviewRound: { type: String, default: "Technical Round 1" },
    locationOrAddress: { type: String, default: "" },
    meetingLink: { type: String, default: null },
    interviewStatus: {
      type: String,
      enum: ["Scheduled", "Completed", "Rescheduled", "Cancelled"],
      default: "Scheduled",
    },
    preparationTopics: { type: [String], default: [] },
    feedback: { type: String, default: "" },
    nextRound: { type: String, default: "" },
    finalResult: { type: String, default: "Pending" },
    notes: { type: String, default: "" },
  },
  {
    collection: "interviews",
    timestamps: true,
  },
);

interviewSchema.index({ userId: 1, applicationId: 1, interviewDate: 1 });

export function toInterviewDto(doc: InterviewDocument): InterviewDto {
  return {
    _id: String(doc._id),
    internalInterviewId: doc.internalInterviewId,
    applicationId: String(doc.applicationId),
    internalApplicationId: doc.internalApplicationId,
    jobId: String(doc.jobId),
    internalJobId: doc.internalJobId,
    companyName: doc.companyName,
    jobTitle: doc.jobTitle,
    recruiterContactId: doc.recruiterContactId ? String(doc.recruiterContactId) : null,
    recruiterName: doc.recruiterName || "Hiring Team",
    interviewDate: doc.interviewDate,
    interviewTime: doc.interviewTime || "",
    timeZone: doc.timeZone || "IST",
    interviewMode: doc.interviewMode,
    interviewRound: doc.interviewRound || "Technical Round 1",
    locationOrAddress: doc.locationOrAddress || "",
    meetingLink: doc.meetingLink ?? null,
    interviewStatus: doc.interviewStatus,
    preparationTopics: [...(doc.preparationTopics ?? [])],
    feedback: doc.feedback || "",
    nextRound: doc.nextRound || "",
    finalResult: doc.finalResult || "Pending",
    notes: doc.notes || "",
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export const InterviewModel: Model<InterviewDocument> =
  mongoose.models.Interview ?? mongoose.model<InterviewDocument>("Interview", interviewSchema);
