import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { DASHBOARD_MODULES } from "@careerpilot/shared";
import { Layout } from "./components/Layout";
import { DashboardPage } from "./pages/DashboardPage";
import { ResumeManagerPage } from "./pages/ResumeManagerPage";
import { CandidateProfilePage } from "./pages/CandidateProfilePage";
import { PhasePlaceholderPage } from "./pages/PhasePlaceholderPage";
import { useSystemStore } from "./stores/useSystemStore";

export function AppContent() {
  const fetchStatus = useSystemStore((state) => state.fetchStatus);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/resumes" element={<ResumeManagerPage />} />
        <Route path="/profile" element={<CandidateProfilePage />} />
        {DASHBOARD_MODULES.filter(
          (m) => m.path !== "/" && m.path !== "/resumes" && m.path !== "/profile",
        ).map((mod) => (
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
