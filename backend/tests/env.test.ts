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

  it("parses valid Phase 1-3 environment variables with safe AI defaults", () => {
    const parsed = parseEnv(validBase);
    expect(parsed.PORT).toBe(4000);
    expect(parsed.GEMINI_API_KEY).toBeUndefined();
    expect(parsed.GEMINI_MODEL).toBe("gemini-2.5-flash");
    expect(parsed.AI_ENABLED).toBe(true);
    expect(parsed.AI_REQUEST_TIMEOUT_MS).toBe(30000);
    expect(parsed.AI_MAX_RETRIES).toBe(2);
    expect(parsed.AI_MAX_OUTPUT_TOKENS).toBe(4096);
  });

  it("parses explicit AI configuration flags and rejects out-of-range values", () => {
    const disabled = parseEnv({
      ...validBase,
      AI_ENABLED: "false",
      AI_MAX_RETRIES: "3",
      AI_REQUEST_TIMEOUT_MS: "15000",
      AI_MAX_OUTPUT_TOKENS: "2048",
    });
    expect(disabled.AI_ENABLED).toBe(false);
    expect(disabled.AI_MAX_RETRIES).toBe(3);
    expect(disabled.AI_REQUEST_TIMEOUT_MS).toBe(15000);
    expect(disabled.AI_MAX_OUTPUT_TOKENS).toBe(2048);

    expect(() => parseEnv({ ...validBase, AI_MAX_RETRIES: "99" })).toThrow(/AI_MAX_RETRIES/);
    expect(() => parseEnv({ ...validBase, AI_REQUEST_TIMEOUT_MS: "50" })).toThrow(
      /AI_REQUEST_TIMEOUT_MS/,
    );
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
