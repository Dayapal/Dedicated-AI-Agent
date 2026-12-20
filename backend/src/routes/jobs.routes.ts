import { Router, type NextFunction, type Request, type Response } from "express";
import mongoose from "mongoose";
import {
  jobAlertImportSchema,
  jobDiscoverInputSchema,
  jobListQuerySchema,
  manualJobImportSchema,
  updateJobSchema,
} from "@careerpilot/shared";
import {
  discoverJobsFromSources,
  importJobAlert,
  importManualJob,
  toJobDto,
  verifyJobAvailabilityById,
} from "../agents/discovery/jobDiscoveryService.js";
import { toJobMatchSummary } from "../agents/matching/jobMatchingAgent.js";
import { validateRequest } from "../middleware/validate.js";
import { JobModel } from "../models/Job.js";
import { JobMatchModel, type JobMatchDocument } from "../models/JobMatch.js";
import { ResumeModel } from "../models/Resume.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function findOwnedJob(idOrInternalId: string, userId: mongoose.Types.ObjectId) {
  const isObjectId = mongoose.Types.ObjectId.isValid(idOrInternalId);
  const job = await JobModel.findOne(
    isObjectId ? { _id: idOrInternalId } : { internalJobId: idOrInternalId },
  );
  if (!job) {
    throw new AppError(404, "JOB_NOT_FOUND", "Job record not found.");
  }
  if (String(job.userId) !== String(userId)) {
    throw new AppError(403, "FORBIDDEN_JOB_ACCESS", "You do not have access to this job.");
  }
  return job;
}

export const jobsRouter = Router();

jobsRouter.get(
  "/",
  validateRequest({ query: jobListQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const query = jobListQuerySchema.parse(req.query);

      const filter: Record<string, unknown> = { userId: owner._id };
      if (query.source) filter.jobSource = query.source;
      if (query.status) filter.applicationStatus = query.status;
      if (query.availability) filter.jobAvailability = query.availability;
      if (query.workMode) filter.workMode = query.workMode;
      if (query.priority) filter.priority = query.priority;
      if (query.minMatchScore !== undefined || query.classification) {
        const activeResume = await ResumeModel.findOne({
          userId: owner._id,
          isActiveApproved: true,
          verificationStatus: "Approved",
        })
          .select("_id")
          .lean();
        const matchFilter: Record<string, unknown> = { userId: owner._id };
        if (activeResume) matchFilter.resumeId = activeResume._id;
        if (query.minMatchScore !== undefined) {
          matchFilter.overallScore = { $gte: query.minMatchScore };
        }
        if (query.classification) {
          matchFilter.classification = query.classification;
        }
        const matchedDocs = await JobMatchModel.find(matchFilter).select("jobId").lean();
        filter._id = { $in: matchedDocs.map((m) => m.jobId) };
      }
      if (query.search) {
        const pattern = new RegExp(escapeRegex(query.search), "i");
        filter.$or = [
          { jobTitle: pattern },
          { companyName: pattern },
          { jobLocation: pattern },
          { internalJobId: pattern },
          { requiredSkills: pattern },
        ];
      }

      const skip = (query.page - 1) * query.limit;
      const [docs, total, activeResume] = await Promise.all([
        JobModel.find(filter)
          .sort({ dateDiscovered: -1, createdAt: -1 })
          .skip(skip)
          .limit(query.limit),
        JobModel.countDocuments(filter),
        ResumeModel.findOne({
          userId: owner._id,
          isActiveApproved: true,
          verificationStatus: "Approved",
        })
          .select("_id")
          .lean(),
      ]);

      const jobIds = docs.map((d) => d._id);
      const jobMatches =
        jobIds.length > 0
          ? await JobMatchModel.find({
              userId: owner._id,
              jobId: { $in: jobIds },
            }).sort({ evaluatedAt: -1 })
          : [];

      const matchByJobId = new Map<string, JobMatchDocument>();
      for (const m of jobMatches) {
        const key = String(m.jobId);
        if (activeResume && String(m.resumeId) === String(activeResume._id)) {
          matchByJobId.set(key, m);
        } else if (!matchByJobId.has(key)) {
          matchByJobId.set(key, m);
        }
      }

      return sendSuccess(
        res,
        docs.map((doc) => {
          const match = matchByJobId.get(String(doc._id));
          return toJobDto(doc, match ? toJobMatchSummary(match) : null);
        }),
        200,
        {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.limit)),
        },
      );
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const idParam = typeof req.params.id === "string" ? req.params.id : "";
    const job = await findOwnedJob(idParam, owner._id);
    const activeResume = await ResumeModel.findOne({
      userId: owner._id,
      isActiveApproved: true,
      verificationStatus: "Approved",
    })
      .select("_id")
      .lean();
    const match =
      (activeResume
        ? await JobMatchModel.findOne({
            userId: owner._id,
            jobId: job._id,
            resumeId: activeResume._id,
          })
        : null) ??
      (await JobMatchModel.findOne({ userId: owner._id, jobId: job._id }).sort({
        evaluatedAt: -1,
      }));
    return sendSuccess(res, toJobDto(job, match ? toJobMatchSummary(match) : null));
  } catch (err) {
    next(err);
  }
});

jobsRouter.post(
  "/import-manual",
  validateRequest({ body: manualJobImportSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const result = await importManualJob(owner._id, req.body);
      return sendSuccess(res, result, result.outcome === "created" ? 201 : 200);
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.post(
  "/import-alert",
  validateRequest({ body: jobAlertImportSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const summary = await importJobAlert(owner._id, req.body);
      return sendSuccess(res, summary, summary.created > 0 ? 201 : 200);
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.post(
  "/discover",
  validateRequest({ body: jobDiscoverInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const summary = await discoverJobsFromSources(owner._id, req.body);
      return sendSuccess(res, summary, summary.created > 0 ? 201 : 200);
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.post(
  "/:id/verify-availability",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const idParam = typeof req.params.id === "string" ? req.params.id : "";
      const result = await verifyJobAvailabilityById(owner._id, idParam);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.patch(
  "/:id",
  validateRequest({ body: updateJobSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const idParam = typeof req.params.id === "string" ? req.params.id : "";
      const job = await findOwnedJob(idParam, owner._id);

      if (req.body.priority !== undefined) job.priority = req.body.priority;
      if (req.body.applicationStatus !== undefined) {
        job.applicationStatus = req.body.applicationStatus;
      }
      if (req.body.jobAvailability !== undefined) {
        job.jobAvailability = req.body.jobAvailability;
        job.lastVerifiedAt = new Date();
      }
      if (req.body.notes !== undefined) job.notes = req.body.notes;

      await job.save();
      return sendSuccess(res, toJobDto(job));
    } catch (err) {
      next(err);
    }
  },
);

jobsRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const idParam = typeof req.params.id === "string" ? req.params.id : "";
    const job = await findOwnedJob(idParam, owner._id);
    await JobModel.deleteOne({ _id: job._id });
    await JobMatchModel.deleteMany({ userId: owner._id, jobId: job._id });
    return sendSuccess(res, { deletedId: String(job._id) });
  } catch (err) {
    next(err);
  }
});
