import { create } from "zustand";
import {
  DASHBOARD_MODULES,
  type HealthResponseData,
  type SystemOverviewData,
} from "@careerpilot/shared";
import { apiClient } from "../services/apiClient";

interface SystemState {
  health: HealthResponseData | null;
  overview: SystemOverviewData;
  emergencyStopActive: boolean;
  emergencyBusy: boolean;
  loading: boolean;
  error: string | null;
  lastCheckedAt: string | null;
  fetchStatus: () => Promise<void>;
  triggerEmergencyStop: () => Promise<void>;
  resumeEmergencyStop: () => Promise<void>;
}

export const useSystemStore = create<SystemState>((set, get) => ({
  health: null,
  overview: {
    currentPhase: 12,
    operatingMode: "Review Mode",
    emergencyStopSupported: true,
    emergencyStopActive: false,
    modules: DASHBOARD_MODULES,
  },
  emergencyStopActive: false,
  emergencyBusy: false,
  loading: false,
  error: null,
  lastCheckedAt: null,

  fetchStatus: async () => {
    set({ loading: true, error: null });
    try {
      const [health, overview] = await Promise.all([
        apiClient.getHealth(),
        apiClient.getSystemOverview(),
      ]);
      set({
        health,
        overview,
        emergencyStopActive: Boolean(overview.emergencyStopActive),
        loading: false,
        error: null,
        lastCheckedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unable to reach backend API.";
      set({
        loading: false,
        error: message,
        lastCheckedAt: new Date().toISOString(),
      });
    }
  },

  triggerEmergencyStop: async () => {
    set({ emergencyBusy: true, error: null });
    try {
      const status = await apiClient.triggerEmergencyStop();
      set({
        emergencyStopActive: status.emergencyStopActive,
        emergencyBusy: false,
      });
      await get().fetchStatus();
    } catch (err: unknown) {
      set({
        emergencyBusy: false,
        error: err instanceof Error ? err.message : "Failed to trigger Emergency Stop.",
      });
    }
  },

  resumeEmergencyStop: async () => {
    set({ emergencyBusy: true, error: null });
    try {
      const status = await apiClient.resumeEmergencyStop();
      set({
        emergencyStopActive: status.emergencyStopActive,
        emergencyBusy: false,
      });
      await get().fetchStatus();
    } catch (err: unknown) {
      set({
        emergencyBusy: false,
        error: err instanceof Error ? err.message : "Failed to resume from Emergency Stop.",
      });
    }
  },
}));
