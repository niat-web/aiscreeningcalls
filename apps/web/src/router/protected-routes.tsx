import { useEffect, useRef } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { isAuthError, useCurrentUser } from "@/hooks/useCurrentUser";
import { useAuthStore } from "@/stores/authStore";
import { useThemeStore } from "@/stores/themeStore";

type ProtectedRoutesProps = {
  withLayout?: boolean;
};

export function ProtectedRoutes({ withLayout = true }: ProtectedRoutesProps) {
  const token = useAuthStore((state) => state.token);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isReady = useAuthStore((state) => state.isReady);
  const setReady = useAuthStore((state) => state.setReady);
  const setSession = useAuthStore((state) => state.setSession);
  const clearSession = useAuthStore((state) => state.clearSession);
  const { data, isError, isLoading, error } = useCurrentUser();

  // Apply the account's saved theme once when the session loads, so a user's
  // chosen theme follows them across devices/sessions. We don't re-persist it
  // (persistRemote=false) — this is a read FROM the server.
  const setTheme = useThemeStore((state) => state.setTheme);
  const themeSynced = useRef(false);
  useEffect(() => {
    const serverTheme = data?.theme;
    if (!themeSynced.current && (serverTheme === "light" || serverTheme === "dark")) {
      themeSynced.current = true;
      setTheme(serverTheme, false);
    }
  }, [data, setTheme]);

  useEffect(() => {
    if (!token) {
      setReady(true);
    }
  }, [token, setReady]);

  useEffect(() => {
    if (data) {
      setSession(data);
    }
  }, [data, setSession]);

  // Only log the user out on a genuine 401 (token actually invalid or user
  // deactivated). Transient errors — dev server restart, network blip, 5xx —
  // are ignored so the session survives them.
  useEffect(() => {
    if (token && isError && isAuthError(error)) {
      clearSession();
    }
  }, [token, isError, error, clearSession]);

  const shouldWaitForSession = token ? !isReady || isLoading : !isReady;

  if (shouldWaitForSession) {
    return (
      <div className="auth-shell">
        <div className="auth-shell__loader" role="status" aria-label="Loading">
          <div className="auth-shell__loader-bar" />
        </div>
      </div>
    );
  }

  if (!token || !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return withLayout ? <AppLayout /> : <Outlet />;
}
