import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { DASHBOARD_MODULES } from "@careerpilot/shared";
import { Layout } from "./components/Layout";
import { DashboardPage } from "./pages/DashboardPage";
import { JobSearchPage } from "./pages/JobSearchPage";
import { AllJobsPage } from "./pages/AllJobsPage";
import { JobDetailsPage } from "./pages/JobDetailsPage";
import { CompanyResearchPage } from "./pages/CompanyResearchPage";
import { HrContactsPage } from "./pages/HrContactsPage";
import { GoogleSheetsPage } from "./pages/GoogleSheetsPage";
import { BrowserConnectionsPage } from "./pages/BrowserConnectionsPage";
import { AgentPermissionsPage } from "./pages/AgentPermissionsPage";
import { ApplicationQueuePage } from "./pages/ApplicationQueuePage";
import { AppliedJobsPage } from "./pages/AppliedJobsPage";
import { GmailDraftsPage } from "./pages/GmailDraftsPage";
import { WhatsAppDraftsPage } from "./pages/WhatsAppDraftsPage";
import { ExecutionLogsPage } from "./pages/ExecutionLogsPage";
import { InterviewTrackerPage } from "./pages/InterviewTrackerPage";
import { FollowUpTrackerPage } from "./pages/FollowUpTrackerPage";
import { ResumeManagerPage } from "./pages/ResumeManagerPage";
import { CandidateProfilePage } from "./pages/CandidateProfilePage";
import { PhasePlaceholderPage } from "./pages/PhasePlaceholderPage";
import { useSystemStore } from "./stores/useSystemStore";

const ACTIVE_ROUTES = new Set([
  "/",
  "/job-search",
  "/jobs",
  "/jobs/details",
  "/companies",
  "/contacts",
  "/resumes",
  "/profile",
  "/integrations/google-sheets",
  "/integrations/browser",
  "/permissions",
  "/applications/queue",
  "/applications/applied",
  "/drafts/gmail",
  "/drafts/whatsapp",
  "/interviews",
  "/follow-ups",
  "/logs",
]);

export function AppContent() {
  const fetchStatus = useSystemStore((state) => state.fetchStatus);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/job-search" element={<JobSearchPage />} />
        <Route path="/jobs" element={<AllJobsPage />} />
        <Route path="/jobs/details" element={<JobDetailsPage />} />
        <Route path="/jobs/:id" element={<JobDetailsPage />} />
        <Route path="/companies" element={<CompanyResearchPage />} />
        <Route path="/contacts" element={<HrContactsPage />} />
        <Route path="/resumes" element={<ResumeManagerPage />} />
        <Route path="/profile" element={<CandidateProfilePage />} />
        <Route path="/integrations/google-sheets" element={<GoogleSheetsPage />} />
        <Route path="/integrations/browser" element={<BrowserConnectionsPage />} />
        <Route path="/permissions" element={<AgentPermissionsPage />} />
        <Route path="/applications/queue" element={<ApplicationQueuePage />} />
        <Route path="/applications/applied" element={<AppliedJobsPage />} />
        <Route path="/drafts/gmail" element={<GmailDraftsPage />} />
        <Route path="/drafts/whatsapp" element={<WhatsAppDraftsPage />} />
        <Route path="/interviews" element={<InterviewTrackerPage />} />
        <Route path="/follow-ups" element={<FollowUpTrackerPage />} />
        <Route path="/logs" element={<ExecutionLogsPage />} />
        {DASHBOARD_MODULES.filter((m) => !ACTIVE_ROUTES.has(m.path)).map((mod) => (
          <Route key={mod.id} path={mod.path} element={<PhasePlaceholderPage module={mod} />} />
        ))}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}

export default App;
