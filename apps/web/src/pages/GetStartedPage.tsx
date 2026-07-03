import { useMemo, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Phone,
  Star,
  ShieldCheck,
  Clock
} from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { useSubmitLead } from "@/hooks/usePlatform";
import { toast } from "@/components/ui/Toast";
import { BarsLogo } from "@/components/brand/BarsLogo";

// ─── Get started page ──────────────────────────────────────────────────────
// A dedicated, full-page version of the old landing-page lead modal. The
// landing CTAs now navigate here with ?source=…&plan=… so the intent (which
// button was clicked, which plan was picked) still reaches the sales inbox.
// The form logic — fields, custom-budget auto-sizing, message folding, and the
// useSubmitLead mutation — is unchanged from the modal it replaces.

const PLAN_RATE = 4; // ₹ per call-minute — mirrors deriveCustomQuota() on the server.

function deriveLeadQuota(monthlyBudget: number) {
  const minutes = Math.max(0, Math.floor(monthlyBudget / PLAN_RATE));
  return {
    minutes,
    agents: Math.max(1, Math.floor(minutes / 250)),
    seats: Math.max(1, Math.floor(minutes / 100)),
    concurrent: Math.max(1, Math.floor(minutes / 800))
  };
}

// Copy per entry-point. `source` is passed straight through to the lead record;
// the heading/sub adapt so the page reads right for the button that opened it.
const SOURCE_COPY: Record<string, { title: string; sub: string }> = {
  get_started: {
    title: "Get started with Veytrix AI",
    sub: "Tell us a little about your team and we'll set you up — a real person replies within one business day."
  },
  start_campaign: {
    title: "Start your first campaign",
    sub: "Share a few details and we'll help you launch your first screening campaign end to end."
  },
  create_workspace: {
    title: "Create your workspace",
    sub: "Give us the basics and we'll provision your workspace and walk you through onboarding."
  },
  talk_to_sales: {
    title: "Talk to our team",
    sub: "Have questions about scale, pricing, or integrations? Send a note and we'll be in touch."
  }
};

const PLAN_OPTIONS = ["Starter", "Growth", "Enterprise", "Custom"] as const;

// Value bullets shown in the left rail — same promises made across the landing.
const TRUST_POINTS = [
  { icon: Phone, title: "Live from day one", desc: "Telephony works out of the box — add a number, build an agent, place a call. No code." },
  { icon: Star, title: "Ratings in minutes", desc: "Every call is transcribed, summarized, and scored on the skills you define." },
  { icon: ShieldCheck, title: "Bring your own keys", desc: "Use your own telephony and AI provider credentials. Your data stays yours." }
];

export default function GetStartedPage() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [searchParams] = useSearchParams();

  const source = searchParams.get("source") || "get_started";
  const initialPlan = searchParams.get("plan") || "";
  const copy = SOURCE_COPY[source] ?? SOURCE_COPY.get_started;

  const submitLead = useSubmitLead();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [message, setMessage] = useState("");
  const [plan, setPlan] = useState(initialPlan);
  const [budget, setBudget] = useState(50000);
  const [mobile, setMobile] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const derived = useMemo(() => deriveLeadQuota(budget), [budget]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      toast.error("Please enter your name and email.");
      return;
    }
    // Fold the chosen plan (and the custom budget + auto-sized usage) into the
    // message so the super-admin sees exactly what the visitor asked for.
    let planNote = "";
    if (plan === "Custom") {
      planNote =
        `Plan of interest: Custom — budget ₹${budget.toLocaleString("en-IN")}/month ` +
        `(≈ ${derived.minutes.toLocaleString("en-IN")} min, ${derived.agents} agents, ` +
        `${derived.seats} seats, ${derived.concurrent} concurrent).`;
    } else if (plan) {
      planNote = `Plan of interest: ${plan}.`;
    }
    const contactNote = mobile.trim() ? `Mobile number: ${mobile.trim()}` : "";
    const fullMessage = [contactNote, planNote, message.trim()].filter(Boolean).join("\n\n");

    submitLead.mutate(
      {
        name: name.trim(),
        email: email.trim(),
        company: company.trim() || undefined,
        message: fullMessage || undefined,
        source
      },
      {
        onSuccess: () => {
          setSubmitted(true);
          toast.success("Submitted! We'll reply or call you back within one day.");
        },
        onError: () => toast.error("Couldn't submit right now. Please try again.")
      }
    );
  }

  // Signed-in users don't need a lead form — send them to the app.
  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="gs">
      {/* Top bar — brand + back to home */}
      <header className="gs-nav">
        <Link to="/" className="lp-brand" aria-label="Veytrix AI home">
          <BarsLogo size="md" hideLeftBars />
        </Link>
      </header>

      <div className="gs-grid">
        {/* ── Left rail: value + trust ─────────────────────────────────── */}
        <aside className="gs-aside">
          <span className="gs-aside__eyebrow">Get started</span>
          <h1 className="gs-aside__title">
            Run hundreds of natural phone conversations — <span className="gs-aside__accent">in parallel.</span>
          </h1>
          <p className="gs-aside__lead">
            Candidate screening, support, surveys, reminders, and alerts — one platform, with transcripts,
            summaries, and ratings ready the moment each call ends.
          </p>

          <ul className="gs-trust">
            {TRUST_POINTS.map((t) => {
              const Icon = t.icon;
              return (
                <li key={t.title} className="gs-trust__item">
                  <span className="gs-trust__icon"><Icon size={18} strokeWidth={1.75} /></span>
                  <div>
                    <strong>{t.title}</strong>
                    <span>{t.desc}</span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="gs-aside__meta">
            <span><Clock size={13} /> Reply within one business day</span>
            <span><Check size={13} /> No credit card required</span>
          </div>
        </aside>

        {/* ── Right: the form card ─────────────────────────────────────── */}
        <main className="gs-card">
          {submitted ? (
            <div className="gs-done">
              <span className="gs-done__icon"><CheckCircle2 size={30} /></span>
              <h2>You&rsquo;re all set, {name.split(" ")[0] || "there"}.</h2>
              <p>
                Thanks for reaching out. Our team will review your request and get back to you at{" "}
                <strong>{email}</strong> within one business day.
              </p>
              <div className="gs-done__actions">
                <Link to="/" className="lp-btn lp-btn--ghost">Back to home</Link>
                <Link to="/documentation" className="lp-btn lp-btn--primary">
                  Explore the docs
                  <ArrowRight size={14} />
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="gs-card__head">
                <h2 className="gs-card__title">{copy.title}</h2>
                <p className="gs-card__sub">{copy.sub}</p>
              </div>

              <form onSubmit={handleSubmit} className="gs-form">
                <div className="gs-form__row">
                  <label className="gs-field">
                    <span>Full name <em>*</em></span>
                    <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Cooper" />
                  </label>
                  <label className="gs-field">
                    <span>Work email <em>*</em></span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                    />
                  </label>
                </div>

                <div className="gs-form__row">
                  <label className="gs-field">
                    <span>Company</span>
                    <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Acme Inc." />
                  </label>
                  <label className="gs-field">
                    <span>Plan of interest</span>
                    <select value={plan} onChange={(e) => setPlan(e.target.value)}>
                      <option value="">I&rsquo;m not sure yet</option>
                      {PLAN_OPTIONS.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Mobile — on the Custom plan it shares a row with Monthly
                    budget (₹); otherwise it spans the full width. */}
                {plan === "Custom" ? (
                  <>
                    <div className="gs-form__row">
                      <label className="gs-field">
                        <span>Mobile number</span>
                        <input
                          type="tel"
                          value={mobile}
                          onChange={(e) => setMobile(e.target.value)}
                          placeholder="+91 98765 43210"
                        />
                      </label>
                      <label className="gs-field">
                        <span>Monthly budget (₹)</span>
                        <input
                          type="number"
                          min={0}
                          step={500}
                          value={budget}
                          onChange={(e) => setBudget(Math.max(0, parseInt(e.target.value) || 0))}
                        />
                      </label>
                    </div>
                    <div className="gs-derived">
                      <div className="gs-derived__head">Auto-sized at ₹{PLAN_RATE} / call-minute</div>
                      <div className="gs-derived__grid">
                        <div>
                          <strong>{derived.minutes.toLocaleString("en-IN")}</strong>
                          <small>minutes / month</small>
                        </div>
                        <div>
                          <strong>{derived.agents.toLocaleString("en-IN")}</strong>
                          <small>agents</small>
                        </div>
                        <div>
                          <strong>{derived.seats.toLocaleString("en-IN")}</strong>
                          <small>team seats</small>
                        </div>
                        <div>
                          <strong>{derived.concurrent.toLocaleString("en-IN")}</strong>
                          <small>concurrent calls</small>
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <label className="gs-field">
                    <span>Mobile number</span>
                    <input
                      type="tel"
                      value={mobile}
                      onChange={(e) => setMobile(e.target.value)}
                      placeholder="+91 98765 43210"
                    />
                  </label>
                )}

                <label className="gs-field">
                  <span>How can we help?</span>
                  <textarea
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Tell us about your use case…"
                  />
                </label>

                <button
                  type="submit"
                  className="lp-btn lp-btn--primary gs-submit"
                  disabled={submitLead.isPending}
                >
                  {submitLead.isPending ? "Submitting…" : "Submit request"}
                  <ArrowRight size={14} />
                </button>

                <p className="gs-note">
                  <Check size={12} /> No credit card required · We reply within one business day
                </p>
                <p className="gs-signin">
                  Already have an account? <Link to="/login">Sign in</Link>
                </p>
              </form>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
