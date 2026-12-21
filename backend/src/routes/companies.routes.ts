import { Router, type NextFunction, type Request, type Response } from "express";
import {
  createAndResearchCompanyInputSchema,
  researchCompanyInputSchema,
} from "@careerpilot/shared";
import {
  createOrResearchCompany,
  runCompanyResearch,
  toCompanyDto,
} from "../agents/research/companyResearchAgent.js";
import { validateRequest } from "../middleware/validate.js";
import { CompanyModel } from "../models/Company.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const companiesRouter = Router();

companiesRouter.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const filter: Record<string, unknown> = { userId: owner._id };
    if (typeof req.query.status === "string" && req.query.status.trim()) {
      filter.verificationStatus = req.query.status.trim();
    }
    if (typeof req.query.search === "string" && req.query.search.trim()) {
      const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.companyName = new RegExp(escaped, "i");
    }

    const docs = await CompanyModel.find(filter).sort({ updatedAt: -1 });
    return sendSuccess(res, docs.map(toCompanyDto));
  } catch (err) {
    next(err);
  }
});

companiesRouter.post(
  "/",
  validateRequest({ body: createAndResearchCompanyInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const company = await createOrResearchCompany(owner._id, req.body);
      return sendSuccess(res, company, 201);
    } catch (err) {
      next(err);
    }
  },
);

companiesRouter.post(
  "/:id/research",
  validateRequest({ body: researchCompanyInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const idParam = typeof req.params.id === "string" ? req.params.id : "";
      const company = await runCompanyResearch(owner._id, idParam, req.body);
      return sendSuccess(res, company);
    } catch (err) {
      next(err);
    }
  },
);

companiesRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const idParam = typeof req.params.id === "string" ? req.params.id : "";
    const isObjectId = /^[0-9a-fA-F]{24}$/.test(idParam);
    const company = await CompanyModel.findOne(
      isObjectId ? { _id: idParam } : { internalCompanyId: idParam },
    );
    if (!company) {
      throw new AppError(404, "COMPANY_NOT_FOUND", "Company record not found.");
    }
    if (String(company.userId) !== String(owner._id)) {
      throw new AppError(
        403,
        "FORBIDDEN_COMPANY_ACCESS",
        "You do not have access to this company.",
      );
    }
    await CompanyModel.deleteOne({ _id: company._id });
    return sendSuccess(res, { deletedId: String(company._id) });
  } catch (err) {
    next(err);
  }
});
