import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { redactSensitiveData } from "../src/utils/logger.js";

describe("env validation & secret redaction", () => {
  const validBase = {
    NODE_ENV: "test",
    PORT: "4000",
    FRONTEND_URL: "http://localhost:5173",
    MONGO_URI: "mongodb://127.0.0.1:27017/careerpilot_test",
    JWT_SECRET: "a".repeat(32),
    ENCRYPTION_KEY: "b".repeat(64),
  };

  it("parses valid Phase 1 environment variables without requiring later-phase keys", () => {
    const parsed = parseEnv(validBase);
    expect(parsed.PORT).toBe(4000);
    expect(parsed.GEMINI_API_KEY).toBeUndefined();
  });

  it("rejects short JWT_SECRET or malformed ENCRYPTION_KEY", () => {
    expect(() => parseEnv({ ...validBase, JWT_SECRET: "short" })).toThrow(/JWT_SECRET/);
    expect(() => parseEnv({ ...validBase, ENCRYPTION_KEY: "not-hex" })).toThrow(/ENCRYPTION_KEY/);
  });

  it("redacts sensitive keys from log metadata", () => {
    const redacted = redactSensitiveData({
      user: "owner",
      authorization: "Bearer secret",
      nested: { refresh_token: "rt_123", safe: "ok" },
    }) as Record<string, unknown>;
    expect(redacted.authorization).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).refresh_token).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).safe).toBe("ok");
  });
});
