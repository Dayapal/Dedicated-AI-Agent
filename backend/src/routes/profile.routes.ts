import { Router, type NextFunction, type Request, type Response } from "express";
import { candidateProfileInputSchema, type CandidateProfileDto } from "@careerpilot/shared";
import { getOrCreateLocalOwner } from "../models/User.js";
import {
  CandidateProfileModel,
  type CandidateProfileDocument,
} from "../models/CandidateProfile.js";
import { validateRequest } from "../middleware/validate.js";
import { sendSuccess } from "../utils/apiResponse.js";

function toProfileDto(doc: CandidateProfileDocument): CandidateProfileDto {
  return {
    _id: String(doc._id),
    fullName: doc.fullName,
    email: doc.email,
    mobileNumber: doc.mobileNumber,
    currentLocation: doc.currentLocation,
    totalProfessionalExperienceYears: doc.totalProfessionalExperienceYears,
    skills: doc.skills,
    currentCtc: doc.currentCtc,
    expectedCtc: doc.expectedCtc,
    noticePeriodDays: doc.noticePeriodDays,
    availability: doc.availability,
    portfolioUrl: doc.portfolioUrl,
    linkedinUrl: doc.linkedinUrl,
    githubUrl: doc.githubUrl,
    workAuthorization: doc.workAuthorization,
    verifiedAt: doc.verifiedAt ? doc.verifiedAt.toISOString() : null,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export const profileRouter = Router();

profileRouter.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const profile = await CandidateProfileModel.findOne({ userId: owner._id });
    return sendSuccess(res, profile ? toProfileDto(profile) : null);
  } catch (err) {
    next(err);
  }
});

profileRouter.put(
  "/",
  validateRequest({ body: candidateProfileInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const updated = await CandidateProfileModel.findOneAndUpdate(
        { userId: owner._id },
        {
          $set: {
            ...req.body,
            userId: owner._id,
            verifiedAt: new Date(),
          },
        },
        { upsert: true, new: true, runValidators: true },
      );

      return sendSuccess(res, toProfileDto(updated));
    } catch (err) {
      next(err);
    }
  },
);
