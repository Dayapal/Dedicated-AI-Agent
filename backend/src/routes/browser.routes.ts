import { Router, type NextFunction, type Request, type Response } from "express";
import {
  authorizeBrowserInputSchema,
  browserPlatformSchema,
  checkBrowserNavigationInputSchema,
  fillBrowserFormInputSchema,
  updateBrowserPolicyInputSchema,
  verifyBrowserInputSchema,
  type BrowserPlatform,
} from "@careerpilot/shared";
import { fillBrowserApplicationForm } from "../integrations/browser/browserFormAssistant.js";
import {
  authorizePlatformBrowser,
  checkPlatformBrowserNavigation,
  listBrowserSessions,
  revokePlatformBrowser,
  updatePlatformBrowserPolicy,
  verifyOrClosePlatformBrowser,
} from "../integrations/browser/browserSessionManager.js";
import { requireNotEmergencyStopped, requirePermission } from "../middleware/requirePermission.js";
import { validateRequest } from "../middleware/validate.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

function parsePlatformParam(raw: unknown): BrowserPlatform {
  const parsed = browserPlatformSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(400, "INVALID_BROWSER_PLATFORM", "Unsupported browser platform key.");
  }
  return parsed.data;
}

export const browserRouter = Router();

browserRouter.get("/sessions", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const sessions = await listBrowserSessions(owner._id);
    return sendSuccess(res, sessions);
  } catch (err) {
    next(err);
  }
});

browserRouter.post(
  "/authorize/:platform",
  requireNotEmergencyStopped(),
  validateRequest({ body: authorizeBrowserInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const platform = parsePlatformParam(req.params.platform);
      const body = authorizeBrowserInputSchema.parse(req.body ?? {});
      const session = await authorizePlatformBrowser(owner._id, platform, body);
      return sendSuccess(res, session);
    } catch (err) {
      next(err);
    }
  },
);

browserRouter.post(
  "/verify/:platform",
  validateRequest({ body: verifyBrowserInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const platform = parsePlatformParam(req.params.platform);
      const body = verifyBrowserInputSchema.parse(req.body ?? {});
      const session = await verifyOrClosePlatformBrowser(owner._id, platform, body);
      return sendSuccess(res, session);
    } catch (err) {
      next(err);
    }
  },
);

browserRouter.patch(
  "/policy/:platform",
  validateRequest({ body: updateBrowserPolicyInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const platform = parsePlatformParam(req.params.platform);
      const session = await updatePlatformBrowserPolicy(owner._id, platform, req.body);
      return sendSuccess(res, session);
    } catch (err) {
      next(err);
    }
  },
);

browserRouter.post(
  "/check-navigation/:platform",
  validateRequest({ body: checkBrowserNavigationInputSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const platform = parsePlatformParam(req.params.platform);
      const result = await checkPlatformBrowserNavigation(owner._id, platform, req.body.url, {
        inspectLivePage: req.body.inspectLivePage,
      });
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
);

browserRouter.post("/revoke/:platform", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    const platform = parsePlatformParam(req.params.platform);
    const session = await revokePlatformBrowser(owner._id, platform);
    return sendSuccess(res, session);
  } catch (err) {
    next(err);
  }
});

browserRouter.post(
  "/fill/:applicationId",
  requirePermission("fillForm"),
  validateRequest({ body: fillBrowserFormInputSchema.optional() }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const owner = await getOrCreateLocalOwner();
      const applicationId =
        typeof req.params.applicationId === "string" ? req.params.applicationId : "";
      const body = fillBrowserFormInputSchema.parse(req.body ?? {});
      const result = await fillBrowserApplicationForm(owner._id, applicationId, body);
      return sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  },
);
