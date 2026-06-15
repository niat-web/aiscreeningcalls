import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { setDocumentTheme } from "@/stores/themeStore";
import { BarsLogo } from "@/components/brand/BarsLogo";
import type { CurrentUser } from "@/types";

export default function LoginPage() {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const setSession = useAuthStore((state) => state.setSession);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  // The login page always renders in light theme (the per-account dark theme
  // applies only inside the signed-in app).
  useEffect(() => {
    setDocumentTheme("light");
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
