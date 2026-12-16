import { describe, expect, it } from "vitest";
import { parseResumeWithAi } from "../src/agents/resume/resumeAiParser.js";

const runLive = process.env.RUN_LIVE_GEMINI_TESTS === "true" && Boolean(process.env.GEMINI_API_KEY);

/**
 * Opt-in live Gemini API verification suite.
 * Never executed in routine automated test runs unless RUN_LIVE_GEMINI_TESTS=true
 * and a valid GEMINI_API_KEY are explicitly provided.
 */
describe.skipIf(!runLive)("Phase 3 Live Gemini API Verification (Opt-In)", () => {
  it("parses sample resume text via live @google/genai endpoint", async () => {
    const sampleText = [
      "Priya Nair",
      "priya.nair@example.com | Pune, India",
      "Skills: TypeScript, React, Node.js, PostgreSQL, Docker",
      "Work Experience",
      "Software Engineer | Nimbus Labs | Jan 2023 - Present",
      "- Built TypeScript APIs and React dashboards.",
      "Projects",
      "OpenTask Board | https://github.com/priyanair/opentask",
      "- Personal kanban project built with React and Express.",
      "Education",
      "B.E. Information Technology, Pune University, 2022",
    ].join("\n");

    const { proposal, executionMeta } = await parseResumeWithAi(sampleText);

    expect(executionMeta.status).toBe("success");
    expect(proposal.proposedStructuredData.personalDetails.fullName).toContain("Priya");
    expect(proposal.proposedStructuredData.professionalExperience.length).toBeGreaterThanOrEqual(1);
    expect(proposal.proposedStructuredData.projectsAndAchievements.length).toBeGreaterThanOrEqual(
      1,
    );
  });
});
