import { Router, type NextFunction, type Request, type Response } from "express";
import {
  evaluateBatchMatchesInputSchema,
  evaluateMatchInputSchema,
  matchClassificationSchema,
} from "@careerpilot/shared";
import { z } from "zod";
import {
  evaluateJobMatch,
  evaluateJobMatchesBatch,
  getJobMatchForJob,
  toJobMatchDto,
} from "../agents/matching/jobMatchingAgent.js";
import { validateRequest } from "../middleware/validate.js";
import { JobMatchModel } from "../models/JobMatch.js";
import { ResumeModel } from "../models/Resume.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { sendSuccess } from "../utils/apiResponse.js";

const listMatchesQuerySchema = z.object({
  classification: matchClassificationSchema.optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  activeResumeOnly: z.coerce.boolean().default(true),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const matchesRouter = Router();

matchesRouter.get(
  "/",
  validateRequest({ query: listMatchesQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const query = listMatchesQuerySchema.parse(req.query);

      const filter: Record<string, unknown> = { userId: owner._id };
      if (query.classification) {
        filter.classification = query.classification;
      }
      if (query.minScore !== undefined) {
        filter.overallScore = { $gte: query.minScore };
      }
      if (query.activeResumeOnly) {
        const activeResume = await ResumeModel.findOne({
          userId: owner._id,
          isActiveApproved: true,
          verificationStatus: "Approved",
        })
          .select("_id")
          .lean();
        if (activeResume) {
          filter.resumeId = activeResume._id;
        }
      }

      const docs = await JobMatchModel.find(filter)
        .sort({ overallScore: -1, evaluatedAt: -1 })
        .limit(query.limit);

      return sendSuccess(res, docs.map(toJobMatchDto));
    } catch (err) {
      next(err);
    }
  },
);

matchesRouter.get("/:jobId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const jobId = typeof req.params.jobId === "string" ? req.params.jobId : "";
    const match = await getJobMatchForJob(owner._id, jobId);
    return sendSuccess(res, match);
  } catch (err) {
    next(err);
  }
});

matchesRouter.post(
  "/evaluate/:jobId",
  validateRequest({ body: evaluateMatchInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const jobId = typeof req.params.jobId === "string" ? req.params.jobId : "";
      const body = evaluateMatchInputSchema.parse(req.body ?? {});
      const match = await evaluateJobMatch(owner._id, jobId, {
        useAiInsights: body.useAiInsights,
      });
      return sendSuccess(res, match);
    } catch (err) {
      next(err);
    }
  },
);

matchesRouter.post(
  "/evaluate-batch",
  validateRequest({ body: evaluateBatchMatchesInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const body = evaluateBatchMatchesInputSchema.parse(req.body ?? {});
      const summary = await evaluateJobMatchesBatch(owner._id, body);
      return sendSuccess(res, summary);
    } catch (err) {
      next(err);
    }
  },
);
