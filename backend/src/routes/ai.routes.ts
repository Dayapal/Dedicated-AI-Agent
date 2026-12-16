import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { aiService } from "../integrations/ai/aiExecutor.js";
import {
  defaultAiToolRegistry,
  runReadOnlyCandidateAssistant,
} from "../integrations/ai/tools/candidateReadTools.js";
import { getRecentAiExecutions } from "../integrations/ai/usageTracker.js";
import { aiRateLimiter } from "../middleware/security.js";
import { validateRequest } from "../middleware/validate.js";
import { sendSuccess } from "../utils/apiResponse.js";

const toolQuerySchema = z.object({
  question: z.string().trim().min(3).max(500),
});

export const aiRouter = Router();

aiRouter.get("/status", (_req: Request, res: Response) => {
  return sendSuccess(res, aiService.getStatus());
});

aiRouter.get("/tools", (_req: Request, res: Response) => {
  return sendSuccess(res, defaultAiToolRegistry.listDescriptors());
});

aiRouter.get("/usage", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const records = await getRecentAiExecutions(25);
    return sendSuccess(res, records);
  } catch (err) {
    next(err);
  }
});

aiRouter.post(
  "/tools/query",
  aiRateLimiter,
  validateRequest({ body: toolQuerySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await runReadOnlyCandidateAssistant(req.body.question);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
);
