import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "@core/auth/AuthContext";
import {
  RequireAuth,
  RequireCompanyAccount,
  RequireCompanyAdmin,
} from "@core/auth/RouteGuards";
import { MainLayout } from "@core/layout/MainLayout";
import { ProjectDataProvider } from "@core/projects/ProjectDataContext";
import { AppUiProvider } from "@core/ui/AppUiContext";
import { ErrorBoundary } from "@core/ui/ErrorBoundary";
import { Spinner } from "@core/ui/Spinner";
import { ToastViewport } from "@core/ui/ToastViewport";
import { VaultGate } from "@core/vault/VaultGate";
import { LoginPage } from "@features/auth/LoginPage";
import { ResetPasswordPage } from "@features/auth/ResetPasswordPage";
import { RegisterPage } from "@features/auth/RegisterPage";
import { JoinPage } from "@features/auth/JoinPage";
import { VerifyEmailPage } from "@features/auth/VerifyEmailPage";

const ActivityPage = lazy(() => import("@features/activity/ActivityPage").then((module) => ({ default: module.ActivityPage })));
const KeysPage = lazy(() => import("@features/keys/KeysPage").then((module) => ({ default: module.KeysPage })));
const AuditPage = lazy(() => import("@features/audit/AuditPage").then((module) => ({ default: module.AuditPage })));
const NotFoundPage = lazy(() => import("@features/not-found/NotFoundPage").then((module) => ({ default: module.NotFoundPage })));
const ProjectsPage = lazy(() => import("@features/projects/ProjectsPage").then((module) => ({ default: module.ProjectsPage })));
const SearchPage = lazy(() => import("@features/search/SearchPage").then((module) => ({ default: module.SearchPage })));
const SettingsPage = lazy(() => import("@features/settings/SettingsPage").then((module) => ({ default: module.SettingsPage })));
const TeamAccessPage = lazy(() => import("@features/team-access/TeamAccessPage").then((module) => ({ default: module.TeamAccessPage })));
const TrashPage = lazy(() => import("@features/trash/TrashPage").then((module) => ({ default: module.TrashPage })));
const UsersPage = lazy(() => import("@features/users/UsersPage").then((module) => ({ default: module.UsersPage })));

function ProtectedLayout() {
  return (
    <ProjectDataProvider enabled>
      <MainLayout />
      <VaultGate />
    </ProjectDataProvider>
  );
}

function RouteFallback() {
  return (
    <div className="flex min-h-[16rem] items-center justify-center">
      <Spinner text="Sayfa yükleniyor…" />
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppUiProvider>
        <BrowserRouter>
          <ErrorBoundary>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              {/* Davet baglantisi: oturum acikken kabul eder, degilse kodu koruyarak yonlendirir. */}
              <Route path="/join" element={<JoinPage />} />

              <Route element={<RequireAuth />}>
                <Route element={<ProtectedLayout />}>
                  <Route path="/" element={<Suspense fallback={<RouteFallback />}><KeysPage /></Suspense>} />
                  <Route path="/projects" element={<Suspense fallback={<RouteFallback />}><ProjectsPage /></Suspense>} />
                  <Route path="/search" element={<Suspense fallback={<RouteFallback />}><SearchPage /></Suspense>} />
                  <Route path="/activity" element={<Suspense fallback={<RouteFallback />}><ActivityPage /></Suspense>} />
                  <Route path="/settings" element={<Suspense fallback={<RouteFallback />}><SettingsPage /></Suspense>} />
                  <Route path="/import" element={<Navigate to="/projects" replace />} />

                  <Route element={<RequireCompanyAccount />}>
                    <Route path="/trash" element={<Suspense fallback={<RouteFallback />}><TrashPage /></Suspense>} />
                    <Route element={<RequireCompanyAdmin />}>
                      <Route path="/team-access" element={<Suspense fallback={<RouteFallback />}><TeamAccessPage /></Suspense>} />
                      <Route path="/organizations" element={<Navigate to="/team-access" replace />} />
                      <Route path="/project-manage" element={<Navigate to="/team-access" replace />} />
                      <Route path="/users" element={<Suspense fallback={<RouteFallback />}><UsersPage /></Suspense>} />
                      <Route path="/audit" element={<Suspense fallback={<RouteFallback />}><AuditPage /></Suspense>} />
                    </Route>
                  </Route>

                  <Route path="*" element={<Suspense fallback={<RouteFallback />}><NotFoundPage /></Suspense>} />
                </Route>
              </Route>
            </Routes>
          </ErrorBoundary>
          <ToastViewport />
        </BrowserRouter>
      </AppUiProvider>
    </AuthProvider>
  );
}

export default App;
