import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import {
  BrowserRouter,
  HashRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom';
import { AuthProvider, RequireAuth } from './auth/AuthContext';
import { AccountPage } from './pages/AccountPage';
import { AlertDetailPage } from './pages/AlertDetailPage';
import { HandoversPage } from './pages/HandoversPage';
import { EducationFeedbackPage } from './pages/EducationFeedbackPage';
import { LabReviewPage } from './pages/LabReviewPage';
import { DataImportPage } from './pages/DataImportPage';
import { HistoryPage } from './pages/HistoryPage';
import { LoginPage } from './pages/LoginPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PartnerSuggestionPage } from './pages/PartnerSuggestionPage';
import { PatientDetailPage } from './pages/PatientDetailPage';
import { PatientsPage } from './pages/PatientsPage';
import { ReferralsPage } from './pages/ReferralsPage';
import { WorklistPage } from './pages/WorklistPage';
import { TaskCenterPage } from './pages/TaskCenterPage';
import { CareGapOverviewPage } from './pages/CareGapOverviewPage';
import { WeChatLoginPage } from './pages/WeChatLoginPage';

function NativeBackButton() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle:
      | Awaited<ReturnType<typeof NativeApp.addListener>>
      | undefined;
    void NativeApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) window.history.back();
      else void NativeApp.exitApp();
    }).then((next) => {
      handle = next;
    });
    return () => {
      void handle?.remove();
    };
  }, []);
  return null;
}

const NativeRouter = Capacitor.isNativePlatform() ? HashRouter : BrowserRouter;

export function App() {
  const basename =
    import.meta.env.BASE_URL.replace(/\/$/, '') || undefined;
  return (
    <NativeRouter basename={basename}>
      <AuthProvider>
        <NativeBackButton />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/wechat-login" element={<WeChatLoginPage />} />
          <Route path="/wechat" element={<WeChatLoginPage />} />
          <Route
            path="/"
            element={
              <RequireAuth>
                <TaskCenterPage />
              </RequireAuth>
            }
          />
          <Route
            path="/worklist"
            element={
              <RequireAuth>
                <WorklistPage />
              </RequireAuth>
            }
          />
          <Route
            path="/care-gaps"
            element={
              <RequireAuth>
                <CareGapOverviewPage />
              </RequireAuth>
            }
          />
          <Route
            path="/alerts/:id"
            element={
              <RequireAuth>
                <AlertDetailPage />
              </RequireAuth>
            }
          />
          <Route
            path="/referrals"
            element={
              <RequireAuth>
                <ReferralsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/education-feedback"
            element={
              <RequireAuth>
                <EducationFeedbackPage />
              </RequireAuth>
            }
          />
          <Route
            path="/partner-suggestions"
            element={
              <RequireAuth>
                <PartnerSuggestionPage />
              </RequireAuth>
            }
          />
          <Route
            path="/lab-reviews"
            element={
              <RequireAuth>
                <LabReviewPage />
              </RequireAuth>
            }
          />
          <Route
            path="/data-import"
            element={
              <RequireAuth>
                <DataImportPage />
              </RequireAuth>
            }
          />
          <Route
            path="/history"
            element={
              <RequireAuth>
                <HistoryPage />
              </RequireAuth>
            }
          />
          <Route
            path="/notifications"
            element={
              <RequireAuth>
                <NotificationsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/account"
            element={
              <RequireAuth>
                <AccountPage />
              </RequireAuth>
            }
          />
          <Route
            path="/maintenance"
            element={
              <RequireAuth>
                <MaintenancePage />
              </RequireAuth>
            }
          />
          <Route
            path="/handovers"
            element={
              <RequireAuth>
                <HandoversPage />
              </RequireAuth>
            }
          />
          <Route
            path="/patients"
            element={
              <RequireAuth>
                <PatientsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/patients/:id"
            element={
              <RequireAuth>
                <PatientDetailPage />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </NativeRouter>
  );
}
