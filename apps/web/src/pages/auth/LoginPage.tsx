import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { setDocumentTheme } from "@/stores/themeStore";
import { BarsLogo } from "@/components/brand/BarsLogo";
import type { CurrentUser } from "@/types";

// Google Identity Services client id (Web). When unset, the Google button is
// hidden and email/password login is unchanged.
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const GIS_SRC = "https://accounts.google.com/gsi/client";

// Minimal typing for the Google Identity Services global we use.
interface GoogleCredentialResponse {
  credential?: string;
}
interface GoogleIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    ux_mode?: "popup" | "redirect";
    use_fedcm_for_prompt?: boolean;
  }) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
}
function getGoogleId(): GoogleIdApi | undefined {
  return (window as unknown as { google?: { accounts?: { id?: GoogleIdApi } } }).google?.accounts?.id;
}

/** Pull a server-provided error message off an axios-style error. */
function readApiError(err: unknown, fallback: string): string {
  if (typeof err === "object" && err && "response" in err) {
    const r = (err as { response?: { data?: { message?: string } } }).response;
    if (r?.data?.message) return r.data.message;
  }
  return fallback;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const setSession = useAuthStore((state) => state.setSession);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const googleBtnRef = useRef<HTMLDivElement>(null);

  // The login page always renders in light theme (the per-account dark theme
  // applies only inside the signed-in app).
  useEffect(() => {
    setDocumentTheme("light");
  }, []);

  // Exchange a Google ID token for our session. Only emails already in the DB
  // are accepted; the backend returns 403 "not registered" otherwise, which we
  // surface verbatim so the user knows exactly why sign-in failed.
  async function handleGoogleCredential(credential: string) {
    setError("");
    setIsSubmitting(true);
    try {
      const response = await api.post<{ token: string; user: CurrentUser | null }>("/auth/google", {
        credential
      });
      if (!response.data.user) {
        setError("This email is not registered. Please contact your administrator.");
        return;
      }
      setSession(response.data.user, response.data.token);
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(readApiError(err, "Google sign-in failed. Please try again."));
    } finally {
      setIsSubmitting(false);
    }
  }

  // Load the Google Identity Services script once and render the official button.
  // No-op (button simply absent) when no client id is configured.
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;

    let cancelled = false;
    function renderButton() {
      const gid = getGoogleId();
      if (cancelled || !gid || !googleBtnRef.current) return;
      gid.initialize({
        client_id: GOOGLE_CLIENT_ID as string,
        // Open the Google account chooser as a POPUP (stays on this page) rather
        // than navigating away to a full redirect page.
        ux_mode: "popup",
        callback: (resp) => {
          if (resp.credential) void handleGoogleCredential(resp.credential);
        }
      });
      googleBtnRef.current.innerHTML = "";
      gid.renderButton(googleBtnRef.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signin_with",
        shape: "rectangular",
        width: 320
      });
    }

    if (getGoogleId()) {
      renderButton();
      return () => {
        cancelled = true;
      };
    }

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GIS_SRC}"]`);
    const script = existing ?? document.createElement("script");
    if (!existing) {
      script.src = GIS_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", renderButton);
    return () => {
      cancelled = true;
      script.removeEventListener("load", renderButton);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLogin() {
    setIsSubmitting(true);
    setError("");

    try {
      const response = await api.post<{ token: string; user: CurrentUser | null }>("/auth/login", {
        email,
        password
      });

      if (!response.data.user) {
        setError("No account exists yet. Create an admin user first.");
        return;
      }

      setSession(response.data.user, response.data.token);
      navigate("/dashboard", { replace: true });
    } catch {
      setError("Unable to sign in right now.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    handleLogin();
  }

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="auth-shell">
      <div className="auth-shell__glow auth-shell__glow--violet" aria-hidden="true" />
      <div className="auth-shell__glow auth-shell__glow--pink" aria-hidden="true" />
      <div className="auth-shell__glow auth-shell__glow--cyan" aria-hidden="true" />

      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-card__brand">
          <BarsLogo size="lg" hideLeftBars />
        </div>

        <div className="auth-card__head">
          <h1>Welcome back</h1>
          <p>Sign in to your voice calling agent workspace.</p>
        </div>

        <label className="auth-card__field">
          <span>Email</span>
          <Input
            type="email"
            placeholder="you@company.com"
            value={email}
            autoComplete="email"
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>

        <label className="auth-card__field">
          <span>Password</span>
          <Input
            type="password"
            placeholder="Enter your password"
            value={password}
            autoComplete="current-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>

        {error ? <p className="auth-card__error">{error}</p> : null}

        <Button variant="primary" fullWidth type="submit" disabled={isSubmitting || !email || !password}>
          {isSubmitting ? "Signing in..." : "Sign in"}
        </Button>

        {GOOGLE_CLIENT_ID ? (
          <>
            <div
              aria-hidden="true"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                margin: "-8px 0 -6px",
                color: "#94a3b8",
                fontSize: 12
              }}
            >
              <span style={{ flex: 1, height: 1, background: "#e2e8f0" }} />
              <span>or</span>
              <span style={{ flex: 1, height: 1, background: "#e2e8f0" }} />
            </div>
            <div
              ref={googleBtnRef}
              // Fixed height reserves the button's space so the card doesn't
              // jump/shift when the Google button finishes loading.
              style={{ display: "flex", justifyContent: "center", alignItems: "center", height: 44 }}
            />
          </>
        ) : null}

        <p
          className="auth-card__note"
          style={{ marginTop: 14, fontSize: 12, color: "#64748b", textAlign: "center", lineHeight: 1.5 }}
        >
          For your security, please don't share these credentials with anyone.
        </p>
      </form>
    </div>
  );
}
