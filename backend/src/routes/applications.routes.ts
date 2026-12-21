import { enforceAutoStopForTerminalApplications } from "../agents/followup/interviewFollowUpAgent.js";
import { Router, type NextFunction, type Request, type Response } from "express";
import {
  applicationQueueStatusSchema,
  approveApplicationInputSchema,
  clarifyApplicationInputSchema,
  confirmSubmittedApplicationInputSchema,
  prepareApplicationInputSchema,
  updateApplicationInputSchema,
} from "@careerpilot/shared";
import { z } from "zod";
import {
  approveApplicationPackage,
  clarifyApplicationAnswers,
  confirmApplicationSubmitted,
  findOwnedApplication,
  prepareApplicationPackage,
  toApplicationDto,
  updateApplicationPackage,
} from "../agents/preparation/applicationPrepAgent.js";
import { requirePermission } from "../middleware/requirePermission.js";
import { validateRequest } from "../middleware/validate.js";
import { ApplicationModel } from "../models/Application.js";
import { ApprovalModel, type ApprovalDocument } from "../models/Approval.js";
import { JobModel, type JobDocument } from "../models/Job.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { sendSuccess } from "../utils/apiResponse.js";

const listApplicationsQuerySchema = z.object({
  status: applicationQueueStatusSchema.optional(),
  jobId: z.string().trim().optional(),
});

export const applicationsRouter = Router();

applicationsRouter.get(
  "/",
  validateRequest({ query: listApplicationsQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const query = listApplicationsQuerySchema.parse(req.query);
      const filter: Record<string, unknown> = { userId: owner._id };
      if (query.status) filter.applicationStatus = query.status;
      if (query.jobId) filter.jobId = query.jobId;

      const docs = await ApplicationModel.find(filter).sort({ createdAt: -1 });
      const jobIds = docs.map((d) => d.jobId);
      const approvalIds = docs
        .map((d) => d.approvalId)
        .filter((id): id is NonNullable<typeof id> => Boolean(id));

      const [jobs, approvals] = await Promise.all([
        jobIds.length > 0 ? JobModel.find({ _id: { $in: jobIds } }) : [],
        approvalIds.length > 0 ? ApprovalModel.find({ _id: { $in: approvalIds } }) : [],
      ]);

      const jobMap = new Map<string, JobDocument>(jobs.map((j) => [String(j._id), j]));
      const approvalMap = new Map<string, ApprovalDocument>(
        approvals.map((a) => [String(a._id), a]),
      );

      return sendSuccess(
        res,
        docs.map((doc) =>
          toApplicationDto(
            doc,
            jobMap.get(String(doc.jobId)) ?? null,
            doc.approvalId ? (approvalMap.get(String(doc.approvalId)) ?? null) : null,
          ),
        ),
      );
    } catch (err) {
      next(err);
    }
  },
);

applicationsRouter.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const doc = await findOwnedApplication(owner._id, id);
    const [job, approval] = await Promise.all([
      JobModel.findById(doc.jobId),
      doc.approvalId ? ApprovalModel.findById(doc.approvalId) : null,
    ]);
    return sendSuccess(res, toApplicationDto(doc, job, approval));
  } catch (err) {
    next(err);
  }
});

applicationsRouter.post(
  "/prepare/:jobId",
  requirePermission("prepareApplication"),
  validateRequest({ body: prepareApplicationInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const jobId = typeof req.params.jobId === "string" ? req.params.jobId : "";
      const body = prepareApplicationInputSchema.parse(req.body ?? {});
      const prepared = await prepareApplicationPackage(owner._id, jobId, body);
      return sendSuccess(res, prepared, 201);
    } catch (err) {
      next(err);
    }
  },
);

applicationsRouter.patch(
  "/:id",
  validateRequest({ body: updateApplicationInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const updated = await updateApplicationPackage(owner._id, id, req.body);
      if (updated.applicationStatus === "Rejected" || updated.applicationStatus === "Withdrawn") {
        await enforceAutoStopForTerminalApplications(owner._id);
      }
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

applicationsRouter.patch(
  "/:id/clarify",
  validateRequest({ body: clarifyApplicationInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const updated = await clarifyApplicationAnswers(owner._id, id, req.body);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);

applicationsRouter.post(
  "/:id/approve",
  validateRequest({ body: approveApplicationInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const body = approveApplicationInputSchema.parse(req.body ?? {});
      const approved = await approveApplicationPackage(owner._id, id, body);
      return sendSuccess(res, approved);
    } catch (err) {
      next(err);
    }
  },
);

applicationsRouter.post(
  "/:id/confirm-submitted",
  validateRequest({ body: confirmSubmittedApplicationInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const body = confirmSubmittedApplicationInputSchema.parse(req.body ?? {});
      const confirmed = await confirmApplicationSubmitted(owner._id, id, body);
      return sendSuccess(res, confirmed);
    } catch (err) {
      next(err);
    }
  },
);

applicationsRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const doc = await findOwnedApplication(owner._id, id);
    await ApplicationModel.deleteOne({ _id: doc._id });
    return sendSuccess(res, { deletedId: String(doc._id) });
  } catch (err) {
    next(err);
  }
});
