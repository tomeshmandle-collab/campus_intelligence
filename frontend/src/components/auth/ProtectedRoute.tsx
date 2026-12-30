import React, { useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';

export interface ProtectedRouteProps {
  children: React.ReactNode;
  /** Path to redirect unauthenticated users to. Defaults to `/login`. */
  redirectTo?: string;
  /** Optional SPA navigation callback matching App.tsx History API routing. */
  onRedirect?: (path: string) => void;
}

/**
 * UI-level guard for uploader/admin routes (M02).
 * Redirects unauthenticated users to `/login` once session hydration finishes.
 * Note: This does not replace server-side authorization enforced by FastAPI (M03).
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  redirectTo = '/login',
  onRedirect,
}) => {
  const { isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading || isAuthenticated) return;

    if (onRedirect) {
      onRedirect(redirectTo);
      return;
    }

    if (window.location.pathname !== redirectTo) {
      window.history.replaceState({}, '', redirectTo);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [isLoading, isAuthenticated, redirectTo, onRedirect]);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-slate-600"
      >
        <svg
          className="h-6 w-6 animate-spin text-indigo-600"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
          />
        </svg>
        <span>Checking session...</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return <>{children}</>;
};

export default ProtectedRoute;
