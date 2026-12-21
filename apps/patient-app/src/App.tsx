import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import {
  BrowserRouter,
  HashRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { AuthProvider, RequireAuth } from './auth/AuthContext';
import { ConsentPage } from './pages/ConsentPage';
import { DietPlanPage } from './pages/DietPlanPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { FamilyPage } from './pages/FamilyPage';
import { HealthActionsPage } from './pages/HealthActionsPage';
import { HomePage } from './pages/HomePage';
import { LifestylePage } from './pages/LifestylePage';
import { LifestylePrescriptionPage } from './pages/LifestylePrescriptionPage';
import { LoginPage } from './pages/LoginPage';
import { MessagesPage } from './pages/MessagesPage';
import { OtherRecordPage } from './pages/OtherRecordPage';
import { PartnerSuggestionsPage } from './pages/PartnerSuggestionsPage';
import { ProfilePage } from './pages/ProfilePage';
import { RecordPage } from './pages/RecordPage';
import { ReferralsPage } from './pages/ReferralsPage';
import { ResultPage } from './pages/ResultPage';
import { ServiceAppointmentsPage } from './pages/ServiceAppointmentsPage';
import { TasksPage } from './pages/TasksPage';
import { TrendsPage } from './pages/TrendsPage';
import { WeChatLoginPage } from './pages/WeChatLoginPage';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);
  return null;
}

function NativeBackButton() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle:
      | Awaited<ReturnType<typeof NativeApp.addListener>>
      | undefined;
    void NativeApp.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) {
        window.history.back();
      } else {
        void NativeApp.exitApp();
      }
    }).then((next) => {
      handle = next;
    });
    return () => {
      void handle?.remove();
    };
  }, []);
  return null;
}

const Router = Capacitor.isNativePlatform() ? HashRouter : BrowserRouter;

export function App() {
  return (
    <Router>
      <AuthProvider>
        <ScrollToTop />
        <NativeBackButton />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/wechat-login" element={<WeChatLoginPage />} />
          <Route path="/wechat" element={<WeChatLoginPage />} />
          <Route
            path="/consent"
            element={
              <RequireAuth>
                <ConsentPage />
              </RequireAuth>
            }
          />
          <Route
            path="/"
            element={
              <RequireAuth>
                <HomePage />
              </RequireAuth>
            }
          />
          <Route
            path="/record"
            element={
              <RequireAuth>
                <RecordPage />
              </RequireAuth>
            }
          />
          <Route
            path="/result"
            element={
              <RequireAuth>
                <ResultPage />
              </RequireAuth>
            }
          />
          <Route
            path="/health-actions"
            element={
              <RequireAuth>
                <HealthActionsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/family"
            element={
              <RequireAuth>
                <FamilyPage />
              </RequireAuth>
            }
          />
          <Route
            path="/service-appointments"
            element={
              <RequireAuth>
                <ServiceAppointmentsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/lifestyle-prescription"
            element={
              <RequireAuth>
                <LifestylePrescriptionPage />
              </RequireAuth>
            }
          />
          <Route
            path="/partner-suggestions"
            element={
              <RequireAuth>
                <PartnerSuggestionsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/diet-plan"
            element={
              <RequireAuth>
                <DietPlanPage />
              </RequireAuth>
            }
          />
          <Route
            path="/lifestyle"
            element={
              <RequireAuth>
                <LifestylePage />
              </RequireAuth>
            }
          />
          <Route
            path="/other"
            element={
              <RequireAuth>
                <OtherRecordPage />
              </RequireAuth>
            }
          />
          <Route
            path="/trends"
            element={
              <RequireAuth>
                <TrendsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/tasks"
            element={
              <RequireAuth>
                <TasksPage />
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
            path="/messages"
            element={
              <RequireAuth>
                <MessagesPage />
              </RequireAuth>
            }
          />
          <Route
            path="/documents"
            element={
              <RequireAuth>
                <DocumentsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/profile"
            element={
              <RequireAuth>
                <ProfilePage />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </Router>
  );
}
