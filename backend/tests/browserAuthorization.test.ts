import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  detectMandatoryPauseFromHtmlAndUrl,
  getActiveBrowserContextCount,
  setBrowserLauncherForTests,
  setBrowserProfileRootForTests,
  type BrowserContextLike,
} from "../src/integrations/browser/browserSessionManager.js";
import { requirePermission } from "../src/middleware/requirePermission.js";
import { AuditLogModel } from "../src/models/AuditLog.js";
import { PreferencesModel } from "../src/models/Preferences.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase8_browser_test";
const TEST_ENC_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

let app: ReturnType<(typeof import("../src/app.js"))["createApp"]>;
let tempProfilesDir: string;

function createMockBrowserContext(tracker: {
  closed: boolean;
  visitedUrls: string[];
}): BrowserContextLike {
  const closeListeners: Array<() => void> = [];
  const page = {
    goto: async (url: string) => {
      tracker.visitedUrls.push(url);
      return { status: () => 200 };
    },
    url: () => tracker.visitedUrls[tracker.visitedUrls.length - 1] ?? "about:blank",
    content: async () => "<html><body><h1>Mock Login</h1></body></html>",
  };

  return {
    pages: () => [page],
    newPage: async () => page,
    route: async () => undefined,
    close: async () => {
      tracker.closed = true;
      for (const listener of closeListeners) listener();
    },
    on: (_event, listener) => {
      closeListeners.push(listener);
    },
  };
}

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = TEST_MONGO_URI;
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = TEST_ENC_KEY;

  await mongoose.connect(TEST_MONGO_URI);
  const mod = await import("../src/app.js");
  app = mod.createApp();
});

beforeEach(async () => {
  await mongoose.connection.db?.dropDatabase();
  tempProfilesDir = await fs.mkdtemp(path.join(os.tmpdir(), "careerpilot-p8-profiles-"));
  setBrowserProfileRootForTests(tempProfilesDir);
  setBrowserLauncherForTests(null);
});

afterAll(async () => {
  const owner = await getOrCreateLocalOwner().catch(() => null);
  if (owner) {
    await request(app)
      .post("/api/v1/system/emergency-stop")
      .catch(() => null);
  }
  setBrowserLauncherForTests(null);
  setBrowserProfileRootForTests(null);
  await mongoose.connection.db?.dropDatabase();
  await mongoose.disconnect();
});

describe("Phase 8 Browser Authorization, Allowlist, Permissions & Emergency Stop", () => {
  it("enforces domain allowlists, detects CAPTCHA/OTP/Auth pause states, and blocks wildcards", async () => {
    const sessionsRes = await request(app).get("/api/v1/browser/sessions");
    expect(sessionsRes.status).toBe(200);
    expect(sessionsRes.body.data).toHaveLength(6);

    const badAuth = await request(app).post("/api/v1/browser/authorize/browser_ats").send({
      loginUrl: "https://evil-phishing.example.com/login",
      headless: true,
    });
    expect(badAuth.status).toBe(403);
    expect(badAuth.body.error.code).toBe("DOMAIN_NOT_ALLOWED");

    const wildcardPolicy = await request(app)
      .patch("/api/v1/browser/policy/browser_ats")
      .send({
        allowedDomains: ["*.greenhouse.io"],
        permittedActions: ["view_posting"],
      });
    expect(wildcardPolicy.status).toBe(400);
    expect(wildcardPolicy.body.error.code).toBe("INVALID_DOMAIN");

    const navBlocked = await request(app)
      .post("/api/v1/browser/check-navigation/browser_ats")
      .send({ url: "https://outside.example.com/jobs" });
    expect(navBlocked.status).toBe(200);
    expect(navBlocked.body.data.allowed).toBe(false);
    expect(navBlocked.body.data.pauseReason).toBe("DOMAIN_BLOCKED");

    const navAllowed = await request(app)
      .post("/api/v1/browser/check-navigation/browser_ats")
      .send({ url: "https://boards.greenhouse.io/acme/jobs/1" });
    expect(navAllowed.status).toBe(200);
    expect(navAllowed.body.data.allowed).toBe(true);
    expect(navAllowed.body.data.pauseReason).toBe("NONE");

    expect(
      detectMandatoryPauseFromHtmlAndUrl({
        url: "https://boards.greenhouse.io/apply",
        html: '<div class="g-recaptcha"></div>',
      }).pauseReason,
    ).toBe("CAPTCHA");
    expect(
      detectMandatoryPauseFromHtmlAndUrl({
        url: "https://boards.greenhouse.io/verify",
        html: '<input autocomplete="one-time-code" />',
      }).pauseReason,
    ).toBe("OTP_2FA");
    expect(
      detectMandatoryPauseFromHtmlAndUrl({
        url: "https://boards.greenhouse.io/apply",
        httpStatus: 401,
        html: "",
      }).pauseReason,
    ).toBe("AUTH_EXPIRED");
  });

  it("revokes platform permissions, closes active browser context, and wipes local profile directory", async () => {
    const tracker = { closed: false, visitedUrls: [] as string[] };
    setBrowserLauncherForTests(async (userDataDir) => {
      await fs.writeFile(path.join(userDataDir, "cookies.sqlite"), "sensitive-cookie-bytes");
      return createMockBrowserContext(tracker);
    });

    const authRes = await request(app).post("/api/v1/browser/authorize/browser_mock").send({
      loginUrl: "http://localhost:4100",
      headless: true,
    });
    expect(authRes.status).toBe(200);
    expect(authRes.body.data.status).toBe("Connected");
    expect(authRes.body.data.isActiveContextOpen).toBe(true);

    const profileDir = path.join(tempProfilesDir, "browser_mock");
    const cookieExistsBefore = await fs
      .access(path.join(profileDir, "cookies.sqlite"))
      .then(() => true)
      .catch(() => false);
    expect(cookieExistsBefore).toBe(true);

    const revokeRes = await request(app).post("/api/v1/browser/revoke/browser_mock");
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.data.status).toBe("Disconnected");
    expect(revokeRes.body.data.isActiveContextOpen).toBe(false);
    expect(tracker.closed).toBe(true);

    const dirExistsAfter = await fs
      .access(profileDir)
      .then(() => true)
      .catch(() => false);
    expect(dirExistsAfter).toBe(false);
  });

  it("triggers Emergency Stop, closes open contexts immediately, blocks launches until resumed, and logs audit events", async () => {
    const tracker = { closed: false, visitedUrls: [] as string[] };
    setBrowserLauncherForTests(async () => createMockBrowserContext(tracker));

    await request(app).post("/api/v1/browser/authorize/browser_mock").send({
      loginUrl: "http://localhost:4100",
      headless: true,
    });
    expect(getActiveBrowserContextCount()).toBe(1);

    const stopRes = await request(app).post("/api/v1/system/emergency-stop");
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.data.emergencyStopActive).toBe(true);
    expect(stopRes.body.data.closedContextsCount).toBe(1);
    expect(tracker.closed).toBe(true);
    expect(getActiveBrowserContextCount()).toBe(0);

    const blockedLaunch = await request(app)
      .post("/api/v1/browser/authorize/browser_mock")
      .send({ headless: true });
    expect(blockedLaunch.status).toBe(423);
    expect(blockedLaunch.body.error.code).toBe("EMERGENCY_STOP_ACTIVE");

    const overviewWhileStopped = await request(app).get("/api/v1/system/overview");
    expect(overviewWhileStopped.body.data.emergencyStopSupported).toBe(true);
    expect(overviewWhileStopped.body.data.emergencyStopActive).toBe(true);

    const resumeRes = await request(app).post("/api/v1/system/emergency-resume");
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.data.emergencyStopActive).toBe(false);

    const auditActions = await AuditLogModel.find({}).select("action outcome").lean();
    expect(auditActions.some((a) => a.action === "EMERGENCY_STOP_TRIGGERED")).toBe(true);
    expect(auditActions.some((a) => a.action === "EMERGENCY_STOP_BLOCKED_ACTION")).toBe(true);
    expect(auditActions.some((a) => a.action === "EMERGENCY_STOP_RESUMED")).toBe(true);
  });

  it("enforces backend permission middleware and PATCH /preferences/permissions", async () => {
    const owner = await getOrCreateLocalOwner();
    await PreferencesModel.create({ userId: owner._id });

    const guardedApp = express();
    guardedApp.post("/guarded-submit", requirePermission("submitApplication"), (_req, res) => {
      res.status(200).json({ ok: true });
    });

    const blockedRes = await request(guardedApp).post("/guarded-submit");
    expect(blockedRes.status).toBe(403);

    const toggleRes = await request(app)
      .patch("/api/v1/preferences/permissions")
      .send({ submitApplication: true });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.data.permissions.submitApplication).toBe(true);

    const allowedRes = await request(guardedApp).post("/guarded-submit");
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.body.ok).toBe(true);
  });

  it("runs a real headless Playwright persistent context with active route domain allowlist blocking", async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html><body><h1>Mock Portal Home</h1></body></html>");
    });

    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 4100;

    try {
      const authRes = await request(app)
        .post("/api/v1/browser/authorize/browser_mock")
        .send({
          loginUrl: `http://127.0.0.1:${port}/`,
          allowedDomains: ["127.0.0.1"],
          headless: true,
        });
      expect(authRes.status).toBe(200);
      expect(authRes.body.data.status).toBe("Connected");

      const allowedNav = await request(app)
        .post("/api/v1/browser/check-navigation/browser_mock")
        .send({ url: `http://127.0.0.1:${port}/`, inspectLivePage: true });
      expect(allowedNav.status).toBe(200);
      expect(allowedNav.body.data.allowed).toBe(true);

      const blockedNav = await request(app)
        .post("/api/v1/browser/check-navigation/browser_mock")
        .send({ url: "https://example.com", inspectLivePage: true });
      expect(blockedNav.status).toBe(200);
      expect(blockedNav.body.data.allowed).toBe(false);
      expect(blockedNav.body.data.pauseReason).toBe("DOMAIN_BLOCKED");

      const stopRes = await request(app).post("/api/v1/system/emergency-stop");
      expect(stopRes.status).toBe(200);
      expect(stopRes.body.data.closedContextsCount).toBe(1);
    } finally {
      await request(app)
        .post("/api/v1/system/emergency-resume")
        .catch(() => null);
      await request(app)
        .post("/api/v1/browser/revoke/browser_mock")
        .catch(() => null);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
