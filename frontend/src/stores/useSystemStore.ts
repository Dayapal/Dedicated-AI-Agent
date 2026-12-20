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
  loading: boolean;
  error: string | null;
  lastCheckedAt: string | null;
  fetchStatus: () => Promise<void>;
}

export const useSystemStore = create<SystemState>((set) => ({
  health: null,
  overview: {
    currentPhase: 4,
    operatingMode: "Review Mode",
    emergencyStopSupported: false,
    modules: DASHBOARD_MODULES,
  },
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
}));
