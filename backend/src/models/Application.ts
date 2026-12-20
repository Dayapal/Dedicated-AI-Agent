import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  ApplicationConfirmation,
  ApplicationQueueStatus,
  CoverLetterStatus,
  ScreeningAnswerItem,
  SubmissionMode,
} from "@careerpilot/shared";
import { generateNextSequenceNumber } from "./Counter.js";

export async function generateNextInternalApplicationId(): Promise<string> {
  const seq = await generateNextSequenceNumber("application");
  return `APP-${String(seq).padStart(4, "0")}`;
}

export interface ApplicationDocument extends Document {
  userId: Types.ObjectId;
  internalApplicationId: string;
  jobId: Types.ObjectId;
  internalJobId: string;
  companyName: string;
  jobTitle: string;
  resumeId: Types.ObjectId;
  resumeVersionLabel: string;
  coverLetterText: string;
  coverLetterStatus: CoverLetterStatus;
  screeningAnswers: ScreeningAnswerItem[];
  unansweredQuestions: string[];
  submissionMode: SubmissionMode;
  applicationConfirmation: ApplicationConfirmation;
  applicationStatus: ApplicationQueueStatus;
  approvalId: Types.ObjectId | null;
  appliedAt: Date | null;
  recruiterResponse: string;
  finalOutcome: string;
  notes: string;
  preparedMode: "deterministic" | "deterministic+ai";
  createdAt: Date;
  updatedAt: Date;
}

const screeningAnswerSubSchema = new Schema<ScreeningAnswerItem>(
  {
    key: { type: String, required: true },
    question: { type: String, required: true },
    answer: { type: String, default: "" },
    required: { type: Boolean, default: true },
    sourceFact: { type: String, default: "" },
    status: {
      type: String,
      enum: ["Answered", "Needs Clarification"],
      required: true,
    },
  },
  { _id: false },
);

const applicationSchema = new Schema<ApplicationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    internalApplicationId: { type: String, required: true, unique: true },
    jobId: { type: Schema.Types.ObjectId, ref: "Job", required: true },
    internalJobId: { type: String, required: true },
    companyName: { type: String, required: true, trim: true },
    jobTitle: { type: String, required: true, trim: true },
    resumeId: { type: Schema.Types.ObjectId, ref: "Resume", required: true },
    resumeVersionLabel: { type: String, required: true },
    coverLetterText: { type: String, required: true },
    coverLetterStatus: {
      type: String,
      enum: ["Drafted", "Approved", "Needs Clarification"],
      default: "Drafted",
    },
    screeningAnswers: { type: [screeningAnswerSubSchema], default: [] },
    unansweredQuestions: { type: [String], default: [] },
    submissionMode: {
      type: String,
      enum: ["BrowserAssistant", "ManualHandoff", "OfficialATS"],
      default: "ManualHandoff",
    },
    applicationConfirmation: {
      type: String,
      enum: ["Pending", "Verified Receipt", "User Confirmed"],
      default: "Pending",
    },
    applicationStatus: {
      type: String,
      enum: [
        "Needs Clarification",
        "Ready for Review",
        "Applied",
        "Interview Scheduled",
        "Rejected",
        "Offer Received",
        "Follow-up Pending",
        "Withdrawn",
      ],
      default: "Ready for Review",
    },
    approvalId: { type: Schema.Types.ObjectId, ref: "Approval", default: null },
    appliedAt: { type: Date, default: null },
    recruiterResponse: { type: String, default: "No Response" },
    finalOutcome: { type: String, default: "Pending" },
    notes: { type: String, default: "" },
    preparedMode: {
      type: String,
      enum: ["deterministic", "deterministic+ai"],
      default: "deterministic",
    },
  },
  {
    collection: "applications",
    timestamps: true,
  },
);

applicationSchema.index(
  { userId: 1, jobId: 1 },
  {
    unique: true,
    partialFilterExpression: { applicationStatus: { $ne: "Withdrawn" } },
  },
);
applicationSchema.index({ userId: 1, applicationStatus: 1, createdAt: -1 });

export const ApplicationModel: Model<ApplicationDocument> =
  mongoose.models.Application ??
  mongoose.model<ApplicationDocument>("Application", applicationSchema);
