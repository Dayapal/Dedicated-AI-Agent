import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DASHBOARD_MODULES, type CommunicationDraftDto, type JobDto } from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const SAMPLE_JOB: JobDto = {
  _id: "job-12",
  internalJobId: "JOB-2026-1201",
  companyName: "CloudScale",
  companyWebsite: "Not Available",
  companyCareersPage: "Not Available",
  companyLinkedinUrl: "Not Available",
  jobTitle: "Senior TypeScript Engineer",
  externalJobId: "1201",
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
  originalJobUrl: "https://boards.greenhouse.io/cloudscale/jobs/1201",
  directApplicationUrl: "https://boards.greenhouse.io/cloudscale/jobs/1201",
  jobAvailability: "Active",
  priority: "Medium",
  applicationStatus: "Ready for Review",
  dateDiscovered: "2026-12-20T10:00:00.000Z",
  lastVerifiedAt: null,
  notes: "",
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
};

const CREATED_WA_DRAFT: CommunicationDraftDto = {
  _id: "draft-12",
  internalDraftId: "WAD-0001",
  channel: "whatsapp",
  jobId: "job-12",
  internalJobId: "JOB-2026-1201",
  companyName: "CloudScale",
  jobTitle: "Senior TypeScript Engineer",
  applicationId: null,
  recruiterContactId: null,
  recruiterName: "Meera Nair",
  recipientAddressOrPhone: "919876543210",
  subject: "",
  bodyText: "Hello Meera Nair, checking in on JOB-2026-1201.",
  resumeVersionLabel: "v4-approved",
  resumeAttached: false,
  gmailDraftId: null,
  whatsappClickToChatUrl:
    "https://wa.me/919876543210?text=Hello%20Meera%20Nair%2C%20checking%20in%20on%20JOB-2026-1201.",
  draftStatus: "Ready to Open",
  sentStatus: "Not Sent",
  contactedAt: null,
  responseStatus: "No Response",
  followUpDate: null,
  notes: "",
  lastError: null,
  createdAt: "2026-12-20T12:00:00.000Z",
  updatedAt: "2026-12-20T12:00:00.000Z",
};

describe("Phase 12 WhatsApp Drafts Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockResolvedValue({
      currentPhase: 12,
      operatingMode: "Review Mode",
      emergencyStopSupported: true,
      emergencyStopActive: false,
      modules: DASHBOARD_MODULES,
    });
  });

  it("generates a WhatsApp wa.me click-to-chat draft and supports manual sent-status toggle", async () => {
    vi.spyOn(apiClient, "listWhatsappDrafts").mockResolvedValue([]);
    vi.spyOn(apiClient, "listJobs").mockResolvedValue({
      jobs: [SAMPLE_JOB],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    const genSpy = vi.spyOn(apiClient, "generateWhatsappDraft").mockResolvedValue(CREATED_WA_DRAFT);
    const updateSpy = vi.spyOn(apiClient, "updateDraftStatus").mockResolvedValue({
      ...CREATED_WA_DRAFT,
      sentStatus: "User Marked Sent",
      contactedAt: "2026-12-20T13:00:00.000Z",
    });

    render(
      <MemoryRouter initialEntries={["/drafts/whatsapp"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Generate WhatsApp Draft/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Verified Recruitment Phone/i), {
      target: { value: "+91 98765-43210" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Generate WhatsApp Draft/i }));

    await waitFor(() => {
      expect(genSpy).toHaveBeenCalledWith(
        "job-12",
        expect.objectContaining({
          recipientPhone: "+91 98765-43210",
        }),
      );
      expect(screen.getByText("WAD-0001")).toBeInTheDocument();
      expect(screen.getByText("Not Sent")).toBeInTheDocument();
      const openLink = screen.getByRole("link", { name: /Open in WhatsApp/i });
      expect(openLink).toHaveAttribute("href", CREATED_WA_DRAFT.whatsappClickToChatUrl);
    });

    fireEvent.click(screen.getByRole("button", { name: /Mark Sent Manually/i }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith("draft-12", { sentStatus: "User Marked Sent" });
      expect(screen.getByText("User Marked Sent")).toBeInTheDocument();
    });
  });

  it("displays an error alert when generating without a verified phone number", async () => {
    vi.spyOn(apiClient, "listWhatsappDrafts").mockResolvedValue([]);
    vi.spyOn(apiClient, "listJobs").mockResolvedValue({
      jobs: [SAMPLE_JOB],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    vi.spyOn(apiClient, "generateWhatsappDraft").mockRejectedValue(
      new Error("No verified recruitment phone number is available for JOB-2026-1201."),
    );

    render(
      <MemoryRouter initialEntries={["/drafts/whatsapp"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Generate WhatsApp Draft/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Generate WhatsApp Draft/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        /No verified recruitment phone number is available/i,
      );
    });
  });
});
