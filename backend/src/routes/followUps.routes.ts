import { Router, type NextFunction, type Request, type Response } from "express";
import {
  createFollowUpInputSchema,
  generateFollowUpDraftInputSchema,
  updateFollowUpInputSchema,
} from "@careerpilot/shared";
import {
  createFollowUpRecord,
  deleteFollowUpRecord,
  generateFollowUpDraft,
  refreshDueFollowUps,
  updateFollowUpRecord,
} from "../agents/followup/interviewFollowUpAgent.js";
import { validateRequest } from "../middleware/validate.js";
import { FollowUpModel, toFollowUpDto } from "../models/FollowUp.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const followUpsRouter = Router();

followUpsRouter.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    await refreshDueFollowUps(owner._id);
    const docs = await FollowUpModel.find({ userId: owner._id }).sort({
      nextFollowUpDate: 1,
      createdAt: -1,
    });
    return sendSuccess(res, docs.map(toFollowUpDto));
  } catch (err) {
    next(err);
  }
});

followUpsRouter.post(
  "/",
  validateRequest({ body: createFollowUpInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const created = await createFollowUpRecord(owner._id, req.body);
      return sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  },
);

followUpsRouter.post(
  "/:id/generate-draft",
  validateRequest({ body: generateFollowUpDraftInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const body = generateFollowUpDraftInputSchema.parse(req.body ?? {});
      const updated = await generateFollowUpDraft(owner._id, id, body);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

followUpsRouter.patch(
  "/:id",
  validateRequest({ body: updateFollowUpInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const updated = await updateFollowUpRecord(owner._id, id, req.body);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

followUpsRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const result = await deleteFollowUpRecord(owner._id, id);
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
});
