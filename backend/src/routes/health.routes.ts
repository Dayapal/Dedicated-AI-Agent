import { Router } from "express";
import type { HealthResponseData } from "@careerpilot/shared";
import { env } from "../config/env.js";
import { getDatabaseHealth } from "../config/db.js";
import { sendSuccess } from "../utils/apiResponse.js";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  const dbHealth = getDatabaseHealth();
  const payload: HealthResponseData = {
    service: "careerpilot-backend",
    status: dbHealth.status === "connected" ? "ok" : "degraded",
    phase: 12,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime() * 100) / 100,
    environment: env.NODE_ENV,
    database: dbHealth,
    integrations: {
      gemini: env.AI_ENABLED && env.GEMINI_API_KEY ? "connected" : "not_configured",
      googleOAuth:
        env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? "connected" : "not_configured",
      redis: env.REDIS_URL ? "connected" : "not_configured",
    },
  };

  const statusCode = dbHealth.status === "connected" ? 200 : 503;
  return sendSuccess(res, payload, statusCode);
});
