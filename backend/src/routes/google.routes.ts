import { Router, type NextFunction, type Request, type Response } from "express";
import { env } from "../config/env.js";
import {
  disconnectGoogleIntegration,
  generateGoogleAuthUrl,
  handleGoogleOAuthCallback,
  OAUTH_STATE_COOKIE_NAME,
  verifySignedOAuthState,
} from "../integrations/google/googleOAuthService.js";
import { getOrCreateLocalOwner } from "../models/User.js";
import { AppError } from "../utils/AppError.js";
import { sendSuccess } from "../utils/apiResponse.js";

function readCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return undefined;
}

export const googleRouter = Router();

googleRouter.get("/auth-url", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const { authUrl, signedStateCookie } = await generateGoogleAuthUrl();
    res.cookie(OAUTH_STATE_COOKIE_NAME, signedStateCookie, {
      httpOnly: true,
      sameSite: "lax",
      secure: env.NODE_ENV === "production",
      maxAge: 10 * 60 * 1000,
    });
    return sendSuccess(res, { authUrl });
  } catch (err) {
    next(err);
  }
});

googleRouter.get("/callback", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const oauthError = typeof req.query.error === "string" ? req.query.error : undefined;
    if (oauthError) {
      throw new AppError(400, "GOOGLE_OAUTH_DENIED", `Google OAuth was denied: ${oauthError}`);
    }

    const code = typeof req.query.code === "string" ? req.query.code : undefined;
    const state = typeof req.query.state === "string" ? req.query.state : undefined;
    const cookieState = readCookie(req.headers.cookie, OAUTH_STATE_COOKIE_NAME);

    verifySignedOAuthState(state, cookieState);
    res.clearCookie(OAUTH_STATE_COOKIE_NAME);

    if (!code) {
      throw new AppError(400, "MISSING_OAUTH_CODE", "Missing authorization code from Google.");
    }

    const owner = await getOrCreateLocalOwner();
    const integration = await handleGoogleOAuthCallback({
      code,
      userId: owner._id,
      ipAddress: req.ip,
    });

    const acceptsJson =
      req.headers.accept?.includes("application/json") &&
      !req.headers.accept?.includes("text/html");
    if (acceptsJson) {
      return sendSuccess(res, {
        status: integration.status,
        scopes: integration.scopes,
      });
    }

    return res.redirect(`${env.FRONTEND_URL}/integrations/google-sheets?oauth=connected`);
  } catch (err) {
    next(err);
  }
});

googleRouter.post("/disconnect", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const owner = await getOrCreateLocalOwner();
    await disconnectGoogleIntegration(owner._id, req.ip);
    return sendSuccess(res, { disconnected: true });
  } catch (err) {
    next(err);
  }
});
