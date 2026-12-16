import { Router } from "express";
import { healthRouter } from "./health.routes.js";
import { systemRouter } from "./system.routes.js";
import { resumesRouter } from "./resumes.routes.js";
import { profileRouter } from "./profile.routes.js";
import { preferencesRouter } from "./preferences.routes.js";

export const apiV1Router = Router();

apiV1Router.use("/health", healthRouter);
apiV1Router.use("/system", systemRouter);
apiV1Router.use("/resumes", resumesRouter);
apiV1Router.use("/profile", profileRouter);
apiV1Router.use("/preferences", preferencesRouter);
