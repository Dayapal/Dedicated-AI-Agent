import crypto from "node:crypto";
import type { google } from "googleapis";
import type { Types } from "mongoose";
import { env } from "../../config/env.js";
import { AuditLogModel, recordAuditLog } from "../../models/AuditLog.js";
import { IntegrationModel, type IntegrationDocument } from "../../models/Integration.js";
import { AppError } from "../../utils/AppError.js";
import {
  decryptStringAesGcm,
  encryptStringAesGcm,
  signStateHmac,
  verifyStateHmac,
} from "../../utils/crypto.js";

export type OAuth2Client = InstanceType<typeof google.auth.OAuth2>;

export const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/gmail.compose",
] as const;

export const OAUTH_STATE_COOKIE_NAME = "cp_google_oauth_state";

export interface StoredGoogleTokens {
  access_token?: string | null;
  refresh_token?: string | null;
  token_type?: string | null;
  expiry_date?: number | null;
  scope?: string | null;
}

export interface GoogleOAuthFactory {
  createClient: () => OAuth2Client | Promise<OAuth2Client>;
}

async function defaultOAuthFactory(): Promise<OAuth2Client> {
  const clientId = env.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new AppError(
      503,
      "GOOGLE_OAUTH_NOT_CONFIGURED",
      "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be configured in backend/.env.",
    );
  }
  const redirectUri =
    env.GOOGLE_REDIRECT_URI ??
    process.env.GOOGLE_REDIRECT_URI ??
    `http://localhost:${env.PORT}/api/v1/google/callback`;
  const { google: googleApi } = await import("googleapis");
  return new googleApi.auth.OAuth2(clientId, clientSecret, redirectUri);
}

let oauthFactory: GoogleOAuthFactory = {
  createClient: defaultOAuthFactory,
};

export function setGoogleOAuthFactoryForTests(factory: GoogleOAuthFactory | null): void {
  oauthFactory = factory ?? { createClient: defaultOAuthFactory };
}

export function isGoogleOAuthConfigured(): boolean {
  const clientId = env.GOOGLE_CLIENT_ID ?? process.env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET ?? process.env.GOOGLE_CLIENT_SECRET;
  return Boolean(clientId && clientSecret);
}

export async function createOAuth2Client(): Promise<OAuth2Client> {
  return oauthFactory.createClient();
}

export async function generateGoogleAuthUrl(): Promise<{
  authUrl: string;
  state: string;
  signedStateCookie: string;
}> {
  const client = await createOAuth2Client();
  const state = crypto.randomBytes(24).toString("hex");
  const sig = signStateHmac(state, env.JWT_SECRET);
  const signedStateCookie = `${state}.${sig}`;

  const authUrl = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [...GOOGLE_OAUTH_SCOPES],
    state,
    include_granted_scopes: true,
  });

  return { authUrl, state, signedStateCookie };
}

export function verifySignedOAuthState(
  returnedState: string | undefined,
  cookieValue: string | undefined,
): void {
  if (!returnedState || !cookieValue) {
    throw new AppError(400, "INVALID_OAUTH_STATE", "Missing OAuth CSRF state token.");
  }
  const [cookieState, signature] = cookieValue.split(".");
  if (!cookieState || !signature || cookieState !== returnedState) {
    throw new AppError(400, "INVALID_OAUTH_STATE", "OAuth CSRF state mismatch.");
  }
  if (!verifyStateHmac(cookieState, signature, env.JWT_SECRET)) {
    throw new AppError(400, "INVALID_OAUTH_STATE", "OAuth CSRF state signature invalid.");
  }
}

function isInvalidGrantError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  const status =
    typeof err === "object" && err !== null && "status" in err
      ? (err as { status?: unknown }).status
      : undefined;
  return (
    status === 401 ||
    msg.includes("invalid_grant") ||
    msg.includes("invalid_credentials") ||
    msg.includes("token has been expired or revoked")
  );
}

export async function handleGoogleOAuthCallback(options: {
  code: string;
  userId: Types.ObjectId;
  ipAddress?: string;
}): Promise<IntegrationDocument> {
  const client = await createOAuth2Client();
  const { tokens } = await client.getToken(options.code);

  if (!tokens.access_token && !tokens.refresh_token) {
    throw new AppError(
      502,
      "OAUTH_TOKEN_MISSING",
      "Google OAuth exchange succeeded without returning access or refresh tokens.",
    );
  }

  const existing = await IntegrationModel.findOne({
    userId: options.userId,
    provider: "google",
  });
  let priorRefreshToken: string | null = null;
  if (existing?.encryptedTokens) {
    try {
      const prior = JSON.parse(
        decryptStringAesGcm(existing.encryptedTokens, env.ENCRYPTION_KEY),
      ) as StoredGoogleTokens;
      priorRefreshToken = prior.refresh_token ?? null;
    } catch {
      priorRefreshToken = null;
    }
  }

  const mergedTokens: StoredGoogleTokens = {
    access_token: tokens.access_token ?? null,
    refresh_token: tokens.refresh_token ?? priorRefreshToken,
    token_type: tokens.token_type ?? "Bearer",
    expiry_date: tokens.expiry_date ?? null,
    scope: tokens.scope ?? GOOGLE_OAUTH_SCOPES.join(" "),
  };

  const encryptedTokens = encryptStringAesGcm(JSON.stringify(mergedTokens), env.ENCRYPTION_KEY);
  const scopes = (tokens.scope ?? GOOGLE_OAUTH_SCOPES.join(" "))
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const updated = await IntegrationModel.findOneAndUpdate(
    { userId: options.userId, provider: "google" },
    {
      $set: {
        userId: options.userId,
        provider: "google",
        status: "Connected",
        encryptedTokens,
        scopes,
        tokenExpiryAt: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
        lastError: null,
      },
    },
    { upsert: true, new: true },
  );

  await recordAuditLog({
    actor: "User",
    action: "GOOGLE_OAUTH_CONNECTED",
    resourceType: "integration",
    resourceId: String(updated._id),
    outcome: "Success",
    metadata: { scopes },
    ipAddress: options.ipAddress,
  });

  return updated;
}

export async function disconnectGoogleIntegration(
  userId: Types.ObjectId,
  ipAddress?: string,
): Promise<IntegrationDocument | null> {
  const integration = await IntegrationModel.findOne({ userId, provider: "google" });
  if (!integration) return null;

  if (integration.encryptedTokens) {
    try {
      const tokens = JSON.parse(
        decryptStringAesGcm(integration.encryptedTokens, env.ENCRYPTION_KEY),
      ) as StoredGoogleTokens;
      const tokenToRevoke = tokens.refresh_token || tokens.access_token;
      if (tokenToRevoke) {
        const client = await createOAuth2Client();
        await client.revokeToken(tokenToRevoke).catch(() => undefined);
      }
    } catch {
      // Ignore decryption/revocation errors during disconnect
    }
  }

  integration.status = "Disconnected";
  integration.encryptedTokens = null;
  integration.tokenExpiryAt = null;
  integration.lastError = null;
  await integration.save();

  await AuditLogModel.create({
    timestamp: new Date(),
    actor: "User",
    action: "GOOGLE_OAUTH_DISCONNECTED",
    resourceType: "integration",
    resourceId: String(integration._id),
    outcome: "Success",
    metadata: { provider: "google" },
    ipAddress: ipAddress ?? "",
  }).catch(() => undefined);

  return integration;
}

export async function getAuthorizedGoogleOAuthClient(
  userId: Types.ObjectId,
): Promise<{ client: OAuth2Client; integration: IntegrationDocument }> {
  const integration = await IntegrationModel.findOne({ userId, provider: "google" });
  if (!integration || integration.status === "Disconnected" || !integration.encryptedTokens) {
    throw new AppError(
      401,
      "GOOGLE_NOT_CONNECTED",
      "Google account is not connected. Connect Google OAuth first.",
    );
  }
  if (integration.status === "Expired") {
    throw new AppError(
      401,
      "GOOGLE_AUTH_EXPIRED",
      "Google OAuth authorization expired or was revoked. Please reconnect your Google account.",
    );
  }

  let tokens: StoredGoogleTokens;
  try {
    tokens = JSON.parse(
      decryptStringAesGcm(integration.encryptedTokens, env.ENCRYPTION_KEY),
    ) as StoredGoogleTokens;
  } catch {
    integration.status = "Expired";
    integration.lastError = "Stored OAuth tokens could not be decrypted. Please reconnect.";
    await integration.save();
    throw new AppError(
      401,
      "GOOGLE_AUTH_EXPIRED",
      "Stored Google OAuth tokens could not be decrypted. Please reconnect.",
    );
  }

  const client = await createOAuth2Client();
  client.setCredentials({
    access_token: tokens.access_token ?? undefined,
    refresh_token: tokens.refresh_token ?? undefined,
    expiry_date: tokens.expiry_date ?? undefined,
    token_type: tokens.token_type ?? undefined,
  });

  const needsRefresh =
    typeof tokens.expiry_date === "number" && tokens.expiry_date <= Date.now() + 60_000;

  if (needsRefresh) {
    if (!tokens.refresh_token) {
      integration.status = "Expired";
      integration.lastError = "Access token expired and no refresh token is available.";
      await integration.save();
      throw new AppError(
        401,
        "GOOGLE_AUTH_EXPIRED",
        "Google OAuth session expired. Please reconnect your Google account.",
      );
    }

    try {
      const refreshed = await client.refreshAccessToken();
      const updatedTokens: StoredGoogleTokens = {
        ...tokens,
        access_token: refreshed.credentials.access_token ?? tokens.access_token,
        refresh_token: refreshed.credentials.refresh_token ?? tokens.refresh_token,
        expiry_date: refreshed.credentials.expiry_date ?? tokens.expiry_date,
      };
      integration.encryptedTokens = encryptStringAesGcm(
        JSON.stringify(updatedTokens),
        env.ENCRYPTION_KEY,
      );
      integration.tokenExpiryAt = updatedTokens.expiry_date
        ? new Date(updatedTokens.expiry_date)
        : null;
      integration.lastError = null;
      await integration.save();
    } catch (err) {
      if (isInvalidGrantError(err)) {
        integration.status = "Expired";
        integration.lastError =
          "Google OAuth refresh token was revoked or expired (invalid_grant).";
        await integration.save();
        throw new AppError(
          401,
          "GOOGLE_AUTH_EXPIRED",
          "Google OAuth authorization expired or was revoked. Please reconnect.",
        );
      }
      throw err;
    }
  }

  return { client, integration };
}
