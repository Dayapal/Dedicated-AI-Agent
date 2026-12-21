import { Router, type NextFunction, type Request, type Response } from "express";
import type { AuditLogDto } from "@careerpilot/shared";
import { AuditLogModel } from "../models/AuditLog.js";
import { sendSuccess } from "../utils/apiResponse.js";
import { redactSensitiveData } from "../utils/logger.js";

export const logsRouter = Router();

logsRouter.get("/audit", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 100;
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 250) : 100;

    const filter: Record<string, unknown> = {};
    if (
      typeof req.query.outcome === "string" &&
      ["Allowed", "Blocked", "Success", "Error"].includes(req.query.outcome)
    ) {
      filter.outcome = req.query.outcome;
    }
    if (typeof req.query.action === "string" && req.query.action.trim().length > 0) {
      filter.action = req.query.action.trim();
    }

    const docs = await AuditLogModel.find(filter).sort({ timestamp: -1 }).limit(limit).lean();
    const payload: AuditLogDto[] = docs.map((doc) => ({
      _id: String(doc._id),
      timestamp: doc.timestamp.toISOString(),
      actor: doc.actor,
      action: doc.action,
      resourceType: doc.resourceType,
      resourceId: doc.resourceId ?? "",
      outcome: doc.outcome,
      metadata: (redactSensitiveData(doc.metadata ?? {}) as Record<string, unknown>) ?? {},
    }));

    return sendSuccess(res, payload);
  } catch (err) {
    next(err);
  }
});
