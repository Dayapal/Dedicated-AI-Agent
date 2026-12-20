import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppContent } from "../App";
import { apiClient } from "../services/apiClient";

describe("Phase 5 Google Sheets Integration Frontend", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(apiClient, "getHealth").mockRejectedValue(new Error("offline"));
    vi.spyOn(apiClient, "getSystemOverview").mockRejectedValue(new Error("offline"));
  });

  it("renders connected OAuth state, creates tracker spreadsheet, and triggers Sync Now", async () => {
    vi.spyOn(apiClient, "getSheetsStatus").mockResolvedValue({
      oauthConfigured: true,
      integrationStatus: "Connected",
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
      spreadsheet: {
        spreadsheetId: "sheet-123",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-123/edit",
        spreadsheetTitle: "CareerPilot AI — Personal Job Application Tracker",
        connectedAt: "2026-12-20T09:00:00.000Z",
      },
      lastSyncedAt: "2026-12-20T10:00:00.000Z",
      pendingCount: 0,
      failedCount: 0,
      conflictCount: 0,
      syncedRecordsCount: 4,
      recentJobs: [],
    });
    vi.spyOn(apiClient, "listSheetsConflicts").mockResolvedValue([]);
    const syncSpy = vi.spyOn(apiClient, "syncSheetsNow").mockResolvedValue({
      spreadsheetId: "sheet-123",
      spreadsheetUrl: "https://docs.google.com/spreadsheets/d/sheet-123/edit",
      pushedCreated: 1,
      pushedUpdated: 2,
      pulledUpdates: 0,
      conflictsDetected: 0,
      syncedAt: "2026-12-20T11:00:00.000Z",
    });

    render(
      <MemoryRouter initialEntries={["/integrations/google-sheets"]}>
        <AppContent />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Google Sheets Integration/i }),
      ).toBeInTheDocument();
    });

    expect(
      screen.getByText("CareerPilot AI — Personal Job Application Tracker"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Sync Now/i }));

    await waitFor(() => {
      expect(syncSpy).toHaveBeenCalledTimes(1);
    });
    expect(
      screen.getByText(/Sync complete: 1 created, 2 updated, 0 pulled from Sheet/i),
    ).toBeInTheDocument();
  });
});
