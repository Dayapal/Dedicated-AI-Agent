import { Router } from "express";
import { DASHBOARD_MODULES, type SystemOverviewData } from "@careerpilot/shared";
import { sendSuccess } from "../utils/apiResponse.js";

export const systemRouter = Router();

systemRouter.get("/overview", (_req, res) => {
  const payload: SystemOverviewData = {
    currentPhase: 3,
    operatingMode: "Review Mode",
    emergencyStopSupported: false,
    modules: DASHBOARD_MODULES,
  };

  return sendSuccess(res, payload);
});
