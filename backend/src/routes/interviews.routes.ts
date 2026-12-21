import { Router, type NextFunction, type Request, type Response } from "express";
import { createInterviewInputSchema, updateInterviewInputSchema } from "@careerpilot/shared";
import {
  createInterviewRecord,
  deleteInterviewRecord,
  updateInterviewRecord,
} from "../agents/followup/interviewFollowUpAgent.js";
import { validateRequest } from "../middleware/validate.js";
import { InterviewModel, toInterviewDto } from "../models/Interview.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const interviewsRouter = Router();

interviewsRouter.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const docs = await InterviewModel.find({ userId: owner._id }).sort({
      interviewDate: 1,
      createdAt: -1,
    });
    return sendSuccess(res, docs.map(toInterviewDto));
  } catch (err) {
    next(err);
  }
});

interviewsRouter.post(
  "/",
  validateRequest({ body: createInterviewInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const created = await createInterviewRecord(owner._id, req.body);
      return sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  },
);

interviewsRouter.patch(
  "/:id",
  validateRequest({ body: updateInterviewInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const updated = await updateInterviewRecord(owner._id, id, req.body);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

interviewsRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const result = await deleteInterviewRecord(owner._id, id);
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
});
