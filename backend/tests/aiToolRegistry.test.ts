import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { preferencesInputSchema } from "@careerpilot/shared";
import { AiService } from "../src/integrations/ai/aiExecutor.js";
import { MockAiProvider } from "../src/integrations/ai/mockAiProvider.js";
import {
  createCareerPilotToolRegistry,
  runReadOnlyCandidateAssistant,
} from "../src/integrations/ai/tools/candidateReadTools.js";
import { CandidateProfileModel } from "../src/models/CandidateProfile.js";
import { ResumeModel } from "../src/models/Resume.js";
import { getOrCreateLocalOwner } from "../src/models/User.js";

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/careerpilot_phase3_tools_test";

beforeAll(async () => {
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = TEST_MONGO_URI;
  process.env.JWT_SECRET = "test-jwt-secret-key-minimum-32-characters";
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  const { connectDatabase } = await import("../src/config/db.js");
  await connectDatabase(TEST_MONGO_URI);
  await mongoose.connection.dropDatabase();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
});

afterAll(async () => {
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

describe("Phase 3 Controlled AI Tool Registry & Function Calling", () => {
  it("blocks unknown tools, inactive future-phase tools, denied permissions, and invalid arguments", async () => {
    const registry = createCareerPilotToolRegistry();
    const owner = await getOrCreateLocalOwner();
    const defaultPermissions = preferencesInputSchema.parse({}).permissions;
    const context = {
      userId: String(owner._id),
      permissions: defaultPermissions,
      requestId: "req-tool-sec-1",
    };

    await expect(
      registry.executeToolCall("execArbitraryShell", { cmd: "rm -rf /" }, context),
    ).rejects.toMatchObject({ statusCode: 403, code: "UNKNOWN_AI_TOOL" });

    await expect(registry.executeToolCall("searchJobs", {}, context)).rejects.toMatchObject({
      statusCode: 403,
      code: "TOOL_NOT_ACTIVE",
    });

    await expect(
      registry.executeToolCall(
        "getCandidateProfile",
        {},
        {
          ...context,
          permissions: { ...defaultPermissions, readAnalyze: false },
        },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: "TOOL_PERMISSION_DENIED" });

    await expect(
      registry.executeToolCall("getApprovedResume", { includeHighlights: "invalid_bool" }, context),
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_TOOL_ARGUMENTS" });

    await expect(
      registry.executeToolCall("getCandidateProfile", { unexpectedArg: true }, context),
    ).rejects.toMatchObject({ statusCode: 400, code: "INVALID_TOOL_ARGUMENTS" });
  });

  it("executes multi-turn Gemini function calling using read-only approved tools", async () => {
    const owner = await getOrCreateLocalOwner();
    await CandidateProfileModel.create({
      userId: owner._id,
      fullName: "Aarav Sharma",
      email: "aarav@example.com",
      currentLocation: "Bengaluru",
      totalProfessionalExperienceYears: 3,
      skills: {
        frontend: ["React", "TypeScript"],
        backend: ["Node.js"],
        database: ["MongoDB"],
        deployment: ["Docker"],
        other: [],
      },
      verifiedAt: new Date(),
    });

    await ResumeModel.create({
      userId: owner._id,
      versionLabel: "v1-approved",
      fileName: "aarav.pdf",
      storagePath: "/secret/local/path/aarav.pdf",
      fileSha256: "hash123",
      fileSizeBytes: 2048,
      extractedRawText: "Aarav Sharma resume text",
      structuredData: {
        personalDetails: {
          fullName: "Aarav Sharma",
          email: "aarav@example.com",
          phone: "",
          location: "Bengaluru",
          headline: "Full Stack Developer",
        },
        skillsByCategory: {
          frontend: ["React"],
          backend: ["Node.js"],
          database: ["MongoDB"],
          deployment: [],
          other: [],
        },
        professionalExperience: [],
        projectsAndAchievements: [],
        qualificationsAndCertifications: [],
        links: { portfolioUrl: "", linkedinUrl: "", githubUrl: "", otherUrls: [] },
      },
      verificationStatus: "Approved",
      isActiveApproved: true,
      parseSource: "local-deterministic",
      approvedAt: new Date(),
    });

    const mockProvider = new MockAiProvider({
      steps: [
        {
          text: null,
          finishReason: "STOP",
          functionCalls: [
            { id: "call-1", name: "getCandidateProfile", args: {} },
            { id: "call-2", name: "getApprovedResume", args: { includeHighlights: false } },
          ],
          usage: { inputTokens: 100, outputTokens: 25, totalTokens: 125 },
        },
        {
          text: "Candidate Aarav Sharma has 3 years of experience and active resume v1-approved.",
          finishReason: "STOP",
          functionCalls: [],
          usage: { inputTokens: 220, outputTokens: 20, totalTokens: 240 },
        },
      ],
    });

    const service = new AiService({
      provider: mockProvider,
      getSettings: () => ({
        aiEnabled: true,
        model: "gemini-2.5-flash",
        timeoutMs: 5000,
        maxRetries: 1,
        maxOutputTokens: 1024,
        retryBaseDelayMs: 0,
      }),
    });

    const result = await runReadOnlyCandidateAssistant("Summarize the candidate profile.", {
      service,
    });

    expect(result.text).toContain("Aarav Sharma");
    expect(result.toolInvocations).toHaveLength(2);
    expect(result.meta.usage?.totalTokens).toBe(365);
    expect(JSON.stringify(result.toolInvocations)).not.toContain("/secret/local/path");
  });
});
