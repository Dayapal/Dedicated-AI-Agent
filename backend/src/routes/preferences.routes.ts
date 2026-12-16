import { Router, type NextFunction, type Request, type Response } from "express";
import { preferencesInputSchema, type PreferencesDto } from "@careerpilot/shared";
import { getOrCreateLocalOwner } from "../models/User.js";
import { PreferencesModel, type PreferencesDocument } from "../models/Preferences.js";
import { validateRequest } from "../middleware/validate.js";
import { sendSuccess } from "../utils/apiResponse.js";

function toPreferencesDto(doc: PreferencesDocument): PreferencesDto {
  return {
    _id: String(doc._id),
    preferredRoles: doc.preferredRoles,
    preferredIndustries: doc.preferredIndustries,
    preferredLocations: doc.preferredLocations,
    workModes: doc.workModes,
    relocationWilling: doc.relocationWilling,
    employmentTypes: doc.employmentTypes,
    preferredCompanies: doc.preferredCompanies,
    excludedCompanies: doc.excludedCompanies,
    minimumMatchingScore: doc.minimumMatchingScore,
    maxJobsDaily: doc.maxJobsDaily,
    matchingWeights: doc.matchingWeights,
    permissions: doc.permissions,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export const preferencesRouter = Router();

preferencesRouter.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    let prefs = await PreferencesModel.findOne({ userId: owner._id });
    if (!prefs) {
      const defaults = preferencesInputSchema.parse({});
      prefs = await PreferencesModel.create({ userId: owner._id, ...defaults });
    }
    return sendSuccess(res, toPreferencesDto(prefs));
  } catch (err) {
    next(err);
  }
});

preferencesRouter.put(
  "/",
  validateRequest({ body: preferencesInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const updated = await PreferencesModel.findOneAndUpdate(
        { userId: owner._id },
        {
          $set: {
            ...req.body,
            userId: owner._id,
          },
        },
        { upsert: true, new: true, runValidators: true },
      );

      return sendSuccess(res, toPreferencesDto(updated));
    } catch (err) {
      next(err);
    }
  },
);
