import { Router, type NextFunction, type Request, type Response } from "express";
import {
  createRecruiterContactInputSchema,
  verifyRecruiterContactInputSchema,
} from "@careerpilot/shared";
import {
  toRecruiterContactDto,
  upsertRecruiterContact,
  verifyRecruiterContact,
} from "../agents/research/recruiterContactAgent.js";
import { validateRequest } from "../middleware/validate.js";
import { RecruiterContactModel } from "../models/RecruiterContact.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const contactsRouter = Router();

contactsRouter.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const filter: Record<string, unknown> = { userId: owner._id };
    if (typeof req.query.status === "string" && req.query.status.trim()) {
      filter.verificationStatus = req.query.status.trim();
    }
    if (typeof req.query.companyId === "string" && req.query.companyId.trim()) {
      filter.companyId = req.query.companyId.trim();
    }
    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(escaped, "i");
      filter.$or = [
        { recruiterName: pattern },
        { companyName: pattern },
        { officialRecruitmentEmail: pattern },
      ];
    }

    const docs = await RecruiterContactModel.find(filter).sort({ updatedAt: -1 });
    return sendSuccess(res, docs.map(toRecruiterContactDto));
  } catch (err) {
    next(err);
  }
});

contactsRouter.post(
  "/",
  validateRequest({ body: createRecruiterContactInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const result = await upsertRecruiterContact(owner._id, req.body);
      return sendSuccess(res, result, result.outcome === "created" ? 201 : 200);
    } catch (err) {
      next(err);
    }
  },
);

contactsRouter.patch(
  "/:id/verify",
  validateRequest({ body: verifyRecruiterContactInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const idParam = typeof req.params.id === "string" ? req.params.id : "";
      const updated = await verifyRecruiterContact(owner._id, idParam, req.body);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

contactsRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const idParam = typeof req.params.id === "string" ? req.params.id : "";
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(idParam);
    const contact = await RecruiterContactModel.findOne(
      isObjectId ? { _id: idParam } : { internalContactId: idParam },
    );
    if (!contact) {
      throw new AppError(404, "CONTACT_NOT_FOUND", "Recruiter contact record not found.");
    }
    if (String(contact.userId) !== String(owner._id)) {
      throw new AppError(
        403,
        "FORBIDDEN_CONTACT_ACCESS",
        "You do not have access to this contact.",
      );
    }
    await RecruiterContactModel.deleteOne({ _id: contact._id });
    return sendSuccess(res, { deletedId: String(contact._id) });
  } catch (err) {
    next(err);
  }
});
