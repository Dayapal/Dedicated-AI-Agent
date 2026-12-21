import mongoose, { Schema, type Document, type Model } from "mongoose";
import type { AiErrorCategory, AiExecutionMeta } from "@careerpilot/shared";
import { logger } from "../../utils/logger.js";

export interface AiExecutionLogDocument extends Document {
  requestId: string;
  operationName: string;
  provider: string;
  aiModel: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  durationMs: number;
  status: "success" | "failed";
  retryCount: number;
  sanitizedErrorCategory: AiErrorCategory | null;
  promptVersion: string;
  recordedAt: Date;
}

const aiExecutionLogSchema = new Schema<AiExecutionLogDocument>(
  {
    requestId: { type: String, required: true, unique: true },
    operationName: { type: String, required: true },
    provider: { type: String, required: true },
    aiModel: { type: String, required: true },
    inputTokens: { type: Number, default: null },
    outputTokens: { type: Number, default: null },
    totalTokens: { type: Number, default: null },
    durationMs: { type: Number, required: true },
    status: { type: String, enum: ["success", "failed"], required: true },
    retryCount: { type: Number, required: true, default: 0 },
    sanitizedErrorCategory: { type: String, default: null },
    promptVersion: { type: String, required: true },
    recordedAt: { type: Date, required: true, default: Date.now },
  },
  {
    collection: "aiExecutionLogs",
    timestamps: false,
  },
);

aiExecutionLogSchema.index({ recordedAt: -1 });

export const AiExecutionLogModel: Model<AiExecutionLogDocument> =
  mongoose.models.AiExecutionLog ??
  mongoose.model<AiExecutionLogDocument>("AiExecutionLog", aiExecutionLogSchema);

const MAX_IN_MEMORY_LOGS = 100;
const recentLogsBuffer: AiExecutionMeta[] = [];

export async function recordAiExecution(meta: AiExecutionMeta): Promise<void> {
  recentLogsBuffer.unshift(meta);
  if (recentLogsBuffer.length > MAX_IN_MEMORY_LOGS) {
    recentLogsBuffer.length = MAX_IN_MEMORY_LOGS;
  }

  logger.info("AI execution telemetry", {
    requestId: meta.requestId,
    operationName: meta.operationName,
    provider: meta.provider,
    model: meta.model,
    inputTokens: meta.usage?.inputTokens ?? null,
    outputTokens: meta.usage?.outputTokens ?? null,
    totalTokens: meta.usage?.totalTokens ?? null,
    durationMs: meta.durationMs,
    status: meta.status,
    retryCount: meta.retryCount,
    sanitizedErrorCategory: meta.sanitizedErrorCategory,
    promptVersion: meta.promptVersion,
  });

  if (mongoose.connection.readyState === 1) {
    try {
      await AiExecutionLogModel.create({
        requestId: meta.requestId,
        operationName: meta.operationName,
        provider: meta.provider,
        aiModel: meta.model,
        inputTokens: meta.usage?.inputTokens ?? null,
        outputTokens: meta.usage?.outputTokens ?? null,
        totalTokens: meta.usage?.totalTokens ?? null,
        durationMs: meta.durationMs,
        status: meta.status,
        retryCount: meta.retryCount,
        sanitizedErrorCategory: meta.sanitizedErrorCategory,
        promptVersion: meta.promptVersion,
        recordedAt: new Date(meta.timestamp),
      });
    } catch (err) {
      logger.warn("Failed to persist AI execution log", {
        requestId: meta.requestId,
        message: err instanceof Error ? err.message : "unknown error",
      });
    }
  }
}

export async function getRecentAiExecutions(limit = 20): Promise<AiExecutionMeta[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  if (mongoose.connection.readyState === 1) {
    const docs = await AiExecutionLogModel.find({})
      .sort({ recordedAt: -1 })
      .limit(safeLimit)
      .lean();
    return docs.map((doc) => ({
      requestId: doc.requestId,
      operationName: doc.operationName,
      provider: doc.provider,
      model: doc.aiModel,
      usage:
        doc.inputTokens !== null || doc.outputTokens !== null || doc.totalTokens !== null
          ? {
              inputTokens: doc.inputTokens,
              outputTokens: doc.outputTokens,
              totalTokens: doc.totalTokens,
            }
          : null,
      durationMs: doc.durationMs,
      status: doc.status,
      retryCount: doc.retryCount,
      sanitizedErrorCategory: (doc.sanitizedErrorCategory ?? null) as AiErrorCategory | null,
      timestamp: doc.recordedAt.toISOString(),
      promptVersion: doc.promptVersion,
    }));
  }

  return recentLogsBuffer.slice(0, safeLimit);
}

export function clearInMemoryAiLogsForTests(): void {
  recentLogsBuffer.length = 0;
}
