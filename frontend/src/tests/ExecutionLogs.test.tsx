import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DASHBOARD_MODULES,
  type AgentRunDto,
  type ApprovalDto,
  type AuditLogDto,
} from "@careerpilot/shared";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

const SAMPLE_RUN: AgentRunDto = {
  _id: "run-13",
  executionId: "RUN-20261221-001",
  agentName: "OrchestratorService",
  platform: "Greenhouse",
  taskName: "Full Pipeline Run",
  triggerType: "Manual",
  currentState: "Paused",
  startTime: "2026-12-21T12:00:00.000Z",
  endTime: "2026-12-21T12:00:05.000Z",
  metrics: {
    jobsDiscovered: 3,
    jobsAnalyzed: 3,
    companiesResearched: 1,
    applicationsPrepared: 1,
    applicationsConfirmed: 0,
    emailDraftsCreated: 1,
    whatsappDraftsCreated: 0,
    browserFormsFilled: 0,
  },
  steps: [
    {
      step: "ValidateContext",
      agentName: "SecurityPolicyValidator",
      status: "completed",
      summary: "Validated approved resume v5.",
      startedAt: "2026-12-21T12:00:00.000Z",
      finishedAt: "2026-12-21T12:00:01.000Z",
    },
    {
      step: "AwaitUserReview",
      agentName: "SecurityPolicyValidator",
      status: "paused",
      summary: "Paused in Review Mode with 1 pending approval.",
      startedAt: "2026-12-21T12:00:04.000Z",
      finishedAt: "2026-12-21T12:00:05.000Z",
    },
  ],
  pendingApprovalIds: ["appr-13"],
  sheetsSyncStatus: "Synced",
  executionStatus: "Paused",
  sanitizedErrorSummary: "",
  notes: "",
};

const SAMPLE_APPROVAL: ApprovalDto = {
  _id: "appr-13",
  actionType: "SubmitApplication",
  targetEntityType: "application",
  targetEntityId: "app-13",
  status: "Pending",
  requestedAt: "2026-12-21T12:00:04.000Z",
  decidedAt: null,
  decisionNotes: "",
  expiresAt: null,
};

const SAMPLE_AUDIT: AuditLogDto = {
  _id: "audit-13",
  timestamp: "2026-12-21T12:00:05.000Z",
  actor: "Orchestrator",
  action: "ORCHESTRATOR_RUN_PAUSED_REVIEW",
  resourceType: "agentRun",
  resourceId: "RUN-20261221-001",
  outcome: "Success",
  metadata: {},
};

describe("Phase 13 Execution Logs & Orchestrator Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockResolvedValue({
      currentPhase: 13,
      operatingMode: "Review Mode",
      emergencyStopSupported: true,
      emergencyStopActive: false,
      modules: DASHBOARD_MODULES,
    });
  });

  it("triggers an orchestrator run, approves a pending gate, and renders audit logs", async () => {
    vi.spyOn(apiClient, "listAgentRuns").mockResolvedValueOnce([]).mockResolvedValue([SAMPLE_RUN]);
    vi.spyOn(apiClient, "listApprovals")
      .mockResolvedValueOnce([])
      .mockResolvedValue([SAMPLE_APPROVAL]);
    vi.spyOn(apiClient, "listAuditLogs").mockResolvedValue([SAMPLE_AUDIT]);
    const runSpy = vi.spyOn(apiClient, "runOrchestrator").mockResolvedValue(SAMPLE_RUN);
    const decideSpy = vi.spyOn(apiClient, "decideApproval").mockResolvedValue({
      ...SAMPLE_APPROVAL,
      status: "Approved",
      decidedAt: "2026-12-21T12:05:00.000Z",
    });

    render(
      <MemoryRouter initialEntries={["/logs"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Run Orchestrator/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Greenhouse Board Tokens/i), {
      target: { value: "acme" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run Orchestrator/i }));

    await waitFor(() => {
      expect(runSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          greenhouseBoards: ["acme"],
          syncSheets: true,
        }),
      );
      expect(screen.getByText("RUN-20261221-001")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^Approve$/i })).toBeInTheDocument();
      expect(screen.getByText("ORCHESTRATOR_RUN_PAUSED_REVIEW")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Approve$/i }));

    await waitFor(() => {
      expect(decideSpy).toHaveBeenCalledWith(
        "appr-13",
        expect.objectContaining({ decision: "Approved" }),
      );
      expect(screen.getByText("Approved")).toBeInTheDocument();
    });
  });
});
