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
import { api } from '../api/client';
import type { AuthUser, LoginResponse } from '../api/types';

const SESSION_KEY = 'cc.clinician.session.v1';
const LAST_ACCOUNT_KEY = 'cc.clinician.lastAccount.v1';

interface Session {
  token: string;
  user: AuthUser;
}

interface AuthValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  login: (phone: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function loadLastClinicianAccount(): string {
  try {
    return localStorage.getItem(LAST_ACCOUNT_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveLastClinicianAccount(phone: string) {
  try {
    localStorage.setItem(LAST_ACCOUNT_KEY, phone.trim());
  } catch {
    // Remembering the account is a convenience, never a login requirement.
  }
}

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => loadSession());

  const logout = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      localStorage.removeItem(SESSION_KEY);
      setSession(null);
    };
    window.addEventListener('cl:unauthorized', onUnauthorized);
    return () => window.removeEventListener('cl:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (phone: string, password: string) => {
    const result = await api.login<LoginResponse>('/auth/password/login', {
      phone,
      password,
    });
    if (
      result.user.role !== 'gp' &&
      result.user.role !== 'specialist' &&
      result.user.role !== 'org_admin'
    ) {
      throw new Error('该账号不是医护或管理员账号');
    }
    saveLastClinicianAccount(phone);
    const next = { token: result.accessToken, user: result.user };
    localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    setSession(next);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      user: session?.user ?? null,
      isAuthenticated: Boolean(session?.token),
      login,
      logout,
    }),
    [login, logout, session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}
