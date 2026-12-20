import mongoose, { Schema, type Document, type Model } from "mongoose";
import { redactSensitiveData } from "../utils/logger.js";

export interface AuditLogDocument extends Document {
  timestamp: Date;
  actor: "User" | "Orchestrator" | "Scheduler" | "System";
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: "Allowed" | "Blocked" | "Success" | "Error";
  metadata: Record<string, unknown>;
  ipAddress: string;
}

const auditLogSchema = new Schema<AuditLogDocument>(
  {
    timestamp: { type: Date, required: true, default: Date.now },
    actor: {
      type: String,
      enum: ["User", "Orchestrator", "Scheduler", "System"],
      default: "User",
    },
    action: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String, default: "" },
    outcome: {
      type: String,
      enum: ["Allowed", "Blocked", "Success", "Error"],
      required: true,
    },
    metadata: { type: Schema.Types.Mixed, default: {} },
    ipAddress: { type: String, default: "" },
  },
  {
    collection: "auditLogs",
    timestamps: false,
  },
);

auditLogSchema.index({ timestamp: -1 });
auditLogSchema.index({ action: 1, outcome: 1 });
auditLogSchema.index({ timestamp: 1 }, { expireAfterSeconds: 365 * 24 * 60 * 60 });

export const AuditLogModel: Model<AuditLogDocument> =
  mongoose.models.AuditLog ?? mongoose.model<AuditLogDocument>("AuditLog", auditLogSchema);

export async function recordAuditLog(entry: {
  actor?: AuditLogDocument["actor"];
  action: string;
  resourceType: string;
  resourceId?: string;
  outcome: AuditLogDocument["outcome"];
  metadata?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  try {
    await AuditLogModel.create({
      timestamp: new Date(),
      actor: entry.actor ?? "User",
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? "",
      outcome: entry.outcome,
      metadata: (redactSensitiveData(entry.metadata ?? {}) as Record<string, unknown>) ?? {},
      ipAddress: entry.ipAddress ?? "",
    });
  } catch {
    // Non-blocking audit trail fallback
  }
}
