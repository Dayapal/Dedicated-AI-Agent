import { Router } from "express";
import { aiRouter } from "./ai.routes.js";
import { companiesRouter } from "./companies.routes.js";
import { contactsRouter } from "./contacts.routes.js";
import { googleRouter } from "./google.routes.js";
import { healthRouter } from "./health.routes.js";
import { jobsRouter } from "./jobs.routes.js";
import { matchesRouter } from "./matches.routes.js";
import { sheetsRouter } from "./sheets.routes.js";
import { systemRouter } from "./system.routes.js";
import { resumesRouter } from "./resumes.routes.js";
import { profileRouter } from "./profile.routes.js";
import { preferencesRouter } from "./preferences.routes.js";

export const apiV1Router = Router();

apiV1Router.use("/ai", aiRouter);
apiV1Router.use("/companies", companiesRouter);
apiV1Router.use("/contacts", contactsRouter);
apiV1Router.use("/google", googleRouter);
apiV1Router.use("/health", healthRouter);
apiV1Router.use("/jobs", jobsRouter);
apiV1Router.use("/matches", matchesRouter);
apiV1Router.use("/sheets", sheetsRouter);
apiV1Router.use("/system", systemRouter);
apiV1Router.use("/resumes", resumesRouter);
apiV1Router.use("/profile", profileRouter);
apiV1Router.use("/preferences", preferencesRouter);
