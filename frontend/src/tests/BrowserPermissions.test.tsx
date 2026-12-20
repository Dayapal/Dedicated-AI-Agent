import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DASHBOARD_MODULES,
  type BrowserSessionDto,
  type PreferencesDto,
} from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const MOCK_SESSIONS: BrowserSessionDto[] = [
  {
    _id: "virtual_browser_mock",
    provider: "browser_mock",
    label: "Local Mock Portal",
    status: "Disconnected",
    profilePath: "data/browser-profiles/browser_mock",
    allowedDomains: ["localhost", "127.0.0.1"],
    permittedActions: ["view_posting", "fill_form", "upload_resume"],
    isActiveContextOpen: false,
    defaultLoginUrl: "http://localhost:4100",
    policyNote: "Primary local Playwright test target for form-fill verification (Phase 10).",
    lastVerifiedAt: null,
    lastError: null,
    updatedAt: "2026-12-20T12:00:00.000Z",
  },
];

const MOCK_PREFS: PreferencesDto = {
  _id: "pref-8",
  preferredRoles: ["Full Stack Developer"],
  preferredIndustries: [],
  preferredLocations: ["Remote"],
  workModes: ["Remote"],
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
  updatedAt: "2026-12-20T12:00:00.000Z",
};

describe("Phase 8 Browser Authorization & Agent Permissions Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockResolvedValue({
      service: "careerpilot-backend",
      status: "ok",
      phase: 8,
      timestamp: new Date().toISOString(),
      uptimeSeconds: 10,
      environment: "test",
      database: { status: "connected", name: "careerpilot" },
      integrations: {
        gemini: "not_configured",
        googleOAuth: "not_configured",
        redis: "not_configured",
      },
    });
    vi.spyOn(apiClient, "getSystemOverview").mockResolvedValue({
      currentPhase: 8,
      operatingMode: "Review Mode",
      emergencyStopSupported: true,
      emergencyStopActive: false,
      modules: DASHBOARD_MODULES,
    });
  });

  it("renders Browser Connections page, launches authorization, tests domain guard, and revokes profile", async () => {
    vi.spyOn(apiClient, "listBrowserSessions").mockResolvedValue(MOCK_SESSIONS);
    const authSpy = vi.spyOn(apiClient, "authorizeBrowser").mockResolvedValue({
      ...MOCK_SESSIONS[0]!,
      status: "Connected",
      isActiveContextOpen: true,
    });
    const navSpy = vi.spyOn(apiClient, "checkBrowserNavigation").mockResolvedValue({
      allowed: false,
      finalUrl: null,
      pauseReason: "DOMAIN_BLOCKED",
      detail: 'Hostname "evil.example.com" is outside the active allowlist.',
    });
    const revokeSpy = vi.spyOn(apiClient, "revokeBrowserSession").mockResolvedValue({
      ...MOCK_SESSIONS[0]!,
      status: "Disconnected",
      isActiveContextOpen: false,
    });

    render(
      <MemoryRouter initialEntries={["/integrations/browser"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText("Local Mock Portal")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Launch Login/i }));
    await waitFor(() => {
      expect(authSpy).toHaveBeenCalledWith("browser_mock", expect.any(Object));
      expect(screen.getByText("Window Open")).toBeInTheDocument();
    });

    const testUrlInput = screen.getByLabelText(/Test Domain Allowlist Guard/i);
    fireEvent.change(testUrlInput, { target: { value: "https://evil.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: /Check URL/i }));
    await waitFor(() => {
      expect(navSpy).toHaveBeenCalled();
      expect(screen.getByText(/DOMAIN_BLOCKED:/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Revoke & Wipe/i }));
    await waitFor(() => {
      expect(revokeSpy).toHaveBeenCalledWith("browser_mock");
    });
  });

  it("toggles Agent Permissions and triggers global Emergency Stop banner", async () => {
    vi.spyOn(apiClient, "getPreferences").mockResolvedValue(MOCK_PREFS);
    const permSpy = vi.spyOn(apiClient, "updatePermissions").mockResolvedValue({
      ...MOCK_PREFS,
      permissions: { ...MOCK_PREFS.permissions, fillForm: true },
    });
    const stopSpy = vi.spyOn(apiClient, "triggerEmergencyStop").mockResolvedValue({
      emergencyStopActive: true,
      activeBrowserContexts: 0,
      closedContextsCount: 1,
      updatedAt: new Date().toISOString(),
    });

    render(
      <MemoryRouter initialEntries={["/permissions"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("switch", { name: /Browser Form Fill Assistance/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("switch", { name: /Browser Form Fill Assistance/i }));
    await waitFor(() => {
      expect(permSpy).toHaveBeenCalledWith({ fillForm: true });
    });

    fireEvent.click(screen.getByRole("button", { name: /Trigger Emergency Stop/i }));
    await waitFor(() => {
      expect(stopSpy).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText(/EMERGENCY STOP ACTIVE — All Playwright browser contexts closed/i),
      ).toBeInTheDocument();
    });
  });
});
