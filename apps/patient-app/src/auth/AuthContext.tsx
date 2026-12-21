import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { request } from '../api/client';
import type { AuthUser, LoginResponse } from '../api/types';
import {
  clearSession,
  loadSession,
  saveLastAccount,
  saveSession,
  type Session,
} from '../core/storage';

interface AuthContextValue {
  user: AuthUser | null;
  token: string;
  isAuthenticated: boolean;
  login: (phone: string, code: string) => Promise<void>;
  loginPassword: (phone: string, password: string) => Promise<void>;
  resetPassword: (
    phone: string,
    code: string,
    newPassword: string,
  ) => Promise<void>;
  requestPasswordReset: (phone: string) => Promise<void>;
  activate: (
    phone: string,
    code: string,
    consentVersion: string,
    password: string,
  ) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => loadSession());

  const logout = useCallback(() => {
    clearSession();
    setSession(null);
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      clearSession();
      setSession(null);
    };
    window.addEventListener('cc:unauthorized', onUnauthorized);
    return () => window.removeEventListener('cc:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (phone: string, code: string) => {
    const result = await request<LoginResponse>('/auth/otp/verify', {
      method: 'POST',
      body: { phone, code },
      auth: false,
    });
    saveLastAccount(phone);
    const next: Session = { token: result.accessToken, user: result.user };
    saveSession(next);
    setSession(next);
  }, []);

  const loginPassword = useCallback(
    async (phone: string, password: string) => {
      const result = await request<LoginResponse>('/auth/password/login', {
        method: 'POST',
        body: { phone, password },
        auth: false,
      });
      saveLastAccount(phone);
      const next: Session = { token: result.accessToken, user: result.user };
      saveSession(next);
      setSession(next);
    },
    [],
  );

  const resetPassword = useCallback(
    async (phone: string, code: string, newPassword: string) => {
      await request('/auth/patient/reset-password', {
        method: 'POST',
        body: { phone, code, newPassword },
        auth: false,
      });
    },
    [],
  );

  const requestPasswordReset = useCallback(async (phone: string) => {
    await request('/auth/patient/password-reset-request', {
      method: 'POST',
      body: { phone },
      auth: false,
    });
  }, []);

  const activate = useCallback(
    async (
      phone: string,
      code: string,
      consentVersion: string,
      password: string,
    ) => {
      const result = await request<LoginResponse>('/auth/patient/activate', {
        method: 'POST',
        body: { phone, code, consentVersion, password },
        auth: false,
      });
      saveLastAccount(phone);
      const next: Session = { token: result.accessToken, user: result.user };
      saveSession(next);
      setSession(next);
    },
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      token: session?.token ?? '',
      isAuthenticated: Boolean(session?.token),
      login,
      loginPassword,
      resetPassword,
      requestPasswordReset,
      activate,
      logout,
    }),
    [
      activate,
      login,
      loginPassword,
      logout,
      requestPasswordReset,
      resetPassword,
      session,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
