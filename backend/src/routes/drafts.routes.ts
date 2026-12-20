import { Router, type NextFunction, type Request, type Response } from "express";
import {
  generateGmailDraftInputSchema,
  generateWhatsappDraftInputSchema,
  updateDraftStatusInputSchema,
} from "@careerpilot/shared";
import { generateWhatsappDraftForJob } from "../agents/outreach/whatsappDraftAgent.js";
import {
  generateGmailDraftForJob,
  pushExistingDraftToGmail,
  toCommunicationDraftDto,
  updateDraftStatusByUser,
} from "../integrations/google/gmailDraftAgent.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { validateRequest } from "../middleware/validate.js";
import { CommunicationDraftModel } from "../models/CommunicationDraft.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const draftsRouter = Router();

draftsRouter.get("/gmail", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const docs = await CommunicationDraftModel.find({
      userId: owner._id,
      channel: "gmail",
    }).sort({ createdAt: -1 });
    return sendSuccess(res, docs.map(toCommunicationDraftDto));
  } catch (err) {
    next(err);
  }
});

draftsRouter.post(
  "/gmail/generate/:jobId",
  requirePermission("createGmailDraft"),
  validateRequest({ body: generateGmailDraftInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const jobId = typeof req.params.jobId === "string" ? req.params.jobId : "";
      const body = generateGmailDraftInputSchema.parse(req.body ?? {});
      const draft = await generateGmailDraftForJob(owner._id, jobId, body);
      return sendSuccess(res, draft, 201);
    } catch (err) {
      next(err);
    }
  },
);

draftsRouter.post(
  "/gmail/:id/create-remote",
  requirePermission("createGmailDraft"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const updated = await pushExistingDraftToGmail(owner._id, id);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

draftsRouter.get("/whatsapp", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const docs = await CommunicationDraftModel.find({
      userId: owner._id,
      channel: "whatsapp",
    }).sort({ createdAt: -1 });
    return sendSuccess(res, docs.map(toCommunicationDraftDto));
  } catch (err) {
    next(err);
  }
});

draftsRouter.post(
  "/whatsapp/generate/:jobId",
  requirePermission("createWhatsappDraft"),
  validateRequest({ body: generateWhatsappDraftInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const jobId = typeof req.params.jobId === "string" ? req.params.jobId : "";
      const body = generateWhatsappDraftInputSchema.parse(req.body ?? {});
      const draft = await generateWhatsappDraftForJob(owner._id, jobId, body);
      return sendSuccess(res, draft, 201);
    } catch (err) {
      next(err);
    }
  },
);

draftsRouter.patch(
  "/:id/status",
  validateRequest({ body: updateDraftStatusInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const updated = await updateDraftStatusByUser(owner._id, id, req.body);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

draftsRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const isObjectId = /^[a-fA-F0-9]{24}$/.test(id);
    const deleted = await CommunicationDraftModel.findOneAndDelete(
      isObjectId ? { _id: id, userId: owner._id } : { internalDraftId: id, userId: owner._id },
    );
    if (!deleted) {
      throw new AppError(404, "DRAFT_NOT_FOUND", "Draft record not found.");
    }
    return sendSuccess(res, { deletedId: String(deleted._id) });
  } catch (err) {
    next(err);
  }
});
