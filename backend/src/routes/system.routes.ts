import { Router, type NextFunction, type Request, type Response } from "express";
import { getDatabaseHealth } from "../config/db.js";
import {
  DASHBOARD_MODULES,
  type EmergencyStatusDto,
  type SystemOverviewData,
} from "@careerpilot/shared";
import {
  closeAllActiveBrowserContexts,
  getActiveBrowserContextCount,
} from "../integrations/browser/browserSessionManager.js";
import { recordAuditLog } from "../models/AuditLog.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const systemRouter = Router();

systemRouter.get("/overview", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    let emergencyStopActive = false;
    if (getDatabaseHealth().status === "connected") {
      const owner = await getOrCreateLocalOwner();
      emergencyStopActive = owner.emergencyStopActive;
    }

    const payload: SystemOverviewData = {
      currentPhase: 14,
      operatingMode: "Review Mode",
      emergencyStopSupported: true,
      emergencyStopActive,
      modules: DASHBOARD_MODULES,
    };

    return sendSuccess(res, payload);
  } catch (err) {
    next(err);
  }
});

systemRouter.get("/emergency-status", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const payload: EmergencyStatusDto = {
      emergencyStopActive: owner.emergencyStopActive,
      activeBrowserContexts: getActiveBrowserContextCount(),
      updatedAt: owner.updatedAt.toISOString(),
    };
    return sendSuccess(res, payload);
  } catch (err) {
    next(err);
  }
});

systemRouter.post("/emergency-stop", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    owner.emergencyStopActive = true;
    await owner.save();

    const closedContextsCount = await closeAllActiveBrowserContexts(owner._id, "EMERGENCY_STOP");

    await recordAuditLog({
      actor: "User",
      action: "EMERGENCY_STOP_TRIGGERED",
      resourceType: "system",
      resourceId: String(owner._id),
      outcome: "Allowed",
      metadata: { closedContextsCount },
      ipAddress: req.ip ?? "",
    });

    const payload: EmergencyStatusDto = {
      emergencyStopActive: true,
      activeBrowserContexts: getActiveBrowserContextCount(),
      closedContextsCount,
      updatedAt: owner.updatedAt.toISOString(),
    };
    return sendSuccess(res, payload);
  } catch (err) {
    next(err);
  }
});

systemRouter.post("/emergency-resume", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    owner.emergencyStopActive = false;
    await owner.save();

    await recordAuditLog({
      actor: "User",
      action: "EMERGENCY_STOP_RESUMED",
      resourceType: "system",
      resourceId: String(owner._id),
      outcome: "Allowed",
      ipAddress: req.ip ?? "",
    });

    const payload: EmergencyStatusDto = {
      emergencyStopActive: false,
      activeBrowserContexts: getActiveBrowserContextCount(),
      updatedAt: owner.updatedAt.toISOString(),
    };
    return sendSuccess(res, payload);
  } catch (err) {
    next(err);
  }
});
