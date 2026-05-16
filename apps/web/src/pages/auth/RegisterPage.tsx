import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { usePlatformStatus } from "@/hooks/usePlatform";
import type { CurrentUser } from "@/types";

export default function RegisterPage() {
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const setSession = useAuthStore((state) => state.setSession);
  const [organizationName, setOrganizationName] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { data: platformStatus, isLoading: statusLoading } = usePlatformStatus();

  async function handleRegister() {
    setIsSubmitting(true);
    setError("");

    try {
      const response = await api.post<{ token: string; user: CurrentUser }>("/auth/register", {
        organizationName,
        name,
        email,
        password
      });

      setSession(response.data.user, response.data.token);
      navigate("/dashboard", { replace: true });
    } catch {
      setError("Unable to create your workspace right now.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    handleRegister();
  }

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  // Public registration is gated by the platform config. When it's off, the
  // form is replaced with a notice — only super-admins create organizations.
  if (!statusLoading && platformStatus && !platformStatus.registrationEnabled) {
    return (
      <div className="auth-shell">
        <div className="auth-shell__glow auth-shell__glow--violet" aria-hidden="true" />
        <div className="auth-shell__glow auth-shell__glow--pink" aria-hidden="true" />
        <div className="auth-shell__glow auth-shell__glow--cyan" aria-hidden="true" />
        <div className="auth-card">
          <div className="auth-card__brand">
            <div className="auth-card__logo" aria-hidden="true">
              <span /><span /><span /><span /><span /><span />
            </div>
            <span className="auth-card__wordmark">AI CallAgent</span>
          </div>
          <div className="auth-card__head">
            <h1>Registration is unavailable</h1>
            <p>
              New workspaces are created by the platform administrator. Please
              contact your administrator to get access.
            </p>
          </div>
          <Button variant="primary" fullWidth onClick={() => navigate("/login")}>
            Back to sign in
          </Button>
        </div>
      </div>
    );
  }

  const canSubmit = organizationName && name && email && password;

  return (
    <div className="auth-shell">
      <div className="auth-shell__glow auth-shell__glow--violet" aria-hidden="true" />
      <div className="auth-shell__glow auth-shell__glow--pink" aria-hidden="true" />
      <div className="auth-shell__glow auth-shell__glow--cyan" aria-hidden="true" />

      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-card__brand">
          <div className="auth-card__logo" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
          <span className="auth-card__wordmark">AI CallAgent</span>
        </div>

        <div className="auth-card__head">
          <h1>Create your workspace</h1>
          <p>You'll be the workspace admin — add teammates later in Settings.</p>
        </div>

        <label className="auth-card__field">
          <span>Organization name</span>
          <Input
            placeholder="Acme Inc."
            value={organizationName}
            onChange={(event) => setOrganizationName(event.target.value)}
          />
        </label>

        <label className="auth-card__field">
          <span>Your full name</span>
          <Input
            placeholder="Jane Cooper"
            value={name}
            autoComplete="name"
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <label className="auth-card__field">
          <span>Work email</span>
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
            placeholder="Min 8 characters"
            value={password}
            autoComplete="new-password"
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>

        {error ? <p className="auth-card__error">{error}</p> : null}

        <Button variant="primary" fullWidth type="submit" disabled={isSubmitting || !canSubmit}>
          {isSubmitting ? "Creating workspace..." : "Create workspace"}
        </Button>

        <p className="auth-card__foot">
          Already have access? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </div>
  );
}
