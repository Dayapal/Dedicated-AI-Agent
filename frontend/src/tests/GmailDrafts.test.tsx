import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DASHBOARD_MODULES, type CommunicationDraftDto, type JobDto } from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const SAMPLE_JOB: JobDto = {
  _id: "job-11",
  internalJobId: "JOB-2026-1101",
  companyName: "CloudScale",
  companyWebsite: "Not Available",
  companyCareersPage: "Not Available",
  companyLinkedinUrl: "Not Available",
  jobTitle: "Full Stack TypeScript Engineer",
  externalJobId: "1101",
  jobSource: "Greenhouse",
  jobLocation: "Bengaluru",
  workMode: "Hybrid",
  employmentType: "Full-time",
  minSalary: null,
  maxSalary: null,
  salaryDisplay: "Not Disclosed",
  salaryCurrency: "Not Disclosed",
  minExperienceYears: 2,
  maxExperienceYears: 4,
  requiredExperienceDisplay: "2–4 years",
  requiredQualification: "Not Disclosed",
  requiredSkills: ["TypeScript"],
  preferredSkills: [],
  jobDescription: "Build APIs.",
  jobResponsibilities: [],
  jobPostingDate: "Not Disclosed",
  applicationDeadline: "Not Disclosed",
  originalJobUrl: "https://boards.greenhouse.io/cloudscale/jobs/1101",
  directApplicationUrl: "https://boards.greenhouse.io/cloudscale/jobs/1101",
  jobAvailability: "Active",
  priority: "Medium",
  applicationStatus: "Ready for Review",
  dateDiscovered: "2026-12-20T10:00:00.000Z",
  lastVerifiedAt: null,
  notes: "",
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
};

const CREATED_DRAFT: CommunicationDraftDto = {
  _id: "draft-11",
  internalDraftId: "EML-0001",
  channel: "gmail",
  jobId: "job-11",
  internalJobId: "JOB-2026-1101",
  companyName: "CloudScale",
  jobTitle: "Full Stack TypeScript Engineer",
  applicationId: null,
  recruiterContactId: null,
  recruiterName: "Meera Nair",
  recipientAddressOrPhone: "meera@cloudscale.example.com",
  subject: "Application for Full Stack TypeScript Engineer (JOB-2026-1101) — Aarav Sharma",
  bodyText: "Hello Meera Nair,\nAttached is my approved resume.",
  resumeVersionLabel: "v3-approved",
  resumeAttached: true,
  gmailDraftId: "r-draft-1101",
  whatsappClickToChatUrl: null,
  draftStatus: "Created in Gmail",
  sentStatus: "Not Sent",
  contactedAt: null,
  responseStatus: "No Response",
  followUpDate: null,
  notes: "",
  lastError: null,
  createdAt: "2026-12-20T12:00:00.000Z",
  updatedAt: "2026-12-20T12:00:00.000Z",
};

describe("Phase 11 Gmail Drafts Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockResolvedValue({
      currentPhase: 11,
      operatingMode: "Review Mode",
      emergencyStopSupported: true,
      emergencyStopActive: false,
      modules: DASHBOARD_MODULES,
    });
  });

  it("generates a Gmail draft with resume attachment and supports manual sent-status marking", async () => {
    vi.spyOn(apiClient, "listGmailDrafts").mockResolvedValue([]);
    vi.spyOn(apiClient, "listJobs").mockResolvedValue({
      jobs: [SAMPLE_JOB],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    const genSpy = vi.spyOn(apiClient, "generateGmailDraft").mockResolvedValue(CREATED_DRAFT);
    const updateSpy = vi.spyOn(apiClient, "updateDraftStatus").mockResolvedValue({
      ...CREATED_DRAFT,
      sentStatus: "User Marked Sent",
      contactedAt: "2026-12-20T13:00:00.000Z",
    });

    render(
      <MemoryRouter initialEntries={["/drafts/gmail"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Create Gmail Draft/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Verified Recipient Email/i), {
      target: { value: "meera@cloudscale.example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Create Gmail Draft/i }));

    await waitFor(() => {
      expect(genSpy).toHaveBeenCalledWith(
        "job-11",
        expect.objectContaining({
          recipientEmail: "meera@cloudscale.example.com",
          attachResume: true,
          createInGmail: true,
        }),
      );
      expect(screen.getByText("EML-0001")).toBeInTheDocument();
      expect(screen.getByText("Not Sent")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Mark Sent Manually/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("draft-11", { sentStatus: "User Marked Sent" });
      expect(screen.getByText("User Marked Sent")).toBeInTheDocument();
    });
  });

  it("shows Reconnect Google OAuth prompt when draft generation fails due to expired OAuth", async () => {
    vi.spyOn(apiClient, "listGmailDrafts").mockResolvedValue([]);
    vi.spyOn(apiClient, "listJobs").mockResolvedValue({
      jobs: [SAMPLE_JOB],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    vi.spyOn(apiClient, "generateGmailDraft").mockRejectedValue(
      new Error("Google OAuth session expired during Gmail draft creation. Please reconnect."),
    );

    render(
      <MemoryRouter initialEntries={["/drafts/gmail"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Create Gmail Draft/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Create Gmail Draft/i }));

    await waitFor(() => {
      expect(screen.getByRole("link", { name: /Reconnect Google OAuth/i })).toBeInTheDocument();
    });
  });
});
