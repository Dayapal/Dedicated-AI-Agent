import fs from "node:fs/promises";
import path from "node:path";
import type { Types } from "mongoose";
import { chromium, type BrowserContext } from "playwright";
import {
  browserPlatformSchema,
  type AuthorizeBrowserInput,
  type BrowserAction,
  type BrowserNavigationCheckResult,
  type BrowserPauseReason,
  type BrowserPlatform,
  type BrowserSessionDto,
  type UpdateBrowserPolicyInput,
  type VerifyBrowserInput,
} from "@careerpilot/shared";
import { recordAuditLog } from "../../models/AuditLog.js";
import { IntegrationModel, type IntegrationDocument } from "../../models/Integration.js";
import { UserModel } from "../../models/User.js";
import { AppError } from "../../utils/AppError.js";

export interface PlatformPolicyDefaults {
  label: string;
  defaultAllowedDomains: string[];
  defaultLoginUrl: string;
  defaultActions: BrowserAction[];
  policyNote: string;
}

export const BROWSER_PLATFORM_CATALOG: Record<BrowserPlatform, PlatformPolicyDefaults> = {
  browser_mock: {
    label: "Local Mock Portal",
    defaultAllowedDomains: ["localhost", "127.0.0.1"],
    defaultLoginUrl: "http://localhost:4100",
    defaultActions: ["view_posting", "fill_form", "upload_resume"],
    policyNote: "Primary local Playwright test target for form-fill verification (Phase 10).",
  },
  browser_ats: {
    label: "Permitted ATS (Greenhouse / Lever)",
    defaultAllowedDomains: [
      "boards.greenhouse.io",
      "job-boards.greenhouse.io",
      "jobs.lever.co",
      "jobs.eu.lever.co",
    ],
    defaultLoginUrl: "https://boards.greenhouse.io",
    defaultActions: ["view_posting"],
    policyNote:
      "Official company ATS boards explicitly allowlisted by you. Review Mode blocks unapproved submit.",
  },
  browser_linkedin: {
    label: "LinkedIn (Manual Handoff Only)",
    defaultAllowedDomains: ["www.linkedin.com", "linkedin.com"],
    defaultLoginUrl: "https://www.linkedin.com/login",
    defaultActions: ["view_posting"],
    policyNote:
      "No scraping or automated bot submission. Dedicated session used strictly for manual login & handoff.",
  },
  browser_naukri: {
    label: "Naukri (Manual Handoff Only)",
    defaultAllowedDomains: ["www.naukri.com", "naukri.com"],
    defaultLoginUrl: "https://www.naukri.com/nlogin/login",
    defaultActions: ["view_posting"],
    policyNote:
      "No automated crawling or bot submission. Dedicated session used strictly for manual handoff.",
  },
  browser_instahyre: {
    label: "Instahyre (Manual Handoff Only)",
    defaultAllowedDomains: ["www.instahyre.com", "instahyre.com"],
    defaultLoginUrl: "https://www.instahyre.com/login/",
    defaultActions: ["view_posting"],
    policyNote: "No automated extraction. Dedicated session used strictly for manual handoff.",
  },
  browser_workindia: {
    label: "WorkIndia (Manual Handoff Only)",
    defaultAllowedDomains: ["www.workindia.in", "workindia.in"],
    defaultLoginUrl: "https://www.workindia.in/",
    defaultActions: ["view_posting"],
    policyNote: "No automated scraping. Dedicated session used strictly for manual handoff.",
  },
};

export interface BrowserContextLike {
  pages: () => PageLike[];
  newPage: () => Promise<PageLike>;
  route: (
    url: string | RegExp,
    handler: (route: {
      request: () => { url: () => string; isNavigationRequest: () => boolean };
      abort: (errorCode?: string) => Promise<void>;
      continue: () => Promise<void>;
    }) => Promise<void> | void,
  ) => Promise<void>;
  close: () => Promise<void>;
  on: (event: "close", listener: () => void) => unknown;
}

export interface PageLike {
  goto: (
    url: string,
    options?: { waitUntil?: "domcontentloaded" | "load"; timeout?: number },
  ) => Promise<{
    status: () => number;
  } | null>;
  url: () => string;
  content: () => Promise<string>;
}

export type BrowserContextLauncher = (
  userDataDir: string,
  options: { headless: boolean },
) => Promise<BrowserContextLike>;

let customProfileRootDir: string | null = null;
let customLauncher: BrowserContextLauncher | null = null;

export function setBrowserProfileRootForTests(dirPath: string | null): void {
  customProfileRootDir = dirPath;
}

export function setBrowserLauncherForTests(launcher: BrowserContextLauncher | null): void {
  customLauncher = launcher;
}

function getProfileRootDir(): string {
  return customProfileRootDir ?? path.resolve(process.cwd(), "data", "browser-profiles");
}

export function getPlatformProfileDir(platform: BrowserPlatform): {
  absoluteDir: string;
  displayPath: string;
} {
  const safePlatform = browserPlatformSchema.parse(platform);
  return {
    absoluteDir: path.resolve(getProfileRootDir(), safePlatform),
    displayPath: `data/browser-profiles/${safePlatform}`,
  };
}

export function normalizeDomainEntry(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    throw new AppError(400, "INVALID_DOMAIN", "Domain entry cannot be empty.");
  }
  if (trimmed.includes("*")) {
    throw new AppError(
      400,
      "INVALID_DOMAIN",
      "Wildcard domains are not permitted; specify exact hostnames.",
    );
  }
  try {
    const candidate = trimmed.includes("://") ? new URL(trimmed) : new URL(`https://${trimmed}`);
    const hostname = candidate.hostname.toLowerCase();
    if (!hostname || /\s/.test(hostname)) {
      throw new Error("empty");
    }
    return hostname;
  } catch {
    throw new AppError(400, "INVALID_DOMAIN", `Invalid hostname in allowlist: "${raw}".`);
  }
}

export function normalizeAllowedDomains(domains: string[]): string[] {
  return Array.from(new Set(domains.map(normalizeDomainEntry)));
}

export function isUrlAllowedForDomains(
  targetUrl: string,
  allowedDomains: string[],
): { allowed: boolean; hostname: string | null; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { allowed: false, hostname: null, reason: "Invalid URL syntax." };
  }

  const protocol = parsed.protocol.toLowerCase();
  const hostname = parsed.hostname.toLowerCase();

  if (protocol !== "https:" && protocol !== "http:") {
    return {
      allowed: false,
      hostname,
      reason: `Unsupported URL scheme "${protocol}". Only https: (or http: for localhost) is allowed.`,
    };
  }

  if (protocol === "http:" && hostname !== "localhost" && hostname !== "127.0.0.1") {
    return {
      allowed: false,
      hostname,
      reason: "Plain HTTP is only permitted for local test hosts (localhost / 127.0.0.1).",
    };
  }

  const normalizedAllowed = new Set(allowedDomains.map((d) => d.trim().toLowerCase()));
  if (!normalizedAllowed.has(hostname)) {
    return {
      allowed: false,
      hostname,
      reason: `Hostname "${hostname}" is outside the active allowlist (${Array.from(normalizedAllowed).join(", ")}).`,
    };
  }

  return { allowed: true, hostname, reason: "URL matches active domain allowlist." };
}

export function detectMandatoryPauseFromHtmlAndUrl(options: {
  url: string;
  httpStatus?: number | null;
  html?: string;
}): { pauseReason: BrowserPauseReason; detail: string } {
  if (options.httpStatus === 401 || options.httpStatus === 403) {
    return {
      pauseReason: "AUTH_EXPIRED",
      detail: `Server returned HTTP ${options.httpStatus}; manual re-authentication required.`,
    };
  }

  const htmlLower = (options.html ?? "").toLowerCase();
  const urlLower = options.url.toLowerCase();

  if (
    /g-recaptcha|h-captcha|cf-turnstile|altcha|challenges\.cloudflare\.com|recaptcha\/api\.js|verify you are human/i.test(
      htmlLower,
    )
  ) {
    return {
      pauseReason: "CAPTCHA",
      detail:
        "CAPTCHA or human-verification challenge detected. Automated actions paused immediately for manual user handling.",
    };
  }

  if (
    /autocomplete=["']one-time-code["']|enter\s+otp|one[- ]time\s+password|two[- ]factor|2-step\s+verification|verification\s+code/i.test(
      htmlLower,
    )
  ) {
    return {
      pauseReason: "OTP_2FA",
      detail: "OTP / 2FA verification challenge detected. Paused for manual user completion.",
    };
  }

  if (
    /\/(login|signin|auth)\b/.test(urlLower) ||
    /session\s+expired|sign\s+in\s+to\s+continue|please\s+log\s+in/i.test(htmlLower)
  ) {
    return {
      pauseReason: "AUTH_EXPIRED",
      detail: "Authentication prompt or login redirect detected. Manual login required.",
    };
  }

  return { pauseReason: "NONE", detail: "No pause triggers detected." };
}

const activeContexts = new Map<
  BrowserPlatform,
  { context: BrowserContextLike; allowedDomains: string[] }
>();

const defaultPlaywrightLauncher: BrowserContextLauncher = async (userDataDir, options) => {
  const ctx: BrowserContext = await chromium.launchPersistentContext(userDataDir, {
    headless: options.headless,
  });
  return ctx as unknown as BrowserContextLike;
};

async function attachAllowlistRouteGuard(
  platform: BrowserPlatform,
  context: BrowserContextLike,
): Promise<void> {
  await context.route("**/*", async (route) => {
    const req = route.request();
    const url = req.url();
    if (url === "about:blank") {
      await route.continue();
      return;
    }

    if (req.isNavigationRequest()) {
      const currentEntry = activeContexts.get(platform);
      const allowlist =
        currentEntry?.allowedDomains ?? BROWSER_PLATFORM_CATALOG[platform].defaultAllowedDomains;
      const check = isUrlAllowedForDomains(url, allowlist);
      if (!check.allowed) {
        await recordAuditLog({
          actor: "System",
          action: "BROWSER_DOMAIN_BLOCKED",
          resourceType: "browser",
          resourceId: platform,
          outcome: "Blocked",
          metadata: { blockedHostname: check.hostname, reason: check.reason },
        });
        await route.abort("blockedbyclient");
        return;
      }
    }

    await route.continue();
  });
}

function toBrowserSessionDto(
  platform: BrowserPlatform,
  doc: IntegrationDocument | null,
): BrowserSessionDto {
  const defaults = BROWSER_PLATFORM_CATALOG[platform];
  const { displayPath } = getPlatformProfileDir(platform);

  const actions = (doc?.browserConfig?.permittedActions ?? defaults.defaultActions).filter(
    (a): a is BrowserAction =>
      a === "view_posting" ||
      a === "fill_form" ||
      a === "upload_resume" ||
      a === "submit_with_approval",
  );

  return {
    _id: doc ? String(doc._id) : `virtual_${platform}`,
    provider: platform,
    label: defaults.label,
    status: doc?.status ?? "Disconnected",
    profilePath: doc?.browserConfig?.profilePath ?? displayPath,
    allowedDomains: doc?.browserConfig?.allowedDomains?.length
      ? doc.browserConfig.allowedDomains
      : defaults.defaultAllowedDomains,
    permittedActions: actions.length > 0 ? actions : defaults.defaultActions,
    isActiveContextOpen: activeContexts.has(platform),
    defaultLoginUrl: defaults.defaultLoginUrl,
    policyNote: defaults.policyNote,
    lastVerifiedAt: doc?.browserConfig?.lastVerifiedAt
      ? doc.browserConfig.lastVerifiedAt.toISOString()
      : null,
    lastError: doc?.lastError ?? null,
    updatedAt: doc?.updatedAt ? doc.updatedAt.toISOString() : new Date(0).toISOString(),
  };
}

export async function listBrowserSessions(userId: Types.ObjectId): Promise<BrowserSessionDto[]> {
  const platforms = Object.keys(BROWSER_PLATFORM_CATALOG) as BrowserPlatform[];
  const existing = await IntegrationModel.find({
    userId,
    provider: { $in: platforms },
  });
  const byProvider = new Map(existing.map((doc) => [doc.provider as BrowserPlatform, doc]));

  return platforms.map((platform) =>
    toBrowserSessionDto(platform, byProvider.get(platform) ?? null),
  );
}

export async function authorizePlatformBrowser(
  userId: Types.ObjectId,
  platform: BrowserPlatform,
  input: AuthorizeBrowserInput,
): Promise<BrowserSessionDto> {
  const user = await UserModel.findById(userId).lean();
  if (user?.emergencyStopActive) {
    throw new AppError(
      423,
      "EMERGENCY_STOP_ACTIVE",
      "Emergency Stop is active. Resume system operations before launching any browser window.",
    );
  }

  const defaults = BROWSER_PLATFORM_CATALOG[platform];
  const { absoluteDir, displayPath } = getPlatformProfileDir(platform);

  const existingDoc = await IntegrationModel.findOne({ userId, provider: platform });
  const allowedDomains = input.allowedDomains
    ? normalizeAllowedDomains(input.allowedDomains)
    : existingDoc?.browserConfig?.allowedDomains?.length
      ? existingDoc.browserConfig.allowedDomains
      : defaults.defaultAllowedDomains;

  const permittedActions: BrowserAction[] =
    input.permittedActions && input.permittedActions.length > 0
      ? input.permittedActions
      : ((existingDoc?.browserConfig?.permittedActions as BrowserAction[] | undefined) ??
        defaults.defaultActions);

  const targetLoginUrl = input.loginUrl ?? defaults.defaultLoginUrl;
  const navCheck = isUrlAllowedForDomains(targetLoginUrl, allowedDomains);
  if (!navCheck.allowed) {
    await recordAuditLog({
      actor: "User",
      action: "BROWSER_DOMAIN_BLOCKED",
      resourceType: "browser",
      resourceId: platform,
      outcome: "Blocked",
      metadata: { reason: navCheck.reason, hostname: navCheck.hostname },
    });
    throw new AppError(403, "DOMAIN_NOT_ALLOWED", navCheck.reason);
  }

  // Close prior context for this platform if already open
  const prior = activeContexts.get(platform);
  if (prior) {
    try {
      await prior.context.close();
    } catch {
      // Ignore already-closed context
    }
    activeContexts.delete(platform);
  }

  await fs.mkdir(absoluteDir, { recursive: true });
  const launcher = customLauncher ?? defaultPlaywrightLauncher;
  let context: BrowserContextLike;
  try {
    context = await launcher(absoluteDir, { headless: input.headless });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to launch Playwright browser.";
    if (/executable doesn't exist|playwright install/i.test(msg)) {
      throw new AppError(
        503,
        "PLAYWRIGHT_BROWSER_MISSING",
        "Playwright Chromium binary is not installed yet. Run `npx playwright install chromium` in backend/ and retry.",
      );
    }
    throw err;
  }

  activeContexts.set(platform, { context, allowedDomains });
  context.on("close", () => {
    activeContexts.delete(platform);
  });

  await attachAllowlistRouteGuard(platform, context);

  const page = context.pages()[0] ?? (await context.newPage());
  await page
    .goto(targetLoginUrl, { waitUntil: "domcontentloaded", timeout: 15000 })
    .catch(() => null);

  const updated = await IntegrationModel.findOneAndUpdate(
    { userId, provider: platform },
    {
      $set: {
        userId,
        provider: platform,
        status: "Connected",
        browserConfig: {
          profilePath: displayPath,
          allowedDomains,
          permittedActions,
          lastVerifiedAt: new Date(),
        },
        lastError: null,
      },
    },
    { upsert: true, new: true },
  );

  await recordAuditLog({
    actor: "User",
    action: "BROWSER_AUTHORIZE_LAUNCHED",
    resourceType: "browser",
    resourceId: platform,
    outcome: "Allowed",
    metadata: { allowedDomains, permittedActions, headless: input.headless },
  });

  return toBrowserSessionDto(platform, updated);
}

export async function verifyOrClosePlatformBrowser(
  userId: Types.ObjectId,
  platform: BrowserPlatform,
  input: VerifyBrowserInput,
): Promise<BrowserSessionDto> {
  if (input.closeWindow) {
    const active = activeContexts.get(platform);
    if (active) {
      try {
        await active.context.close();
      } catch {
        // Ignore already closed
      }
      activeContexts.delete(platform);
    }
  }

  const defaults = BROWSER_PLATFORM_CATALOG[platform];
  const { displayPath } = getPlatformProfileDir(platform);
  const existing = await IntegrationModel.findOne({ userId, provider: platform });

  const updated = await IntegrationModel.findOneAndUpdate(
    { userId, provider: platform },
    {
      $set: {
        userId,
        provider: platform,
        status: input.markStatus,
        browserConfig: {
          profilePath: existing?.browserConfig?.profilePath ?? displayPath,
          allowedDomains: existing?.browserConfig?.allowedDomains?.length
            ? existing.browserConfig.allowedDomains
            : defaults.defaultAllowedDomains,
          permittedActions: existing?.browserConfig?.permittedActions?.length
            ? existing.browserConfig.permittedActions
            : defaults.defaultActions,
          lastVerifiedAt: input.markStatus === "Connected" ? new Date() : null,
        },
      },
    },
    { upsert: true, new: true },
  );

  await recordAuditLog({
    actor: "User",
    action: "BROWSER_SESSION_VERIFIED",
    resourceType: "browser",
    resourceId: platform,
    outcome: "Success",
    metadata: { status: input.markStatus, closedWindow: input.closeWindow },
  });

  return toBrowserSessionDto(platform, updated);
}

export async function updatePlatformBrowserPolicy(
  userId: Types.ObjectId,
  platform: BrowserPlatform,
  input: UpdateBrowserPolicyInput,
): Promise<BrowserSessionDto> {
  const normalizedDomains = normalizeAllowedDomains(input.allowedDomains);
  const { displayPath } = getPlatformProfileDir(platform);
  const existing = await IntegrationModel.findOne({ userId, provider: platform });

  const active = activeContexts.get(platform);
  if (active) {
    active.allowedDomains = normalizedDomains;
  }

  const updated = await IntegrationModel.findOneAndUpdate(
    { userId, provider: platform },
    {
      $set: {
        userId,
        provider: platform,
        status: existing?.status ?? "Disconnected",
        browserConfig: {
          profilePath: existing?.browserConfig?.profilePath ?? displayPath,
          allowedDomains: normalizedDomains,
          permittedActions: input.permittedActions,
          lastVerifiedAt: existing?.browserConfig?.lastVerifiedAt ?? null,
        },
      },
    },
    { upsert: true, new: true },
  );

  await recordAuditLog({
    actor: "User",
    action: "BROWSER_POLICY_UPDATED",
    resourceType: "browser",
    resourceId: platform,
    outcome: "Allowed",
    metadata: { allowedDomains: normalizedDomains, permittedActions: input.permittedActions },
  });

  return toBrowserSessionDto(platform, updated);
}

export async function checkPlatformBrowserNavigation(
  userId: Types.ObjectId,
  platform: BrowserPlatform,
  targetUrl: string,
  options?: { inspectLivePage?: boolean },
): Promise<BrowserNavigationCheckResult> {
  const user = await UserModel.findById(userId).lean();
  if (user?.emergencyStopActive) {
    return {
      allowed: false,
      finalUrl: null,
      pauseReason: "EMERGENCY_STOP",
      detail: "Emergency Stop is active; all browser navigation is halted.",
    };
  }

  const doc = await IntegrationModel.findOne({ userId, provider: platform });
  const defaults = BROWSER_PLATFORM_CATALOG[platform];
  const allowedDomains = doc?.browserConfig?.allowedDomains?.length
    ? doc.browserConfig.allowedDomains
    : defaults.defaultAllowedDomains;

  const domainCheck = isUrlAllowedForDomains(targetUrl, allowedDomains);
  if (!domainCheck.allowed) {
    await recordAuditLog({
      actor: "System",
      action: "BROWSER_DOMAIN_BLOCKED",
      resourceType: "browser",
      resourceId: platform,
      outcome: "Blocked",
      metadata: { blockedHostname: domainCheck.hostname, reason: domainCheck.reason },
    });
    return {
      allowed: false,
      finalUrl: null,
      pauseReason: "DOMAIN_BLOCKED",
      detail: domainCheck.reason,
    };
  }

  if (options?.inspectLivePage) {
    const active = activeContexts.get(platform);
    if (!active) {
      return {
        allowed: true,
        finalUrl: targetUrl,
        pauseReason: "NONE",
        detail: "Domain allowlist passed (no open live window to inspect).",
      };
    }

    const page = active.context.pages()[0] ?? (await active.context.newPage());
    const response = await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 15000 });
    const finalUrl = page.url();
    const postCheck = isUrlAllowedForDomains(finalUrl, allowedDomains);
    if (!postCheck.allowed) {
      return {
        allowed: false,
        finalUrl,
        pauseReason: "DOMAIN_BLOCKED",
        detail: `Redirected outside allowlist: ${postCheck.reason}`,
      };
    }

    const html = await page.content();
    const pause = detectMandatoryPauseFromHtmlAndUrl({
      url: finalUrl,
      httpStatus: response?.status() ?? null,
      html,
    });
    if (pause.pauseReason !== "NONE") {
      return {
        allowed: false,
        finalUrl,
        pauseReason: pause.pauseReason,
        detail: pause.detail,
      };
    }
    return {
      allowed: true,
      finalUrl,
      pauseReason: "NONE",
      detail: "Navigation allowed and no pause triggers found.",
    };
  }

  return {
    allowed: true,
    finalUrl: targetUrl,
    pauseReason: "NONE",
    detail: domainCheck.reason,
  };
}

export async function revokePlatformBrowser(
  userId: Types.ObjectId,
  platform: BrowserPlatform,
): Promise<BrowserSessionDto> {
  const active = activeContexts.get(platform);
  if (active) {
    try {
      await active.context.close();
    } catch {
      // Ignore already closed
    }
    activeContexts.delete(platform);
  }

  const { absoluteDir, displayPath } = getPlatformProfileDir(platform);
  await fs.rm(absoluteDir, { recursive: true, force: true });

  const defaults = BROWSER_PLATFORM_CATALOG[platform];
  const existing = await IntegrationModel.findOne({ userId, provider: platform });

  const updated = await IntegrationModel.findOneAndUpdate(
    { userId, provider: platform },
    {
      $set: {
        userId,
        provider: platform,
        status: "Disconnected",
        browserConfig: {
          profilePath: displayPath,
          allowedDomains: existing?.browserConfig?.allowedDomains?.length
            ? existing.browserConfig.allowedDomains
            : defaults.defaultAllowedDomains,
          permittedActions: defaults.defaultActions,
          lastVerifiedAt: null,
        },
        lastError: null,
      },
    },
    { upsert: true, new: true },
  );

  await recordAuditLog({
    actor: "User",
    action: "BROWSER_PERMISSION_REVOKED",
    resourceType: "browser",
    resourceId: platform,
    outcome: "Allowed",
    metadata: { clearedProfileDir: displayPath },
  });

  return toBrowserSessionDto(platform, updated);
}

export async function openGuardedPlatformContext(
  userId: Types.ObjectId,
  platform: BrowserPlatform,
  options: { headless: boolean; allowedDomains?: string[] },
): Promise<{
  context: BrowserContext;
  allowedDomains: string[];
  permittedActions: BrowserAction[];
}> {
  const user = await UserModel.findById(userId).lean();
  if (user?.emergencyStopActive) {
    throw new AppError(
      423,
      "EMERGENCY_STOP_ACTIVE",
      "Emergency Stop is active. Resume system operations before running Playwright.",
    );
  }

  const defaults = BROWSER_PLATFORM_CATALOG[platform];
  const existing = await IntegrationModel.findOne({ userId, provider: platform });
  const allowedDomains = options.allowedDomains?.length
    ? normalizeAllowedDomains(options.allowedDomains)
    : existing?.browserConfig?.allowedDomains?.length
      ? existing.browserConfig.allowedDomains
      : defaults.defaultAllowedDomains;
  const permittedActions = (existing?.browserConfig?.permittedActions ??
    defaults.defaultActions) as BrowserAction[];

  const prior = activeContexts.get(platform);
  if (prior) {
    try {
      await prior.context.close();
    } catch {
      // Ignore already-closed context
    }
    activeContexts.delete(platform);
  }

  const { absoluteDir } = getPlatformProfileDir(platform);
  await fs.mkdir(absoluteDir, { recursive: true });
  const launcher = customLauncher ?? defaultPlaywrightLauncher;

  let context: BrowserContextLike;
  try {
    context = await launcher(absoluteDir, { headless: options.headless });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to launch Playwright browser.";
    if (/executable doesn't exist|playwright install/i.test(msg)) {
      throw new AppError(
        503,
        "PLAYWRIGHT_BROWSER_MISSING",
        "Playwright Chromium binary is not installed yet. Run `npx playwright install chromium` in backend/ and retry.",
      );
    }
    throw err;
  }

  activeContexts.set(platform, { context, allowedDomains });
  context.on("close", () => {
    activeContexts.delete(platform);
  });

  await attachAllowlistRouteGuard(platform, context);

  return {
    context: context as unknown as BrowserContext,
    allowedDomains,
    permittedActions,
  };
}

export async function closeActivePlatformContext(platform: BrowserPlatform): Promise<void> {
  const active = activeContexts.get(platform);
  if (active) {
    activeContexts.delete(platform);
    try {
      await active.context.close();
    } catch {
      // Ignore already closed
    }
  }
}

export function getActiveBrowserContextCount(): number {
  return activeContexts.size;
}

export async function closeAllActiveBrowserContexts(
  userId: Types.ObjectId,
  reason: string,
): Promise<number> {
  const entries = Array.from(activeContexts.entries());
  activeContexts.clear();

  let closedCount = 0;
  await Promise.allSettled(
    entries.map(async ([_platform, handle]) => {
      try {
        await handle.context.close();
        closedCount += 1;
      } catch {
        // Already closed
      }
    }),
  );

  const browserProviders = Object.keys(BROWSER_PLATFORM_CATALOG) as BrowserPlatform[];
  await IntegrationModel.updateMany(
    { userId, provider: { $in: browserProviders }, status: "Connected" },
    { $set: { status: "Paused", lastError: `Halted by ${reason}` } },
  );

  return closedCount;
}
