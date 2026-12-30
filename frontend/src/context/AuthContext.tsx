import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient, ApiErrorBody } from '@/services/api';

/**
 * Application roles allowed for uploader/admin access per docs/API_CONTRACTS.md §4
 * and docs/MODULES.md (M03). A user with no profile/role must be rejected.
 */
export type AuthRole = 'uploader' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  role: AuthRole;
  full_name?: string | null;
}

export interface AuthContextValue {
  user: AuthUser | null;
  sessionToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

export interface AuthProviderProps {
  children: React.ReactNode;
  /**
   * Optional override for local mock sign-in. Defaults to `import.meta.env.DEV`.
   * Production builds never fall back to mock authentication.
   */
  mockMode?: boolean;
}

interface StoredAuthSession {
  user: AuthUser;
  sessionToken: string;
}

interface LoginApiResponse {
  access_token?: string;
  session_token?: string;
  token?: string;
  user?: {
    id?: string;
    email?: string;
    role?: string | null;
    full_name?: string | null;
  };
}

const AUTH_STORAGE_KEY = 'cai_auth_session';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Dev-only accounts aligned with the mock tokens accepted by backend/app/core/auth.py.
// No passwords are stored in client code; any non-empty password works in local dev mock mode.
const DEV_MOCK_ACCOUNTS: Record<string, { user: AuthUser; token: string }> = {
  'uploader@kmc.du.ac.in': {
    user: {
      id: '00000000-0000-0000-0000-000000000001',
      email: 'uploader@kmc.du.ac.in',
      role: 'uploader',
      full_name: 'Test Uploader',
    },
    token: 'mock-uploader-token',
  },
  'admin@kmc.du.ac.in': {
    user: {
      id: '00000000-0000-0000-0000-000000000002',
      email: 'admin@kmc.du.ac.in',
      role: 'admin',
      full_name: 'Test Admin',
    },
    token: 'mock-admin-token',
  },
};

function isAuthorizedRole(role: unknown): role is AuthRole {
  return role === 'uploader' || role === 'admin';
}

function isMockToken(token: string): boolean {
  return token.startsWith('mock-') || token.startsWith('test-');
}

function syncClientAuthHeader(token: string | null): void {
  if (token) {
    apiClient.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    delete apiClient.defaults.headers.common.Authorization;
  }
}

function readStoredSession(allowMockTokens: boolean): StoredAuthSession | null {
  try {
    const raw = window.sessionStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
      return null;
    }

    const candidate = parsed as Partial<StoredAuthSession>;
    const token = candidate.sessionToken;
    const user = candidate.user;

    if (
      typeof token !== 'string' ||
      !token.trim() ||
      (!allowMockTokens && isMockToken(token)) ||
      !user ||
      typeof user !== 'object' ||
      typeof user.id !== 'string' ||
      !user.id.trim() ||
      typeof user.email !== 'string' ||
      !user.email.trim() ||
      !isAuthorizedRole(user.role)
    ) {
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
      return null;
    }

    return {
      sessionToken: token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        full_name: typeof user.full_name === 'string' ? user.full_name : null,
      },
    };
  } catch {
    try {
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // Ignore storage cleanup errors (e.g., restricted browser contexts)
    }
    return null;
  }
}

function writeStoredSession(session: StoredAuthSession | null): void {
  try {
    if (session) {
      window.sessionStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    } else {
      window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
    }
  } catch {
    // Session remains in memory if sessionStorage is unavailable
  }
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    value !== null &&
    typeof value === 'object' &&
    'code' in value &&
    'message' in value &&
    typeof (value as ApiErrorBody).code === 'string' &&
    typeof (value as ApiErrorBody).message === 'string'
  );
}

function extractLoginErrorMessage(error: unknown): string {
  if (isApiErrorBody(error)) {
    if (error.code === 'UNAUTHORIZED' || error.code === 'INVALID_CREDENTIALS') {
      return 'Invalid email or password.';
    }
    if (error.code === 'FORBIDDEN') {
      return 'This account does not have uploader or admin permissions.';
    }
    if (error.code === 'NOT_FOUND') {
      return 'Authentication endpoint (/api/v1/auth/login) is not available on the backend.';
    }
    return error.message || 'Unable to sign in. Please try again.';
  }

  if (isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 401) {
      return 'Invalid email or password.';
    }
    if (status === 403) {
      return 'This account does not have uploader or admin permissions.';
    }
    if (status === 404) {
      return 'Authentication endpoint (/api/v1/auth/login) is not available on the backend.';
    }
    if (!error.response) {
      return 'Unable to reach the authentication server. Please check your connection.';
    }
    return 'Sign-in failed. Please try again.';
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return 'Sign-in failed. Please try again.';
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/**
 * Provides staff authentication state for uploader/admin routes.
 * Note: Frontend auth state is strictly for UI/routing presentation (M02).
 * All protected actions are verified and authorized server-side by FastAPI (M03).
 */
export const AuthProvider: React.FC<AuthProviderProps> = ({ children, mockMode }) => {
  const allowMockAuth = mockMode ?? import.meta.env.DEV;
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Restore any existing session on mount so ProtectedRoute can avoid UI flash.
  useEffect(() => {
    const stored = readStoredSession(allowMockAuth);
    if (stored) {
      setUser(stored.user);
      setSessionToken(stored.sessionToken);
      syncClientAuthHeader(stored.sessionToken);
    } else {
      syncClientAuthHeader(null);
    }
    setIsLoading(false);
  }, [allowMockAuth]);

  const applySession = useCallback((session: StoredAuthSession) => {
    setUser(session.user);
    setSessionToken(session.sessionToken);
    syncClientAuthHeader(session.sessionToken);
    writeStoredSession(session);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setSessionToken(null);
    syncClientAuthHeader(null);
    writeStoredSession(null);
  }, []);

  const login = useCallback(
    async (email: string, password: string): Promise<void> => {
      const normalizedEmail = email.trim().toLowerCase();

      if (!normalizedEmail || !EMAIL_PATTERN.test(normalizedEmail)) {
        throw new Error('Please enter a valid institutional email address.');
      }

      if (!password) {
        throw new Error('Please enter your password.');
      }

      setIsLoading(true);
      try {
        // 1. Local dev mock path for documented test accounts (disabled in production)
        if (allowMockAuth) {
          const mockAccount = DEV_MOCK_ACCOUNTS[normalizedEmail];
          if (mockAccount) {
            await new Promise((resolve) => setTimeout(resolve, 350));
            applySession({
              user: mockAccount.user,
              sessionToken: mockAccount.token,
            });
            return;
          }
        }

        // 2. Fallback to backend API /api/v1/auth/login.
        // NOTE: This route is requested by the P4-1 workflow playbook, though
        // docs/TECH_STACK.md and docs/API_CONTRACTS.md currently specify Supabase Auth
        // and do not yet define /api/v1/auth/login on the backend.
        const response = await apiClient.post<LoginApiResponse>('/auth/login', {
          email: normalizedEmail,
          password,
        });

        const data = response.data;
        const token = data?.access_token ?? data?.session_token ?? data?.token;
        const responseUser = data?.user;

        if (!token || typeof token !== 'string' || !responseUser || typeof responseUser.id !== 'string') {
          throw new Error('Received an invalid authentication response from the server.');
        }

        // Per M03, authenticated users without an uploader/admin profile role are denied.
        if (!isAuthorizedRole(responseUser.role)) {
          throw new Error('This account does not have uploader or admin permissions.');
        }

        applySession({
          sessionToken: token,
          user: {
            id: responseUser.id,
            email: typeof responseUser.email === 'string' && responseUser.email.trim()
              ? responseUser.email
              : normalizedEmail,
            role: responseUser.role,
            full_name: typeof responseUser.full_name === 'string' ? responseUser.full_name : null,
          },
        });
      } catch (error: unknown) {
        clearSession();
        throw new Error(extractLoginErrorMessage(error));
      } finally {
        setIsLoading(false);
      }
    },
    [allowMockAuth, applySession, clearSession]
  );

  const logout = useCallback(() => {
    clearSession();
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      sessionToken,
      isAuthenticated: Boolean(user && sessionToken),
      isLoading,
      login,
      logout,
    }),
    [user, sessionToken, isLoading, login, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return context;
}
