import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DASHBOARD_MODULES, type ApplicationDto } from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const APPLIED_APP: ApplicationDto = {
  _id: "app-10",
  internalApplicationId: "APP-0010",
  jobId: "job-10",
  internalJobId: "JOB-2026-1001",
  companyName: "MockCorp",
  jobTitle: "Full Stack Engineer",
  jobLocation: "Bengaluru",
  salaryDisplay: "20 LPA",
  originalJobUrl: "http://127.0.0.1:4100/jobs/demo-role/apply",
  directApplicationUrl: "http://127.0.0.1:4100/jobs/demo-role/apply",
  resumeId: "resume-10",
  resumeVersionLabel: "v3-approved",
  coverLetterText: "Dear MockCorp Hiring Team,\nTruthful cover letter.",
  coverLetterStatus: "Approved",
  screeningAnswers: [],
  unansweredQuestions: [],
  submissionMode: "BrowserAssistant",
  applicationConfirmation: "Verified Receipt",
  applicationStatus: "Applied",
  approvalId: "appr-10",
  approvalStatus: "Approved",
  appliedAt: "2026-12-20T14:00:00.000Z",
  recruiterResponse: "No Response",
  finalOutcome: "Pending",
  notes: "Receipt ID: MOCK-RCPT-AB12",
  preparedMode: "deterministic",
  createdAt: "2026-12-20T13:00:00.000Z",
  updatedAt: "2026-12-20T14:00:00.000Z",
};

describe("Phase 10 Applied Jobs & Browser Form Fill UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockResolvedValue({
      currentPhase: 10,
      operatingMode: "Review Mode",
      emergencyStopSupported: true,
      emergencyStopActive: false,
      modules: DASHBOARD_MODULES,
    });
  });

  it("renders Applied Jobs page with confirmed submission receipt details", async () => {
    vi.spyOn(apiClient, "listApplications").mockResolvedValue([APPLIED_APP]);

    render(
      <MemoryRouter initialEntries={["/applications/applied"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Applied Jobs \(1\)/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/Applied \(Verified Receipt\)/i)).toBeInTheDocument();
    expect(screen.getByText(/MOCK-RCPT-AB12/i)).toBeInTheDocument();
  });

  it("triggers Playwright Fill Form (Review Pause) on Application Queue page", async () => {
    const readyApp: ApplicationDto = {
      ...APPLIED_APP,
      applicationConfirmation: "Pending",
      applicationStatus: "Ready for Review",
      appliedAt: null,
      notes: "",
    };
    vi.spyOn(apiClient, "listApplications").mockResolvedValue([readyApp]);
    const fillSpy = vi.spyOn(apiClient, "fillBrowserForm").mockResolvedValue({
      applicationId: "app-10",
      internalApplicationId: "APP-0010",
      platform: "browser_mock",
      targetUrl: "http://127.0.0.1:4100/jobs/demo-role/apply",
      status: "PausedForReview",
      pauseReason: "REVIEW_GATE",
      stepsCompleted: 3,
      filledFields: [
        {
          step: 1,
          fieldName: "Full Name",
          fieldType: "text",
          valuePreview: "Aarav Sharma",
          sourceFact: "Candidate Profile: fullName",
        },
      ],
      unknownFields: [],
      validationErrors: [],
      receiptId: null,
      submitted: false,
      detail: "Filled 10 fields across 3 step(s) and paused at final submission review gate.",
    });

    render(
      <MemoryRouter initialEntries={["/applications/queue"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Fill Form \(Review Pause\)/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Fill Form \(Review Pause\)/i }));

    await waitFor(() => {
      expect(fillSpy).toHaveBeenCalledWith("app-10", expect.objectContaining({ submit: false }));
      expect(screen.getByText("PausedForReview")).toBeInTheDocument();
    });
  });
});
