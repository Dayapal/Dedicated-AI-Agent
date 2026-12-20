import { Router, type NextFunction, type Request, type Response } from "express";
import {
  connectSpreadsheetInputSchema,
  resolveSheetConflictInputSchema,
} from "@careerpilot/shared";
import {
  connectExistingSpreadsheet,
  createTrackerSpreadsheet,
  getSheetsSyncStatus,
  listSheetsConflicts,
  resolveSheetsConflict,
  synchronizeJobsWithSheets,
} from "../integrations/google/sheetsSyncService.js";
import { validateRequest } from "../middleware/validate.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const sheetsRouter = Router();

sheetsRouter.get("/status", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const status = await getSheetsSyncStatus(owner._id);
    return sendSuccess(res, status);
  } catch (err) {
    next(err);
  }
});

sheetsRouter.post("/create", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const created = await createTrackerSpreadsheet(owner._id);
    return sendSuccess(res, created, 201);
  } catch (err) {
    next(err);
  }
});

sheetsRouter.post(
  "/connect",
  validateRequest({ body: connectSpreadsheetInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const connected = await connectExistingSpreadsheet(owner._id, req.body.spreadsheetId);
      return sendSuccess(res, connected);
    } catch (err) {
      next(err);
    }
  },
);

sheetsRouter.post("/sync-now", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const result = await synchronizeJobsWithSheets(owner._id);
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
});

sheetsRouter.get("/conflicts", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const conflicts = await listSheetsConflicts(owner._id);
    return sendSuccess(res, conflicts);
  } catch (err) {
    next(err);
  }
});

sheetsRouter.post(
  "/conflicts/:id/resolve",
  validateRequest({ body: resolveSheetConflictInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const conflictId = typeof req.params.id === "string" ? req.params.id : "";
      const result = await resolveSheetsConflict(owner._id, conflictId, req.body.resolution);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
);
