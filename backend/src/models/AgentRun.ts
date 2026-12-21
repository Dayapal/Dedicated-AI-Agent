import mongoose, { Schema, type Document, type Model, type Types } from "mongoose";
import type {
  AgentRunDto,
  AgentRunMetrics,
  AgentRunStatus,
  AgentRunStep,
  AgentTriggerType,
  OrchestratorState,
} from "@careerpilot/shared";
import { generateNextSequenceNumber } from "./Counter.js";

export async function generateNextExecutionId(date = new Date()): Promise<string> {
  const ymd = date.toISOString().slice(0, 10).replace(/-/g, "");
  const seq = await generateNextSequenceNumber(`agent_run_${ymd}`);
  return `RUN-${ymd}-${String(seq).padStart(3, "0")}`;
}

export interface AgentRunDocument extends Document {
  userId: Types.ObjectId;
  executionId: string;
  agentName: string;
  platform: string;
  taskName: string;
  triggerType: AgentTriggerType;
  currentState: OrchestratorState;
  startTime: Date;
  endTime: Date | null;
  metrics: AgentRunMetrics;
  steps: AgentRunStep[];
  pendingApprovalIds: string[];
  sheetsSyncStatus: string;
  executionStatus: AgentRunStatus;
  sanitizedErrorSummary: string;
  notes: string;
  createdAt: Date;
  updatedAt: Date;
}

const stepSchema = new Schema<AgentRunStep>(
  {
    step: { type: String, required: true },
    agentName: { type: String, required: true },
    status: {
      type: String,
      enum: ["completed", "skipped", "paused", "failed", "blocked"],
      required: true,
    },
    summary: { type: String, default: "" },
    startedAt: { type: String, required: true },
    finishedAt: { type: String, required: true },
  },
  { _id: false },
);

const agentRunSchema = new Schema<AgentRunDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    executionId: { type: String, required: true, unique: true },
    agentName: { type: String, default: "OrchestratorService" },
    platform: { type: String, default: "All Permitted" },
    taskName: { type: String, default: "Full Pipeline Run" },
    triggerType: { type: String, enum: ["Manual", "Scheduled"], default: "Manual" },
    currentState: { type: String, default: "ValidateContext" },
    startTime: { type: Date, required: true, default: Date.now },
    endTime: { type: Date, default: null },
    metrics: {
      jobsDiscovered: { type: Number, default: 0 },
      jobsAnalyzed: { type: Number, default: 0 },
      companiesResearched: { type: Number, default: 0 },
      applicationsPrepared: { type: Number, default: 0 },
      applicationsConfirmed: { type: Number, default: 0 },
      emailDraftsCreated: { type: Number, default: 0 },
      whatsappDraftsCreated: { type: Number, default: 0 },
      browserFormsFilled: { type: Number, default: 0 },
    },
    steps: { type: [stepSchema], default: [] },
    pendingApprovalIds: { type: [String], default: [] },
    sheetsSyncStatus: { type: String, default: "Not Run" },
    executionStatus: {
      type: String,
      enum: ["Running", "Paused", "Completed", "Failed", "Aborted"],
      default: "Running",
    },
    sanitizedErrorSummary: { type: String, default: "" },
    notes: { type: String, default: "" },
  },
  {
    collection: "agentRuns",
    timestamps: true,
  },
);

agentRunSchema.index({ userId: 1, startTime: -1 });

export function toAgentRunDto(doc: AgentRunDocument): AgentRunDto {
  return {
    _id: String(doc._id),
    executionId: doc.executionId,
    agentName: doc.agentName,
    platform: doc.platform,
    taskName: doc.taskName,
    triggerType: doc.triggerType,
    currentState: doc.currentState,
    startTime: doc.startTime.toISOString(),
    endTime: doc.endTime ? doc.endTime.toISOString() : null,
    metrics: {
      jobsDiscovered: doc.metrics?.jobsDiscovered ?? 0,
      jobsAnalyzed: doc.metrics?.jobsAnalyzed ?? 0,
      companiesResearched: doc.metrics?.companiesResearched ?? 0,
      applicationsPrepared: doc.metrics?.applicationsPrepared ?? 0,
      applicationsConfirmed: doc.metrics?.applicationsConfirmed ?? 0,
      emailDraftsCreated: doc.metrics?.emailDraftsCreated ?? 0,
      whatsappDraftsCreated: doc.metrics?.whatsappDraftsCreated ?? 0,
      browserFormsFilled: doc.metrics?.browserFormsFilled ?? 0,
    },
    steps: (doc.steps ?? []).map((s) => ({
      step: s.step,
      agentName: s.agentName,
      status: s.status,
      summary: s.summary,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
    })),
    pendingApprovalIds: [...(doc.pendingApprovalIds ?? [])],
    sheetsSyncStatus: doc.sheetsSyncStatus ?? "Not Run",
    executionStatus: doc.executionStatus,
    sanitizedErrorSummary: doc.sanitizedErrorSummary ?? "",
    notes: doc.notes ?? "",
  };
}

export const AgentRunModel: Model<AgentRunDocument> =
  mongoose.models.AgentRun ?? mongoose.model<AgentRunDocument>("AgentRun", agentRunSchema);
