import { lazy, Suspense, useEffect } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, Me, setUnauthorisedHandler } from "./api/client";
import { Spinner } from "./components/ui";
import FeedbackButton from "./components/FeedbackButton";
import UpdateBanner from "./components/UpdateBanner";
import LoginPage from "./pages/LoginPage";
// Pages load on demand, so the sign-in screen only downloads what it needs.
const ProjectsPage = lazy(() => import("./pages/ProjectsPage"));
const ProjectPage = lazy(() => import("./pages/ProjectPage"));
const FilePage = lazy(() => import("./pages/FilePage"));
const ExplainPage = lazy(() => import("./pages/ExplainPage"));
const PhoneAppPage = lazy(() => import("./pages/PhoneAppPage"));
const DownloadPage = lazy(() => import("./pages/DownloadPage"));

function Layout({ children, email }: { children: React.ReactNode; email: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const signOut = async () => {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    qc.clear();
    navigate("/login");
  };
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-white focus:p-2">Skip to content</a>
      <UpdateBanner />
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2 sm:gap-4 sm:py-3">
          <Link to="/" className="flex min-h-11 items-center gap-2 text-lg font-bold text-brand-800">
            <span aria-hidden className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">⇪</span>
            Data Importer
          </Link>
          <div className="flex items-center gap-1 text-sm sm:gap-2">
            <Link to="/phone-app" className="rounded-lg px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100 max-sm:hidden">Phone app</Link>
            <FeedbackButton short="Report" />
            <span className="hidden text-slate-600 sm:inline">{email}</span>
            <button onClick={signOut} className="min-h-11 rounded-lg px-3 py-2 font-semibold text-slate-700 hover:bg-slate-100 sm:min-h-0">Sign out</button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-5 sm:py-8">{children}</main>
    </div>
  );
}

/** Sign in, then come back here (so a link or QR code to a page still lands on it). */
const loginPath = (from: string) => (from && from !== "/" ? `/login?next=${encodeURIComponent(from)}` : "/login");

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  useEffect(() => {
    setUnauthorisedHandler(() => {
      qc.clear();
      if (!location.pathname.startsWith("/login")) navigate(loginPath(location.pathname), { replace: true });
    });
  }, [navigate, location.pathname, qc]);

  const isPublic = location.pathname === "/download";
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me"), retry: false,
    enabled: !location.pathname.startsWith("/login") && !isPublic });

  if (location.pathname.startsWith("/login")) {
    return <Routes><Route path="/login" element={<LoginPage />} /></Routes>;
  }
  // open to anyone: download the Android app without signing in
  if (isPublic) return <Suspense fallback={<div className="p-8"><Spinner /></div>}><DownloadPage /></Suspense>;
  if (me.isLoading) return <div className="p-8"><Spinner /></div>;
  if (me.isError) return <Navigate to={loginPath(location.pathname)} replace />;
  return (
    <Layout email={me.data!.email}>
      <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/" element={<ProjectsPage />} />
        <Route path="/projects/:projectId" element={<ProjectPage />} />
        <Route path="/projects/:projectId/explain" element={<ExplainPage />} />
        <Route path="/files/:fileId" element={<FilePage />} />
        <Route path="/phone-app" element={<PhoneAppPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </Layout>
  );
}
