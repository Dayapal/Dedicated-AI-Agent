import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  INTERNAL_MATCH_SCORE_DISCLAIMER,
  type JobDto,
  type JobMatchDto,
} from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const JOB_ONE: JobDto = {
  _id: "job-701",
  internalJobId: "JOB-2026-0701",
  companyName: "CloudScale Labs",
  companyWebsite: "https://cloudscale.example.com",
  companyCareersPage: "https://cloudscale.example.com/careers",
  companyLinkedinUrl: "Not Available",
  jobTitle: "Full Stack Engineer",
  externalJobId: "cs-701",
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
  requiredQualification: "B.Tech",
  requiredSkills: ["TypeScript", "React", "Node.js", "GraphQL"],
  preferredSkills: [],
  jobDescription: "Build TypeScript services and React dashboards.",
  jobResponsibilities: ["Build APIs"],
  jobPostingDate: "2026-12-18",
  applicationDeadline: "Not Disclosed",
  originalJobUrl: "https://cloudscale.example.com/jobs/701",
  directApplicationUrl: "https://cloudscale.example.com/jobs/701",
  jobAvailability: "Active",
  priority: "Medium",
  applicationStatus: "Discovered",
  dateDiscovered: "2026-12-19T10:00:00.000Z",
  lastVerifiedAt: "2026-12-19T10:00:00.000Z",
  notes: "",
  matchSummary: null,
  createdAt: "2026-12-19T10:00:00.000Z",
  updatedAt: "2026-12-19T10:00:00.000Z",
};

const MATCH_RESULT: JobMatchDto = {
  _id: "match-701",
  jobId: "job-701",
  internalJobId: "JOB-2026-0701",
  resumeId: "resume-1",
  resumeVersionLabel: "v2-fullstack-ts",
  overallScore: 88,
  classification: "Strong Match",
  weightsUsed: { skills: 40, experience: 25, location: 15, role: 10, salary: 10 },
  scoreBreakdown: { skills: 75, experience: 100, location: 100, role: 100, salary: null },
  componentDetails: [
    {
      key: "skills",
      label: "Technical Skills",
      weight: 40,
      score: 75,
      status: "scored",
      reason: "Matched 3 of 4 detected job skills (1 missing).",
    },
    {
      key: "experience",
      label: "Professional Experience",
      weight: 25,
      score: 100,
      status: "scored",
      reason: "Verified professional experience (3 yrs) meets requirement (2–4 years).",
    },
    {
      key: "location",
      label: "Location & Work Mode",
      weight: 15,
      score: 100,
      status: "scored",
      reason: "Location (Bengaluru) aligns with your location preferences.",
    },
    {
      key: "role",
      label: "Job Role Relevance",
      weight: 10,
      score: 100,
      status: "scored",
      reason: 'Compared "Full Stack Engineer" against target roles.',
    },
    {
      key: "salary",
      label: "Salary Compatibility",
      weight: 10,
      score: null,
      status: "neutral_unknown",
      reason: "Job salary is Not Disclosed; treated neutrally without penalty.",
    },
  ],
  matchedSkills: ["TypeScript", "React", "Node.js"],
  missingSkills: ["GraphQL"],
  relevantProjects: [
    {
      name: "CareerPilot Workspace",
      matchedSkills: ["TypeScript", "React"],
      reason: "Demonstrates TypeScript, React in Personal Project (separate from paid employment).",
    },
  ],
  mandatoryChecks: [
    {
      criterion: "Vacancy Availability",
      status: "passed",
      detail: "Job posting is marked Active.",
    },
  ],
  experienceGaps: [],
  salaryConcerns: [],
  eligibilityConcerns: [],
  profileStrengths: ["Direct skill overlap on TypeScript, React, Node.js."],
  reasonsToApply: ["Meets your configured minimum matching threshold (88 >= 65)."],
  reasonsToSkip: ["Missing listed skills from verified profile/resume: GraphQL."],
  neutralUnknownFields: ["Salary Range (Not Disclosed — treated neutrally)"],
  evaluationMode: "deterministic",
  disclaimer: INTERNAL_MATCH_SCORE_DISCLAIMER,
  evaluatedAt: "2026-12-20T12:00:00.000Z",
  createdAt: "2026-12-20T12:00:00.000Z",
  updatedAt: "2026-12-20T12:00:00.000Z",
};

describe("Phase 7 Job Matching Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockRejectedValue(new Error("offline"));
  });

  it("renders Evaluate Unscored button and displays match score badges on All Jobs", async () => {
    const scoredJob: JobDto = {
      ...JOB_ONE,
      applicationStatus: "Analyzed",
      matchSummary: {
        overallScore: 88,
        classification: "Strong Match",
        matchedSkills: ["TypeScript", "React", "Node.js"],
        missingSkills: ["GraphQL"],
        eligibilityConcerns: [],
        resumeVersionLabel: "v2-fullstack-ts",
        evaluatedAt: "2026-12-20T12:00:00.000Z",
      },
    };

    const listSpy = vi
      .spyOn(apiClient, "listJobs")
      .mockResolvedValueOnce({
        jobs: [JOB_ONE],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      })
      .mockResolvedValueOnce({
        jobs: [scoredJob],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });

    const batchSpy = vi.spyOn(apiClient, "evaluateBatchMatches").mockResolvedValue({
      evaluated: 1,
      skipped: 0,
      failed: 0,
      matches: [MATCH_RESULT],
      errors: [],
    });

    render(
      <MemoryRouter initialEntries={["/jobs"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Full Stack Engineer")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Internal CareerPilot AI compatibility scores derived strictly/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Evaluate Unscored/i }));

    await waitFor(() => {
      expect(batchSpy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/88% • Strong Match/)).toBeInTheDocument();
    });
    expect(listSpy).toHaveBeenCalledTimes(2);
  });

  it("evaluates and displays explainable weighted breakdown on Job Details page", async () => {
    vi.spyOn(apiClient, "getJob").mockResolvedValue(JOB_ONE);
    vi.spyOn(apiClient, "getJobMatch").mockRejectedValue(new Error("Not scored yet"));
    const evalSpy = vi.spyOn(apiClient, "evaluateJobMatch").mockResolvedValue(MATCH_RESULT);

    render(
      <MemoryRouter initialEntries={["/jobs/details?id=job-701"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Explainable Compatibility Analysis/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/has not been evaluated/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Evaluate Match/i }));

    await waitFor(() => {
      expect(evalSpy).toHaveBeenCalledWith("job-701");
      expect(screen.getByText("88 / 100")).toBeInTheDocument();
    });
    expect(screen.getByText("Neutral (Unknown)")).toBeInTheDocument();
    expect(screen.getByText("CareerPilot Workspace")).toBeInTheDocument();
    expect(screen.getByText(/Salary Range \(Not Disclosed/)).toBeInTheDocument();
  });
});
