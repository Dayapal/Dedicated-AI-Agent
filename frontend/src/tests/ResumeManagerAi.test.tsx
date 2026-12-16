import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ResumeAiProposal, ResumeDto } from "@careerpilot/shared";
import { ResumeManagerPage } from "../pages/ResumeManagerPage";
import { apiClient } from "../services/apiClient";

const BASE_RESUME: ResumeDto = {
  _id: "res-1",
  versionLabel: "v1-local",
  fileName: "resume.pdf",
  fileSizeBytes: 24576,
  fileSha256: "abcdef1234567890",
  extractedRawText:
    "Aarav Sharma\naarav@example.com\nFull Stack Developer - Acme Systems (2023 - Present)",
  structuredData: {
    personalDetails: {
      fullName: "Aarav Sharma",
      email: "aarav@example.com",
      phone: "",
      location: "",
      headline: "",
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
  aiProposal: null,
  verificationStatus: "Approved",
  isActiveApproved: true,
  parseSource: "local-deterministic",
  extractionWarning: null,
  approvedAt: new Date().toISOString(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const SAMPLE_PROPOSAL: ResumeAiProposal = {
  status: "Pending Review",
  proposedStructuredData: {
    ...BASE_RESUME.structuredData,
    personalDetails: {
      ...BASE_RESUME.structuredData.personalDetails,
      location: "Bengaluru",
      headline: "Full Stack Developer",
      summary: "TypeScript & Node.js engineer.",
    },
    professionalExperience: [
      {
        company: "Acme Systems",
        role: "Full Stack Developer",
        location: "Bengaluru",
        startDate: "2023",
        endDate: "",
        isCurrent: true,
        highlights: ["Built REST APIs"],
        dateAmbiguous: true,
      },
    ],
  },
  missingInformation: ["Phone number missing."],
  ambiguousInformation: ["Start month at Acme Systems is not specified."],
  unsupportedWarnings: [],
  supportingExcerpts: [
    {
      section: "professionalExperience",
      field: "role",
      excerpt: "Full Stack Developer - Acme Systems (2023 - Present)",
    },
  ],
  promptVersion: "resume-extraction/v1.0.0",
  provider: "mock-gemini",
  model: "gemini-2.5-flash",
  parsedAt: new Date().toISOString(),
  usage: { inputTokens: 200, outputTokens: 100, totalTokens: 300 },
  requestId: "req-ui-1",
};

describe("Phase 3 Resume Manager AI Review UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getAiStatus").mockResolvedValue({
      aiEnabled: true,
      configured: true,
      ready: true,
      provider: "gemini",
      model: "gemini-2.5-flash",
      timeoutMs: 30000,
      maxRetries: 2,
      maxOutputTokens: 4096,
      externalDisclosure: "AI sends extracted text only.",
    });
    vi.spyOn(apiClient, "listResumes").mockResolvedValue([BASE_RESUME]);
  });

  it("shows loading state, error with retry option, and AI proposal comparison with accept/reject controls", async () => {
    let resolveParse:
      ((val: Awaited<ReturnType<typeof apiClient.parseResumeWithAi>>) => void) | null = null;

    const parseSpy = vi
      .spyOn(apiClient, "parseResumeWithAi")
      .mockRejectedValueOnce(new Error("Gemini API rate limit reached. Please retry shortly."))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveParse = resolve;
          }),
      );

    render(
      <MemoryRouter>
        <ResumeManagerPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Parse with AI/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Parse with AI/i }));
    await waitFor(() => {
      expect(screen.getByText(/Gemini API rate limit reached/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: /Retry Parsing/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Retry Parsing/i }));
    await waitFor(() => {
      expect(screen.getByText(/Parsing with AI.../i)).toBeInTheDocument();
    });

    const parsedResume: ResumeDto = {
      ...BASE_RESUME,
      aiProposal: SAMPLE_PROPOSAL,
    };

    resolveParse!({
      resume: parsedResume,
      proposal: SAMPLE_PROPOSAL,
      executionMeta: {
        requestId: "req-ui-1",
        operationName: "resume.parse",
        provider: "mock-gemini",
        model: "gemini-2.5-flash",
        usage: { inputTokens: 200, outputTokens: 100, totalTokens: 300 },
        durationMs: 120,
        status: "success",
        retryCount: 0,
        sanitizedErrorCategory: null,
        timestamp: new Date().toISOString(),
        promptVersion: "resume-extraction/v1.0.0",
      },
    });

    await waitFor(() => {
      expect(
        screen.getByText(/AI Structured Proposal Ready for Manual Review/i),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/Phone number missing\./i)).toBeInTheDocument();
    expect(screen.getByText(/Start month at Acme Systems is not specified\./i)).toBeInTheDocument();

    const rejectSpy = vi.spyOn(apiClient, "rejectResumeAiProposal").mockResolvedValue({
      ...BASE_RESUME,
      aiProposal: { ...SAMPLE_PROPOSAL, status: "Rejected" },
    });

    fireEvent.click(screen.getByRole("button", { name: /^Reject$/i }));
    await waitFor(() => {
      expect(rejectSpy).toHaveBeenCalledWith("res-1");
    });

    expect(parseSpy).toHaveBeenCalledTimes(2);
  });

  it("supports accepting an AI proposal after loading/editing without auto-approving", async () => {
    const resumeWithProposal: ResumeDto = {
      ...BASE_RESUME,
      aiProposal: SAMPLE_PROPOSAL,
    };
    vi.spyOn(apiClient, "listResumes").mockResolvedValue([resumeWithProposal]);

    const acceptSpy = vi.spyOn(apiClient, "acceptResumeAiProposal").mockResolvedValue({
      ...resumeWithProposal,
      structuredData: SAMPLE_PROPOSAL.proposedStructuredData,
      verificationStatus: "Pending Review",
      isActiveApproved: false,
      parseSource: "gemini-ai",
      aiProposal: { ...SAMPLE_PROPOSAL, status: "Accepted" },
    });

    render(
      <MemoryRouter>
        <ResumeManagerPage />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Load into Editor to Edit/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Load into Editor to Edit/i }));
    fireEvent.click(screen.getByRole("button", { name: /Accept Proposal \(Pending Approval\)/i }));

    await waitFor(() => {
      expect(acceptSpy).toHaveBeenCalledWith(
        "res-1",
        expect.objectContaining({
          versionLabel: "v1-local",
          structuredData: SAMPLE_PROPOSAL.proposedStructuredData,
        }),
      );
    });
  });
});
