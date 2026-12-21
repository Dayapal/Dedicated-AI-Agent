import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type { ScheduleTaskKey, ScheduledJobDto } from "@careerpilot/shared";

export interface ScheduledJobDocument extends Document {
  userId: Types.ObjectId;
  taskKey: ScheduleTaskKey;
  label: string;
  cronExpression: string;
  enabled: boolean;
  paused: boolean;
  maxJobsPerRun: number;
  maxAttempts: number;
  greenhouseBoards: string[];
  leverSites: string[];
  lastRunAt: Date | null;
  nextRunAt: Date | null;
  lastStatus: "Idle" | "Running" | "Succeeded" | "Failed" | "Paused" | "Skipped";
  lastError: string;
  lastSummary: string;
  attemptCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const scheduledJobSchema = new Schema<ScheduledJobDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    taskKey: {
      type: String,
      enum: ["daily_discovery", "sheets_sync", "follow_up_reminders", "daily_summary"],
      required: true,
    },
    label: { type: String, required: true },
    cronExpression: { type: String, required: true },
    enabled: { type: Boolean, default: false },
    paused: { type: Boolean, default: false },
    maxJobsPerRun: { type: Number, default: 25, min: 1, max: 200 },
    maxAttempts: { type: Number, default: 3, min: 1, max: 10 },
    greenhouseBoards: { type: [String], default: [] },
    leverSites: { type: [String], default: [] },
    lastRunAt: { type: Date, default: null },
    nextRunAt: { type: Date, default: null },
    lastStatus: {
      type: String,
      enum: ["Idle", "Running", "Succeeded", "Failed", "Paused", "Skipped"],
      default: "Idle",
    },
    lastError: { type: String, default: "" },
    lastSummary: { type: String, default: "" },
    attemptCount: { type: Number, default: 0 },
  },
  {
    collection: "scheduledJobs",
    timestamps: true,
  },
);

scheduledJobSchema.index({ userId: 1, taskKey: 1 }, { unique: true });

export function toScheduledJobDto(doc: ScheduledJobDocument): ScheduledJobDto {
  return {
    _id: String(doc._id),
    taskKey: doc.taskKey,
    label: doc.label,
    cronExpression: doc.cronExpression,
    enabled: Boolean(doc.enabled),
    paused: Boolean(doc.paused),
    maxJobsPerRun: doc.maxJobsPerRun,
    maxAttempts: doc.maxAttempts,
    greenhouseBoards: [...(doc.greenhouseBoards ?? [])],
    leverSites: [...(doc.leverSites ?? [])],
    lastRunAt: doc.lastRunAt ? doc.lastRunAt.toISOString() : null,
    nextRunAt: doc.nextRunAt ? doc.nextRunAt.toISOString() : null,
    lastStatus: doc.lastStatus,
    lastError: doc.lastError || "",
    lastSummary: doc.lastSummary || "",
    attemptCount: doc.attemptCount ?? 0,
  };
}

export const ScheduledJobModel: Model<ScheduledJobDocument> =
  mongoose.models.ScheduledJob ??
  mongoose.model<ScheduledJobDocument>("ScheduledJob", scheduledJobSchema);
