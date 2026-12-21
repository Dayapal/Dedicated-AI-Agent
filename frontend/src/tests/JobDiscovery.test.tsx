import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JobDto } from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const SAMPLE_JOB: JobDto = {
  _id: "job-1",
  internalJobId: "JOB-2026-0001",
  companyName: "Acme Systems",
  companyWebsite: "Not Available",
  companyCareersPage: "https://boards.greenhouse.io/acme",
  companyLinkedinUrl: "Not Available",
  jobTitle: "Full Stack TypeScript Engineer",
  externalJobId: "901",
  jobSource: "Greenhouse",
  jobLocation: "Bengaluru / Remote",
  workMode: "Remote",
  employmentType: "Full-time",
  minSalary: null,
  maxSalary: null,
  salaryDisplay: "Not Disclosed",
  salaryCurrency: "Not Disclosed",
  minExperienceYears: 2,
  maxExperienceYears: 5,
  requiredExperienceDisplay: "2–5 years",
  requiredQualification: "B.Tech Computer Science",
  requiredSkills: ["TypeScript", "React", "Node.js", "MongoDB"],
  preferredSkills: [],
  jobDescription: "Build TypeScript full-stack applications.",
  jobResponsibilities: ["Build REST APIs"],
  jobPostingDate: "2026-12-10",
  applicationDeadline: "Not Disclosed",
  originalJobUrl: "https://boards.greenhouse.io/acme/jobs/901",
  directApplicationUrl: "https://boards.greenhouse.io/acme/jobs/901",
  jobAvailability: "Active",
  priority: "Medium",
  applicationStatus: "Discovered",
  dateDiscovered: "2026-12-15T10:00:00.000Z",
  lastVerifiedAt: "2026-12-15T10:00:00.000Z",
  notes: "",
  createdAt: "2026-12-15T10:00:00.000Z",
  updatedAt: "2026-12-15T10:00:00.000Z",
};

describe("Phase 4 Job Discovery Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockRejectedValue(new Error("offline"));
  });

  it("renders Job Search page and runs ATS discovery", async () => {
    const discoverSpy = vi.spyOn(apiClient, "discoverJobs").mockResolvedValue({
      discovered: 1,
      created: 1,
      updated: 0,
      skipped: 0,
      errors: [],
      jobs: [SAMPLE_JOB],
    });

    render(
      <MemoryRouter initialEntries={["/job-search"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /Job Search & Import/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Greenhouse Board Tokens/i), {
      target: { value: "acme" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Discover Jobs/i }));

    await waitFor(() => {
      expect(discoverSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          greenhouseBoards: ["acme"],
        }),
      );
    });
    expect(
      screen.getByText(/Discovery complete: 1 found, 1 created, 0 updated/i),
    ).toBeInTheDocument();
    expect(screen.getByText("Full Stack TypeScript Engineer")).toBeInTheDocument();
  });

  it("renders All Jobs page with filters and availability verification", async () => {
    vi.spyOn(apiClient, "listJobs").mockResolvedValue({
      jobs: [SAMPLE_JOB],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    const verifySpy = vi.spyOn(apiClient, "verifyJobAvailability").mockResolvedValue({
      job: { ...SAMPLE_JOB, jobAvailability: "Active" },
      reason: "Checked Greenhouse official board.",
    });

    render(
      <MemoryRouter initialEntries={["/jobs"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /All Jobs \(1\)/i })).toBeInTheDocument();
    });

    expect(screen.getByText("Full Stack TypeScript Engineer")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Verify$/i }));

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith("job-1");
    });
  });

  it("renders Job Details page and saves editable tracking fields", async () => {
    vi.spyOn(apiClient, "getJob").mockResolvedValue(SAMPLE_JOB);
    const updateSpy = vi.spyOn(apiClient, "updateJob").mockResolvedValue({
      ...SAMPLE_JOB,
      priority: "High",
      notes: "Great match",
    });

    render(
      <MemoryRouter initialEntries={["/jobs/details?id=job-1"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Full Stack TypeScript Engineer" }),
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/Not Disclosed \(Not Disclosed\)/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Priority/i), { target: { value: "High" } });
    fireEvent.change(screen.getByLabelText(/Notes/i), { target: { value: "Great match" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        "job-1",
        expect.objectContaining({ priority: "High", notes: "Great match" }),
      );
    });
  });
});
