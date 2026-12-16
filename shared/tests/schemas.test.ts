import { describe, expect, it } from "vitest";
import {
  DASHBOARD_MODULES,
  healthResponseDataSchema,
  matchingWeightsSchema,
  preferencesInputSchema,
} from "../src/index.js";

describe("shared contracts", () => {
  it("defines all 20 planned dashboard routes", () => {
    expect(DASHBOARD_MODULES).toHaveLength(20);
    const uniquePaths = new Set(DASHBOARD_MODULES.map((m) => m.path));
    expect(uniquePaths.size).toBe(20);
  });

  it("validates a Phase 2 health payload", () => {
    const parsed = healthResponseDataSchema.safeParse({
      service: "careerpilot-backend",
      status: "ok",
      phase: 2,
      timestamp: new Date().toISOString(),
      uptimeSeconds: 12.5,
      environment: "test",
      database: { status: "connected", name: "careerpilot" },
      integrations: {
        gemini: "not_configured",
        googleOAuth: "not_configured",
        redis: "not_configured",
      },
    });
    expect(parsed.success).toBe(true);
  });

  it("enforces matching weights summing to 100", () => {
    expect(
      matchingWeightsSchema.safeParse({
        skills: 40,
        experience: 25,
        location: 15,
        role: 10,
        salary: 10,
      }).success,
    ).toBe(true);

    expect(
      matchingWeightsSchema.safeParse({
        skills: 50,
        experience: 25,
        location: 15,
        role: 10,
        salary: 10,
      }).success,
    ).toBe(false);

    const defaults = preferencesInputSchema.parse({});
    expect(defaults.permissions.submitApplication).toBe(false);
  });
});
