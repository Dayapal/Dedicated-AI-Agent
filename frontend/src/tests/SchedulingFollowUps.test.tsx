import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DASHBOARD_MODULES,
  type ApplicationDto,
  type FollowUpDto,
  type InterviewDto,
  type SchedulerOverviewDto,
} from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const SAMPLE_APP: ApplicationDto = {
  _id: "app-14",
  internalApplicationId: "APP-0001",
  jobId: "job-14",
  internalJobId: "JOB-2026-1401",
  companyName: "CloudScale",
  jobTitle: "Full Stack TypeScript Engineer",
  jobLocation: "Bengaluru",
  salaryDisplay: "Not Disclosed",
  originalJobUrl: "https://boards.greenhouse.io/cloudscale/jobs/1401",
  directApplicationUrl: "https://boards.greenhouse.io/cloudscale/jobs/1401",
  resumeId: "res-14",
  resumeVersionLabel: "v6-approved",
  coverLetterText: "Cover letter.",
  coverLetterStatus: "Approved",
  screeningAnswers: [],
  unansweredQuestions: [],
  submissionMode: "OfficialATS",
  applicationConfirmation: "User Confirmed",
  applicationStatus: "Applied",
  approvalId: null,
  approvalStatus: null,
  appliedAt: "2026-12-18T10:00:00.000Z",
  recruiterResponse: "No Response",
  finalOutcome: "Pending",
  notes: "",
  preparedMode: "deterministic",
  createdAt: "2026-12-18T10:00:00.000Z",
  updatedAt: "2026-12-18T10:00:00.000Z",
};

const SAMPLE_INTERVIEW: InterviewDto = {
  _id: "iv-14",
  internalInterviewId: "INT-0001",
  applicationId: "app-14",
  internalApplicationId: "APP-0001",
  jobId: "job-14",
  internalJobId: "JOB-2026-1401",
  companyName: "CloudScale",
  jobTitle: "Full Stack TypeScript Engineer",
  recruiterContactId: null,
  recruiterName: "Meera Nair",
  interviewDate: "2026-12-26",
  interviewTime: "11:00",
  timeZone: "IST",
  interviewMode: "Video",
  interviewRound: "Technical Round 1",
  locationOrAddress: "",
  meetingLink: "https://meet.example.com/1401",
  interviewStatus: "Scheduled",
  preparationTopics: ["Core verified strengths to highlight: TypeScript, React."],
  feedback: "",
  nextRound: "",
  finalResult: "Pending",
  notes: "",
  createdAt: "2026-12-21T10:00:00.000Z",
  updatedAt: "2026-12-21T10:00:00.000Z",
};

const SAMPLE_FOLLOWUP: FollowUpDto = {
  _id: "fu-14",
  internalFollowUpId: "FUP-0001",
  applicationId: "app-14",
  internalApplicationId: "APP-0001",
  jobId: "job-14",
  internalJobId: "JOB-2026-1401",
  companyName: "CloudScale",
  jobTitle: "Full Stack TypeScript Engineer",
  recruiterContactId: null,
  recruiterName: "Meera Nair",
  applicationDate: "2026-12-18",
  lastContactDate: "2026-12-18",
  nextFollowUpDate: "2026-12-21",
  followUpMethod: "Email",
  followUpDraft: "",
  followUpStatus: "Due",
  stopReason: "",
  recruiterResponse: "No Response",
  notes: "",
  createdAt: "2026-12-21T10:00:00.000Z",
  updatedAt: "2026-12-21T10:00:00.000Z",
};

const SAMPLE_SCHED_OVERVIEW: SchedulerOverviewDto = {
  redisStatus: "not_configured",
  workerOnline: false,
  activeEngine: "offline-fallback",
  lastHealthCheckAt: "2026-12-21T10:00:00.000Z",
  workerError: "REDIS_URL is not configured; using node-cron + MongoDB persistence fallback.",
  schedules: [
    {
      _id: "sched-1",
      taskKey: "daily_discovery",
      label: "Daily ATS Job Discovery & Matching",
      cronExpression: "0 9 * * *",
      enabled: false,
      paused: false,
      maxJobsPerRun: 25,
      maxAttempts: 3,
      greenhouseBoards: [],
      leverSites: [],
      lastRunAt: null,
      nextRunAt: null,
      lastStatus: "Idle",
      lastError: "",
      lastSummary: "",
      attemptCount: 0,
    },
  ],
  dailySummary: {
    generatedAt: "2026-12-21T10:00:00.000Z",
    totalJobs: 4,
    newJobsLast24h: 2,
    applicationsReadyForReview: 1,
    applicationsSubmitted: 1,
    interviewsScheduled: 1,
    followUpsDue: 1,
    followUpsStopped: 0,
    sheetsConflicts: 0,
  },
};

describe("Phase 14 Interviews, Follow-ups & Schedules Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockResolvedValue({
      currentPhase: 14,
      operatingMode: "Review Mode",
      emergencyStopSupported: true,
      emergencyStopActive: false,
      modules: DASHBOARD_MODULES,
    });
    vi.spyOn(apiClient, "listApplications").mockResolvedValue([SAMPLE_APP]);
  });

  it("schedules an interview and displays verified preparation topics on /interviews", async () => {
    vi.spyOn(apiClient, "listInterviews").mockResolvedValue([]);
    const createSpy = vi.spyOn(apiClient, "createInterview").mockResolvedValue(SAMPLE_INTERVIEW);

    render(
      <MemoryRouter initialEntries={["/interviews"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Schedule Interview/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Schedule Interview/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          applicationId: "app-14",
          generatePrepTopics: true,
        }),
      );
      expect(screen.getByText("INT-0001")).toBeInTheDocument();
      expect(
        screen.getByText(/Core verified strengths to highlight: TypeScript, React\./i),
      ).toBeInTheDocument();
    });
  });

  it("renders worker health, pauses a schedule, and generates a follow-up draft on /follow-ups", async () => {
    vi.spyOn(apiClient, "listFollowUps").mockResolvedValue([SAMPLE_FOLLOWUP]);
    vi.spyOn(apiClient, "getSchedulerOverview").mockResolvedValue(SAMPLE_SCHED_OVERVIEW);
    const pauseSpy = vi.spyOn(apiClient, "pauseSchedule").mockResolvedValue({
      ...SAMPLE_SCHED_OVERVIEW.schedules[0]!,
      paused: true,
      lastStatus: "Paused",
    });
    const draftSpy = vi.spyOn(apiClient, "generateFollowUpDraft").mockResolvedValue({
      ...SAMPLE_FOLLOWUP,
      followUpStatus: "Draft Ready",
      followUpDraft: "Hello Meera Nair, kindly following up on APP-0001.",
    });

    render(
      <MemoryRouter initialEntries={["/follow-ups"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Worker Offline \(offline-fallback\)/i)).toBeInTheDocument();
      expect(screen.getByText("FUP-0001")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Pause$/i }));
    await waitFor(() => {
      expect(pauseSpy).toHaveBeenCalledWith("daily_discovery");
    });

    fireEvent.click(screen.getByRole("button", { name: /Generate Follow-up Draft/i }));
    await waitFor(() => {
      expect(draftSpy).toHaveBeenCalledWith("fu-14", {});
      expect(
        screen.getByText(/Hello Meera Nair, kindly following up on APP-0001\./i),
      ).toBeInTheDocument();
    });
  });
});
