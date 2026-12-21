import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";

export interface SynchronizationJobDocument extends Document {
  userId: Types.ObjectId;
  spreadsheetId: string;
  jobType: "PushEntities" | "PullEditableFields" | "FormatSheet" | "RebuildAnalytics";
  payload: Record<string, unknown>;
  status: "Pending" | "Processing" | "Completed" | "Failed" | "DeadLetter";
  attemptCount: number;
  maxAttempts: number;
  nextRetryAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  completedAt: Date | null;
}

const synchronizationJobSchema = new Schema<SynchronizationJobDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    spreadsheetId: { type: String, required: true },
    jobType: {
      type: String,
      enum: ["PushEntities", "PullEditableFields", "FormatSheet", "RebuildAnalytics"],
      default: "PushEntities",
    },
    payload: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ["Pending", "Processing", "Completed", "Failed", "DeadLetter"],
      default: "Pending",
    },
    attemptCount: { type: Number, default: 0, min: 0 },
    maxAttempts: { type: Number, default: 5, min: 1 },
    nextRetryAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    createdAt: { type: Date, required: true, default: Date.now },
    completedAt: { type: Date, default: null },
  },
  {
    collection: "synchronizationJobs",
    timestamps: false,
  },
);

synchronizationJobSchema.index({ status: 1, nextRetryAt: 1 });
synchronizationJobSchema.index({ userId: 1, createdAt: -1 });
synchronizationJobSchema.index(
  { completedAt: 1 },
  { expireAfterSeconds: 180 * 24 * 60 * 60, partialFilterExpression: { status: "Completed" } },
);

export const SynchronizationJobModel: Model<SynchronizationJobDocument> =
  mongoose.models.SynchronizationJob ??
  mongoose.model<SynchronizationJobDocument>("SynchronizationJob", synchronizationJobSchema);
