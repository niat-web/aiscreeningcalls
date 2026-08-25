import { Fragment, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { PhoneCall, AudioLines, Sparkles, Volume2, CalendarCheck, Star, Globe2, Gauge, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { setDocumentTheme } from "@/stores/themeStore";
import { BarsLogo } from "@/components/brand/BarsLogo";
import type { CurrentUser } from "@/types";

// Rotating one-liners shown under the headline in the animated showcase panel.
const SHOWCASE_LINES = [
  "Places real phone calls and talks naturally — in 20+ languages.",
  "Understands answers live, then auto-scores every transcript.",
  "Books interviews on Google Calendar and calls back on time.",
  "Scales from 10 to thousands of calls a day."
];

// The four stages of a live call turn, animated as a flowing pipeline.
const PIPELINE = [
  { icon: PhoneCall, label: "Call" },
  { icon: AudioLines, label: "Listen" },
  { icon: Sparkles, label: "Think" },
  { icon: Volume2, label: "Speak" }
];

// Floating feature chips that drift in the showcase.
const SHOWCASE_CHIPS = [
  { icon: Gauge, text: "~2s responses" },
  { icon: Globe2, text: "20+ languages" },
  { icon: CalendarCheck, text: "Auto-scheduling" },
  { icon: Star, text: "Auto-rated calls" }
];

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
    callback?: (response: GoogleCredentialResponse) => void;
    ux_mode?: "popup" | "redirect";
    login_uri?: string;
    use_fedcm_for_prompt?: boolean;
  }) => void;
  renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
}

// Backend base for the Google redirect target (where Google POSTs the credential
// on a full-page sign-in). Mirrors the api client's base URL.
const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:3000/api";
const GOOGLE_REDIRECT_URI = `${API_BASE.replace(/\/+$/, "")}/auth/google/redirect`;

// Human-readable messages for the ?gerror=… the backend redirect appends.
const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  not_registered: "This email is not registered. Please contact your administrator to get access.",
  invalid: "Google sign-in could not be verified. Please try again.",
  unverified: "Your Google email could not be verified.",
  csrf: "Google sign-in expired. Please try again.",
  missing: "Google sign-in was incomplete. Please try again.",
  disabled: "Google sign-in is not enabled. Use your email and password."
};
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
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const [lineIdx, setLineIdx] = useState(0);
  // True from the very first render when we're returning from the Google redirect
  // with a token in the URL — lets us show a clean "Signing you in…" loader
  // instead of flashing the login form while we exchange the token.
  const [finalizing, setFinalizing] = useState(
    () => typeof window !== "undefined" && /[#&]gauth=/.test(window.location.hash)
  );

  // Cycle the showcase tagline every few seconds.
  useEffect(() => {
    const t = setInterval(() => setLineIdx((i) => (i + 1) % SHOWCASE_LINES.length), 3200);
    return () => clearInterval(t);
  }, []);

  // The login page always renders in light theme (the per-account dark theme
  // applies only inside the signed-in app).
  useEffect(() => {
    setDocumentTheme("light");
  }, []);

  const setToken = useAuthStore((state) => state.setToken);

  // Handle the return from the full-page Google redirect. The backend sends the
  // browser back to /login with either #gauth=<jwt> (success) or ?gerror=<reason>
  // (failure). On success we store the token, fetch the user, and go in.
  useEffect(() => {
    const hash = window.location.hash;
    const params = new URLSearchParams(window.location.search);
    const gerror = params.get("gerror");

    if (gerror) {
      setError(GOOGLE_ERROR_MESSAGES[gerror] ?? "Google sign-in failed. Please try again.");
      setFinalizing(false);
      // Strip the query so a refresh doesn't re-show the error.
      window.history.replaceState(null, "", window.location.pathname);
      return;
    }

    const match = /[#&]gauth=([^&]+)/.exec(hash);
    if (!match) return;
    const token = decodeURIComponent(match[1]);
    // Clear the fragment immediately so the token never lingers in the URL.
    window.history.replaceState(null, "", window.location.pathname);

    setIsSubmitting(true);
    setToken(token);
    api
      .get<CurrentUser>("/auth/me")
      .then((res) => {
        setSession(res.data, token);
        navigate("/dashboard", { replace: true });
      })
      .catch(() => {
        setError("Google sign-in could not be completed. Please try again.");
        setFinalizing(false);
      })
      .finally(() => setIsSubmitting(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        // Full-page redirect (not a popup): the whole tab navigates to Google's
        // account chooser, then Google POSTs the credential to login_uri (our
        // backend), which redirects the browser back to /login.
        ux_mode: "redirect",
        login_uri: GOOGLE_REDIRECT_URI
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

  // Returning from Google with a token → show a clean full-screen loader (not the
  // login form) while we exchange it, so the user goes "straight into" the app.
  if (finalizing && !error) {
    return (
      <div className="auth-shell auth-finalizing">
        <div className="auth-finalizing__inner">
          <span className="auth-finalizing__spinner" aria-hidden="true" />
          <p className="auth-finalizing__text">Signing you in…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-shell auth-shell--split">
      <div className="auth-split">
        {/* ── LEFT: animated product showcase (60%) ───────────────────────── */}
        <aside className="auth-aside" aria-hidden="true">
          <div className="aside-aurora aside-aurora--1" />
          <div className="aside-aurora aside-aurora--2" />
          <div className="aside-aurora aside-aurora--3" />
          <div className="aside-grid" />

          <div className="aside-content">
            <div className="aside-brand">
              <span className="aside-brand__bars">
                <i /><i /><i /><i />
              </span>
              NxtDial
            </div>

            <h2 className="aside-headline">
              Voice AI that <span className="aside-grad">screens, scores &amp; schedules</span> — at scale.
            </h2>

            <div className="aside-rotator">
              {SHOWCASE_LINES.map((line, i) => (
                <span key={line} className={`aside-rotator__line${i === lineIdx ? " is-active" : ""}`}>
                  {line}
                </span>
              ))}
            </div>

            {/* Live-call scene: pulsing mic + equalizer, flowing pipeline */}
            <div className="aside-scene">
              <div className="scene-orb">
                <span className="scene-ring" />
                <span className="scene-ring" />
                <span className="scene-ring" />
                <span className="scene-eq">
                  <i /><i /><i /><i /><i /><i /><i />
                </span>
              </div>

              <div className="scene-pipeline">
                {PIPELINE.map((node, i) => {
                  const Icon = node.icon;
                  return (
                    <Fragment key={node.label}>
                      <div className="pipe-node">
                        <span className="pipe-node__icon" style={{ animationDelay: `${i * 2}s` }}>
                          <Icon size={18} />
                        </span>
                        <span className="pipe-node__label">{node.label}</span>
                      </div>
                      {i < PIPELINE.length - 1 && (
                        <span className="pipe-seg">
                          <span className="pipe-comet" style={{ animationDelay: `${0.4 + i * 2}s` }} />
                        </span>
                      )}
                    </Fragment>
                  );
                })}
              </div>
            </div>

            <div className="aside-chips">
              {SHOWCASE_CHIPS.map((chip, i) => {
                const Icon = chip.icon;
                return (
                  <span className="aside-chip" key={chip.text} style={{ animationDelay: `${i * 0.6}s` }}>
                    <Icon size={14} /> {chip.text}
                  </span>
                );
              })}
            </div>
          </div>
        </aside>

        {/* ── RIGHT: login card (50%) ─────────────────────────────────────── */}
        <div className="auth-right">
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
          <div className="auth-card__password">
            <Input
              type={showPassword ? "text" : "password"}
              placeholder="Enter your password"
              value={password}
              autoComplete="current-password"
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="auth-card__password-toggle"
              aria-label={showPassword ? "Hide password" : "Show password"}
              title={showPassword ? "Hide password" : "Show password"}
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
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
      </div>
    </div>
  );
}
