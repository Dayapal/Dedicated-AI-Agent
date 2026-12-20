import type { NextFunction, Request, Response } from "express";
import { preferencesInputSchema, type PreferencesInput } from "@careerpilot/shared";
import { recordAuditLog } from "../models/AuditLog.js";
import { PreferencesModel } from "../models/Preferences.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";

export type BackendPermissionKey = keyof PreferencesInput["permissions"];

export function requireNotEmergencyStopped() {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      if (owner.emergencyStopActive) {
        await recordAuditLog({
          actor: "User",
          action: "EMERGENCY_STOP_BLOCKED_ACTION",
          resourceType: "system",
          resourceId: req.originalUrl,
          outcome: "Blocked",
          ipAddress: req.ip ?? "",
        });
        throw new AppError(
          423,
          "EMERGENCY_STOP_ACTIVE",
          "Emergency Stop is active. Resume system operations before running browser or automated actions.",
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermission(permissionKey: BackendPermissionKey) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      if (owner.emergencyStopActive) {
        await recordAuditLog({
          actor: "User",
          action: "EMERGENCY_STOP_BLOCKED_ACTION",
          resourceType: "permission",
          resourceId: permissionKey,
          outcome: "Blocked",
          ipAddress: req.ip ?? "",
        });
        throw new AppError(
          423,
          "EMERGENCY_STOP_ACTIVE",
          "Emergency Stop is active. Resume system operations first.",
        );
      }

      const prefs = await PreferencesModel.findOne({ userId: owner._id }).lean();
      const permissions = prefs?.permissions ?? preferencesInputSchema.parse({}).permissions;

      if (!permissions[permissionKey]) {
        await recordAuditLog({
          actor: "User",
          action: "BACKEND_PERMISSION_DENIED",
          resourceType: "permission",
          resourceId: permissionKey,
          outcome: "Blocked",
          metadata: { path: req.originalUrl, method: req.method },
          ipAddress: req.ip ?? "",
        });
        throw new AppError(
          403,
          "PERMISSION_DENIED",
          `Permission "${permissionKey}" is disabled. Enable it in Agent Permissions if authorized.`,
        );
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
