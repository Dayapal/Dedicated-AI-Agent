import { Router, type NextFunction, type Request, type Response } from "express";
import { decideApprovalInputSchema, orchestratorRunInputSchema } from "@careerpilot/shared";
import mongoose from "mongoose";
import {
  decideApprovalRecord,
  runOrchestratorPipeline,
  toApprovalDto,
} from "../agents/orchestrator/orchestratorService.js";
import { requireNotEmergencyStopped } from "../middleware/requirePermission.js";
import { validateRequest } from "../middleware/validate.js";
import { AgentRunModel, toAgentRunDto } from "../models/AgentRun.js";
import { ApprovalModel } from "../models/Approval.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const agentsRouter = Router();

agentsRouter.post(
  "/run",
  requireNotEmergencyStopped(),
  validateRequest({ body: orchestratorRunInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const input = orchestratorRunInputSchema.parse(req.body ?? {});
      const runDto = await runOrchestratorPipeline(owner._id, input);
      return sendSuccess(res, runDto, 201);
    } catch (err) {
      next(err);
    }
  },
);

agentsRouter.get("/runs", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 50;
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;

    const runs = await AgentRunModel.find({ userId: owner._id })
      .sort({ startTime: -1 })
      .limit(limit);
    return sendSuccess(res, runs.map(toAgentRunDto));
  } catch (err) {
    next(err);
  }
});

agentsRouter.get("/runs/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const id = typeof req.params.id === "string" ? req.params.id : "";
    const query = mongoose.Types.ObjectId.isValid(id)
      ? { _id: id, userId: owner._id }
      : { executionId: id, userId: owner._id };

    const run = await AgentRunModel.findOne(query);
    if (!run) {
      throw new AppError(404, "AGENT_RUN_NOT_FOUND", `Agent execution "${id}" not found.`);
    }
    return sendSuccess(res, toAgentRunDto(run));
  } catch (err) {
    next(err);
  }
});

agentsRouter.get("/approvals", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const approvals = await ApprovalModel.find({ userId: owner._id })
      .sort({ requestedAt: -1 })
      .limit(100);
    return sendSuccess(res, approvals.map(toApprovalDto));
  } catch (err) {
    next(err);
  }
});

agentsRouter.post(
  "/approvals/:id/decide",
  validateRequest({ body: decideApprovalInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const id = typeof req.params.id === "string" ? req.params.id : "";
      const updated = await decideApprovalRecord(owner._id, id, req.body);
      return sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  },
);
