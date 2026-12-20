import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DASHBOARD_MODULES, type ApplicationDto } from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const NEEDS_CLARIFICATION_APP: ApplicationDto = {
  _id: "app-1",
  internalApplicationId: "APP-0001",
  jobId: "job-1",
  internalJobId: "JOB-2026-0091",
  companyName: "CloudScale",
  jobTitle: "Full Stack TypeScript Engineer",
  jobLocation: "Bengaluru",
  salaryDisplay: "18–24 LPA",
  originalJobUrl: "https://boards.greenhouse.io/cloudscale/jobs/91",
  directApplicationUrl: "https://boards.greenhouse.io/cloudscale/jobs/91",
  resumeId: "resume-1",
  resumeVersionLabel: "v2-fullstack-ts",
  coverLetterText: "Dear CloudScale Hiring Team,\nApplying with verified TypeScript skills.",
  coverLetterStatus: "Needs Clarification",
  screeningAnswers: [
    {
      key: "full_name",
      question: "Full Name",
      answer: "Aarav Sharma",
      required: true,
      sourceFact: "Candidate Profile: fullName",
      status: "Answered",
    },
    {
      key: "custom_1",
      question: "Why do you want to join CloudScale?",
      answer: "",
      required: true,
      sourceFact: "Missing verified fact — requires user input",
      status: "Needs Clarification",
    },
  ],
  unansweredQuestions: ["Why do you want to join CloudScale?"],
  submissionMode: "ManualHandoff",
  applicationConfirmation: "Pending",
  applicationStatus: "Needs Clarification",
  approvalId: null,
  approvalStatus: null,
  appliedAt: null,
  recruiterResponse: "No Response",
  finalOutcome: "Pending",
  notes: "",
  preparedMode: "deterministic",
  createdAt: "2026-12-20T12:00:00.000Z",
  updatedAt: "2026-12-20T12:00:00.000Z",
};

describe("Phase 9 Application Queue Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockResolvedValue({
      currentPhase: 9,
      operatingMode: "Review Mode",
      emergencyStopSupported: true,
      emergencyStopActive: false,
      modules: DASHBOARD_MODULES,
    });
  });

  it("clarifies unanswered questions, approves review package, and confirms manual submission", async () => {
    const readyApp: ApplicationDto = {
      ...NEEDS_CLARIFICATION_APP,
      coverLetterStatus: "Drafted",
      applicationStatus: "Ready for Review",
      unansweredQuestions: [],
      screeningAnswers: [
        NEEDS_CLARIFICATION_APP.screeningAnswers[0]!,
        {
          key: "custom_1",
          question: "Why do you want to join CloudScale?",
          answer: "Excited about your TypeScript platform.",
          required: true,
          sourceFact: "User Clarification",
          status: "Answered",
        },
      ],
    };
    const approvedApp: ApplicationDto = {
      ...readyApp,
      coverLetterStatus: "Approved",
      approvalId: "appr-1",
      approvalStatus: "Approved",
    };
    const appliedApp: ApplicationDto = {
      ...approvedApp,
      applicationConfirmation: "User Confirmed",
      applicationStatus: "Applied",
      appliedAt: "2026-12-20T13:00:00.000Z",
    };

    vi.spyOn(apiClient, "listApplications").mockResolvedValue([NEEDS_CLARIFICATION_APP]);
    const clarifySpy = vi.spyOn(apiClient, "clarifyApplication").mockResolvedValue(readyApp);
    const approveSpy = vi.spyOn(apiClient, "approveApplication").mockResolvedValue(approvedApp);
    const confirmSpy = vi
      .spyOn(apiClient, "confirmApplicationSubmitted")
      .mockResolvedValue(appliedApp);

    render(
      <MemoryRouter initialEntries={["/applications/queue"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Clarification Required:")).toBeInTheDocument();
    });

    const approveBtn = screen.getByRole("button", { name: /Approve Review Package/i });
    expect(approveBtn).toBeDisabled();

    const qInput = screen.getByLabelText("Why do you want to join CloudScale?");
    fireEvent.change(qInput, { target: { value: "Excited about your TypeScript platform." } });
    fireEvent.click(screen.getByRole("button", { name: /Save Answers & Draft/i }));

    await waitFor(() => {
      expect(clarifySpy).toHaveBeenCalled();
      expect(screen.getByRole("button", { name: /Approve Review Package/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole("button", { name: /Approve Review Package/i }));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith("app-1", expect.any(Object));
      expect(screen.getByText("Package Approved")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Confirm Submitted \(Applied\)/i }));
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledWith("app-1", expect.any(Object));
      expect(screen.getByText(/recorded as Applied/i)).toBeInTheDocument();
    });
  });
});
