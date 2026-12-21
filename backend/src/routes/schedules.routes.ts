import { Router, type NextFunction, type Request, type Response } from "express";
import { scheduleTaskKeySchema, updateSchedulesInputSchema } from "@careerpilot/shared";
import {
  executeScheduledTask,
  getSchedulerOverview,
  setSchedulePausedState,
  updateSchedules,
} from "../integrations/scheduler/schedulerService.js";
import { requireNotEmergencyStopped } from "../middleware/requirePermission.js";
import { validateRequest } from "../middleware/validate.js";
import { ScheduledJobModel } from "../models/ScheduledJob.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const schedulesRouter = Router();

schedulesRouter.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const overview = await getSchedulerOverview(owner._id);
    return sendSuccess(res, overview);
  } catch (err) {
    next(err);
  }
});

schedulesRouter.put(
  "/",
  validateRequest({ body: updateSchedulesInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const updated = await updateSchedules(owner._id, req.body);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

schedulesRouter.post("/:id/pause", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const updated = await setSchedulePausedState(owner._id, id, true);
    return sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

schedulesRouter.post("/:id/resume", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const updated = await setSchedulePausedState(owner._id, id, false);
    return sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
});

schedulesRouter.post(
  "/:id/trigger",
  requireNotEmergencyStopped(),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const parsedKey = scheduleTaskKeySchema.safeParse(id);
      let taskKey = parsedKey.success ? parsedKey.data : null;

      if (!taskKey && /^[a-fA-F0-9]{24}$/.test(id)) {
        const doc = await ScheduledJobModel.findOne({ _id: id, userId: owner._id }).lean();
        if (doc) taskKey = doc.taskKey;
      }

      if (!taskKey) {
        throw new AppError(404, "SCHEDULE_NOT_FOUND", `Schedule "${id}" not found.`);
      }

      const result = await executeScheduledTask(owner._id, taskKey, { manualTrigger: true });
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
);
