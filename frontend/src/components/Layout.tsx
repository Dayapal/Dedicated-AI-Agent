import { useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  Compass,
  Database,
  FileSpreadsheet,
  FileText,
  Globe,
  LayoutDashboard,
  Mail,
  Menu,
  MessageSquare,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { useSystemStore } from "../stores/useSystemStore";

interface NavItem {
  label: string;
  path: string;
  icon: typeof LayoutDashboard;
  phase: number;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", path: "/", icon: LayoutDashboard, phase: 1 },
  { label: "Job Search", path: "/job-search", icon: Search, phase: 4 },
  { label: "All Jobs", path: "/jobs", icon: Briefcase, phase: 4 },
  { label: "Job Details", path: "/jobs/details", icon: Compass, phase: 4 },
  { label: "Company Research", path: "/companies", icon: Building2, phase: 6 },
  { label: "HR Contacts", path: "/contacts", icon: Users, phase: 6 },
  { label: "Application Queue", path: "/applications/queue", icon: FileText, phase: 9 },
  { label: "Applied Jobs", path: "/applications/applied", icon: CheckCircle2, phase: 10 },
  { label: "Resume Manager", path: "/resumes", icon: FileText, phase: 2 },
  { label: "Candidate Profile", path: "/profile", icon: UserCheck, phase: 2 },
  { label: "Gmail Drafts", path: "/drafts/gmail", icon: Mail, phase: 11 },
  { label: "WhatsApp Drafts", path: "/drafts/whatsapp", icon: MessageSquare, phase: 12 },
  { label: "Interview Tracker", path: "/interviews", icon: CalendarClock, phase: 14 },
  { label: "Follow-up Tracker", path: "/follow-ups", icon: Activity, phase: 14 },
  { label: "Google Sheets", path: "/integrations/google-sheets", icon: FileSpreadsheet, phase: 5 },
  { label: "Browser Connections", path: "/integrations/browser", icon: Globe, phase: 8 },
  { label: "Agent Permissions", path: "/permissions", icon: Shield, phase: 8 },
  { label: "Execution Logs", path: "/logs", icon: Database, phase: 13 },
  { label: "Analytics", path: "/analytics", icon: BarChart3, phase: 15 },
  { label: "Settings", path: "/settings", icon: Settings, phase: 15 },
];

export function Layout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const {
    health,
    overview,
    emergencyStopActive,
    emergencyBusy,
    loading,
    fetchStatus,
    triggerEmergencyStop,
    resumeEmergencyStop,
  } = useSystemStore();

  const isHealthy = health?.status === "ok" && health.database.status === "connected";

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
        <div>
          <span className="text-lg font-semibold tracking-tight text-white">CareerPilot AI</span>
          <p className="text-xs text-slate-400">Personal Job Search Assistant</p>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const activePhase = item.phase <= overview.currentPhase;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === "/"}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? "bg-brand-600 font-medium text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`
              }
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {!activePhase && (
                <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                  P{item.phase}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-3">
        <div className="rounded-lg bg-slate-800/70 p-3 text-xs text-slate-300">
          <div className="flex items-center justify-between font-medium text-white">
            <span>Phase {overview.currentPhase} Active</span>
            <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-300">
              {overview.operatingMode}
            </span>
          </div>
          <p className="mt-1 text-slate-400">Human-in-the-loop safety enforced.</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-xs">{sidebarContent}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                  isHealthy
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                    : "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    isHealthy ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {isHealthy ? "Backend & MongoDB Connected" : "Checking Connectivity"}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchStatus()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh Status
            </button>
            {emergencyStopActive ? (
              <button
                type="button"
                disabled={emergencyBusy}
                onClick={() => void resumeEmergencyStop()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {emergencyBusy ? "Resuming..." : "Resume Operations"}
              </button>
            ) : (
              <button
                type="button"
                disabled={emergencyBusy}
                onClick={() => void triggerEmergencyStop()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {emergencyBusy ? "Stopping..." : "Emergency Stop"}
              </button>
            )}
          </div>
        </header>

        {emergencyStopActive && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-300 bg-rose-600 px-4 py-2.5 text-xs font-medium text-white sm:px-6"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                EMERGENCY STOP ACTIVE — All Playwright browser contexts closed and automated agent
                actions halted.
              </span>
            </div>
            <button
              type="button"
              disabled={emergencyBusy}
              onClick={() => void resumeEmergencyStop()}
              className="rounded bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              Resume Operations
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
