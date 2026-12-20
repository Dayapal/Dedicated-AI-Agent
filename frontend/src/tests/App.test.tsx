import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DASHBOARD_MODULES } from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

describe("CareerPilot AI Phase 2 Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders live backend and MongoDB connected state from API", async () => {
    vi.spyOn(apiClient, "getHealth").mockResolvedValue({
      service: "careerpilot-backend",
      status: "ok",
      phase: 2,
      timestamp: new Date().toISOString(),
      uptimeSeconds: 4.2,
      environment: "development",
      database: { status: "connected", name: "careerpilot" },
      integrations: {
        gemini: "not_configured",
        googleOAuth: "not_configured",
        redis: "not_configured",
      },
    });

    vi.spyOn(apiClient, "getSystemOverview").mockResolvedValue({
      currentPhase: 2,
      operatingMode: "Review Mode",
      emergencyStopSupported: false,
      modules: DASHBOARD_MODULES,
    });

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Backend & MongoDB Connected")).toBeInTheDocument();
    });
    expect(screen.getByText("CareerPilot AI — System Foundation")).toBeInTheDocument();
    expect(screen.getByText("Database: careerpilot")).toBeInTheDocument();
  });

  it("renders active Resume Manager page at /resumes", async () => {
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "listResumes").mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={["/resumes"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Resume Manager" })).toBeInTheDocument();
    });
    expect(screen.getByText(/Upload New Resume Version/i)).toBeInTheDocument();
  });

  it("renders active Candidate Profile & Preferences page at /profile", async () => {
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getProfile").mockResolvedValue(null);
    vi.spyOn(apiClient, "getPreferences").mockResolvedValue({
      _id: "pref-1",
      preferredRoles: ["Full Stack Developer"],
      preferredIndustries: [],
      preferredLocations: ["Remote"],
      workModes: ["Remote", "Hybrid"],
      relocationWilling: false,
      employmentTypes: ["Full-time"],
      preferredCompanies: [],
      excludedCompanies: [],
      minimumMatchingScore: 65,
      maxJobsDaily: 25,
      matchingWeights: { skills: 40, experience: 25, location: 15, role: 10, salary: 10 },
      permissions: {
        readAnalyze: true,
        prepareApplication: true,
        fillForm: false,
        submitApplication: false,
        createGmailDraft: true,
        createWhatsappDraft: true,
        syncSheets: true,
        runScheduledSearch: false,
      },
      updatedAt: new Date().toISOString(),
    });

    render(
      <MemoryRouter initialEntries={["/profile"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Candidate Profile & Job Preferences/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/Total: 100%/i)).toBeInTheDocument();
  });

  it("shows honest phase placeholder on future-phase routes", async () => {
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockRejectedValue(new Error("offline"));

    render(
      <MemoryRouter initialEntries={["/analytics"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Scheduled for Phase 15")).toBeInTheDocument();
    });
    expect(screen.getByText("Not Yet Implemented")).toBeInTheDocument();
  });
});
