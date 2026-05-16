import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Settings2,
  Phone,
  Mic,
  FileText,
  Star,
  Workflow as WorkflowIcon,
  Upload,
  PlayCircle,
  CheckCircle2,
  Mail,
  LifeBuoy,
  Building2
} from "lucide-react";
import { useAuthStore } from "@/stores/authStore";

// ─── Pricing data ─────────────────────────────────────────────────────────
// Defaults: Plivo + Deepgram Nova-3 + Gemini 2.5 Flash + Cartesia Sonic-3.

const USD_TO_INR = 84.1;

const DEFAULT_STACK = [
  { category: "Telephony", provider: "Plivo", dot: "#8b5cf6", perMin: 0.74, baseMonth: 250 },
  { category: "Speech-to-Text", provider: "Deepgram · Nova-3", dot: "#3b82f6", perMin: 0.65, baseMonth: 0 },
  { category: "LLM", provider: "Google Gemini · 2.5 Flash", dot: "#10b981", perMin: 0.09, baseMonth: 0 },
  { category: "Text-to-Speech", provider: "Cartesia · Sonic-3", dot: "#ec4899", perMin: 1.51, baseMonth: 3280 }
] as const;

// Use consistent 2-decimal formatting throughout the calculator so per-row
// values visibly sum to the displayed totals. Indian numbering for separators.
const inr = (n: number) =>
  `₹${n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const usd = (n: number) => `$${(n / USD_TO_INR).toFixed(2)}`;

// ─── Brand mark ───────────────────────────────────────────────────────────

function BrandMark({ size = "default" }: { size?: "default" | "small" }) {
  const cls = size === "small" ? "lp-brand lp-brand--small" : "lp-brand";
  return (
    <Link to="/" className={cls}>
      <div className="lp-brand__bars" aria-hidden="true">
        <span /><span /><span /><span /><span /><span />
      </div>
      <span className="lp-brand__text">AI CallAgent</span>
    </Link>
  );
}

// ─── Hero visual: an animated "live call" conversation ────────────────────

type Turn = { speaker: "agent" | "user"; text: string };
type HistoryItem = Turn & { id: number };

const CALL_SCRIPT: Turn[] = [
  { speaker: "agent", text: "Hi Priya, this is Maya from NxtWave. Got a couple of minutes to talk about the Fullstack role?" },
  { speaker: "user",  text: "Sure, please go ahead." },
  { speaker: "agent", text: "Could you walk me through a recent Spring Boot project you shipped?" },
  { speaker: "user",  text: "I built a payment microservice that handles fifty thousand requests a day." },
  { speaker: "agent", text: "Nice. How did you handle retries on payment failures?" }
];

const TYPING_MS = 1000;          // "speaking" animation duration before text appears
const READ_MS_PER_CHAR = 38;     // pace text on screen by length
const READ_MIN_MS = 1600;        // minimum dwell so short replies are still readable

function formatClock(s: number) {
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function HeroVisual() {
  const [turnIdx, setTurnIdx] = useState(0);
  const [phase, setPhase] = useState<"typing" | "speaking">("typing");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [elapsed, setElapsed] = useState(24);
  const idCounter = useRef(0);

  // Tick call duration once per second.
  useEffect(() => {
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  // For each turn: start typing, switch to speaking, then advance.
  // Cleanup clears the timers so StrictMode's double-invocation in dev
  // can't double-schedule (and we don't need a manual mount guard).
  useEffect(() => {
    const current = CALL_SCRIPT[turnIdx % CALL_SCRIPT.length];
    const readMs = Math.max(READ_MIN_MS, current.text.length * READ_MS_PER_CHAR);

    setPhase("typing");

    const t1 = window.setTimeout(() => setPhase("speaking"), TYPING_MS);
    const t2 = window.setTimeout(() => {
      setHistory((prev) => [...prev, { ...current, id: idCounter.current++ }].slice(-3));
      setTurnIdx((i) => i + 1);
    }, TYPING_MS + readMs);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [turnIdx]);

  const current = CALL_SCRIPT[turnIdx % CALL_SCRIPT.length];

  return (
    <div className="lp-hero-card">
      {/* Top strip: live indicator + timer */}
      <div className="lp-hero-card__head">
        <div className="lp-hero-card__live">
          <span className="lp-hero-card__live-dot" aria-hidden="true" />
          <span>Live call</span>
        </div>
        <div className="lp-hero-card__clock">{formatClock(elapsed)}</div>
      </div>

      {/* Caller info */}
      <div className="lp-hero-card__caller">
        <div className="lp-hero-card__caller-avatar" aria-hidden="true">PR</div>
        <div className="lp-hero-card__caller-info">
          <strong>Priya Ramesh</strong>
          <span>Java Fullstack · +91 98XXX 4321</span>
        </div>
        <div className="lp-hero-card__caller-badge">Outbound</div>
      </div>

      {/* Chat: alternating left (agent) / right (candidate) bubbles */}
      <div className="lp-hero-card__chat">
        {history.map((msg) => (
          <div key={msg.id} className={`lp-hero-card__bubble is-${msg.speaker}`}>
            <span className="lp-hero-card__bubble-label">
              {msg.speaker === "agent" ? "Agent" : "Candidate"}
            </span>
            <span className="lp-hero-card__bubble-text">{msg.text}</span>
          </div>
        ))}

        {/* Active bubble — re-keyed per turn so the fade-in re-fires */}
        <div
          key={`active-${turnIdx}`}
          className={`lp-hero-card__bubble is-${current.speaker} is-active`}
        >
          <span className="lp-hero-card__bubble-label">
            {current.speaker === "agent" ? "Agent" : "Candidate"}
          </span>
          {phase === "typing" ? (
            <span className="lp-hero-card__typing" aria-label="speaking">
              <span /><span /><span />
            </span>
          ) : (
            <span className="lp-hero-card__bubble-text">{current.text}</span>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Pricing calculator ───────────────────────────────────────────────────

function PricingCalculator() {
  const [callsPerMonth, setCallsPerMonth] = useState(1000);
  const [minutesPerCall, setMinutesPerCall] = useState(7);

  const { perMinTotal, baseMonth, totalMinutes, usage, monthly, perCall } = useMemo(() => {
    const perMinTotal = DEFAULT_STACK.reduce((s, r) => s + r.perMin, 0);
    const baseMonth = DEFAULT_STACK.reduce((s, r) => s + r.baseMonth, 0);
    const totalMinutes = callsPerMonth * minutesPerCall;
    const usage = perMinTotal * totalMinutes;
    const monthly = usage + baseMonth;
    const perCall = monthly / Math.max(1, callsPerMonth);
    return { perMinTotal, baseMonth, totalMinutes, usage, monthly, perCall };
  }, [callsPerMonth, minutesPerCall]);

  return (
    <div className="lp-calc">
      <div className="lp-calc__inputs">
        <label className="lp-calc__input">
          <span>Calls per month</span>
          <input
            type="number"
            min={1}
            value={callsPerMonth}
            onChange={(e) => setCallsPerMonth(Math.max(1, parseInt(e.target.value) || 1))}
          />
        </label>
        <label className="lp-calc__input">
          <span>Average minutes per call</span>
          <input
            type="number"
            min={1}
            step={0.5}
            value={minutesPerCall}
            onChange={(e) => setMinutesPerCall(Math.max(1, parseFloat(e.target.value) || 1))}
          />
        </label>
        <div className="lp-calc__input">
          <span>Total minutes</span>
          <div className="lp-calc__readonly">{totalMinutes.toLocaleString("en-IN")}</div>
        </div>
      </div>

      <div className="lp-calc__divider" />

      <div className="lp-calc__breakdown">
        {DEFAULT_STACK.map((row) => {
          const u = row.perMin * totalMinutes;
          return (
            <div key={row.category} className="lp-calc__row">
              <div className="lp-calc__row-cat">
                <span className="lp-calc__row-dot" style={{ background: row.dot }} aria-hidden="true" />
                <div className="lp-calc__row-cat-text">
                  <span>{row.category}</span>
                  <small>{row.provider}</small>
                </div>
              </div>
              <div className="lp-calc__row-num">{inr(row.perMin)}<small>/min</small></div>
              <div className="lp-calc__row-num">{inr(u)}<small>/mo</small></div>
              <div className="lp-calc__row-num">{row.baseMonth ? `${inr(row.baseMonth)}` : "—"}<small>{row.baseMonth ? "/mo fixed" : ""}</small></div>
            </div>
          );
        })}
      </div>

      <div className="lp-calc__divider" />

      <div className="lp-calc__totals">
        <div className="lp-calc__total">
          <div className="lp-calc__total-label">Per call</div>
          <div className="lp-calc__total-value">{inr(perCall)}</div>
          <div className="lp-calc__total-sub">{usd(perCall)} · {minutesPerCall} min</div>
        </div>
        <div className="lp-calc__total">
          <div className="lp-calc__total-label">Per minute (blended)</div>
          <div className="lp-calc__total-value">{inr(perMinTotal + baseMonth / Math.max(1, totalMinutes))}</div>
          <div className="lp-calc__total-sub">includes fixed base</div>
        </div>
        <div className="lp-calc__total lp-calc__total--primary">
          <div className="lp-calc__total-label">Monthly</div>
          <div className="lp-calc__total-value">{inr(monthly)}</div>
          <div className="lp-calc__total-sub">{usd(monthly)} · {callsPerMonth.toLocaleString("en-IN")} calls</div>
        </div>
      </div>

      <div className="lp-calc__footnote">
        Usage <span>{inr(usage)}</span> + fixed base <span>{inr(baseMonth)}</span> = <strong>{inr(monthly)}</strong>/month.
        Estimates only — actual cost depends on answer rate, handle time, and concurrency.
        See the <Link to="/documentation/pricing-cost">full pricing breakdown</Link> for assumptions and every provider option.
      </div>
    </div>
  );
}

// ─── Page content ─────────────────────────────────────────────────────────

const features = [
  {
    icon: Settings2,
    title: "Forty-plus agent fields",
    desc: "Prompt, voice, model, interruption thresholds, endpointing, retry logic, voicemail detection — editable per agent without code."
  },
  {
    icon: Phone,
    title: "Bring-your-own telephony",
    desc: "Plivo ships out of the box. Add a number, attach an agent, and outbound dialing works end-to-end."
  },
  {
    icon: Mic,
    title: "Swap STT, TTS, and LLM",
    desc: "Deepgram, Cartesia, OpenAI Whisper for STT. Cartesia, ElevenLabs, Azure for TTS. Gemini, OpenAI, Groq, Cerebras for the brain."
  },
  {
    icon: FileText,
    title: "Transcripts and summaries",
    desc: "Every turn captured with speaker labels. Post-call summaries and structured data extraction run automatically."
  },
  {
    icon: Star,
    title: "Skill ratings in five minutes",
    desc: "Each completed call is scored on self-introduction, communication, and the skills you define — ready to filter and export."
  },
  {
    icon: WorkflowIcon,
    title: "Campaigns and batches",
    desc: "Reusable campaigns with retry rules and call windows, or one-off CSV uploads. Pause, resume, and monitor in real time."
  }
];

const steps = [
  { icon: Settings2,   t: "Configure an agent",   d: "Write the system prompt, pick the language and voice, set interruption and endpointing behaviour." },
  { icon: Upload,      t: "Upload candidates",    d: "A CSV of phone numbers and names, or a single number for a quick test. Define retry windows." },
  { icon: PlayCircle,  t: "Launch the campaign",  d: "Calls run in parallel through the worker queue. Pause, resume, or rerun individual numbers any time." },
  { icon: CheckCircle2, t: "Review and export",   d: "Transcripts, summaries, and ratings appear automatically. Export filtered CSVs for downstream teams." }
];

const stackChips = [
  { dot: "#8b5cf6", label: "Telephony", value: "Plivo" },
  { dot: "#3b82f6", label: "Speech-to-Text", value: "Deepgram Nova-3" },
  { dot: "#10b981", label: "LLM", value: "Gemini 2.5 Flash" },
  { dot: "#ec4899", label: "Text-to-Speech", value: "Cartesia Sonic-3" }
];

const roles = [
  { role: "Admin", desc: "Workspace settings, credentials, user management, and every destructive action." },
  { role: "Manager", desc: "Configure agents, run campaigns and batches, manage numbers, review calls." },
  { role: "Recruiter", desc: "Launch campaigns and batches, review transcripts, export results. No infrastructure access." },
  { role: "Viewer", desc: "Read-only access to dashboards, call history, ratings, and documentation." }
];

// ─── Plan tiers ───────────────────────────────────────────────────────────

interface Plan {
  name: string;
  tagline: string;
  price: string;
  priceSuffix: string;
  rateNote: string;
  featured: boolean;
  features: string[];
}

// Pricing model: ₹5 per call-minute. Each plan bundles a monthly minute
// allowance — the monthly price is (minutes included × ₹5).
const plans: Plan[] = [
  {
    name: "Starter",
    tagline: "For small teams running their first screening campaigns.",
    price: "₹2,500",
    priceSuffix: "/ month",
    rateNote: "₹5 / min · 500 minutes included",
    featured: false,
    features: [
      "500 screening minutes every month",
      "Extra minutes billed at ₹5 / min",
      "Up to 3 voice agents",
      "5 team seats",
      "1 concurrent call",
      "Transcripts, summaries & skill ratings",
      "Campaigns, batches & CSV upload",
      "Email support"
    ]
  },
  {
    name: "Growth",
    tagline: "For scaling recruitment teams running high call volume.",
    price: "₹25,000",
    priceSuffix: "/ month",
    rateNote: "₹5 / min · 5,000 minutes included",
    featured: true,
    features: [
      "5,000 screening minutes every month",
      "Extra minutes billed at ₹5 / min",
      "Up to 15 voice agents",
      "25 team seats",
      "5 concurrent calls",
      "Includes everything in Starter",
      "Webhooks & developer API access",
      "Audit log & role-based access",
      "Priority email support"
    ]
  },
  {
    name: "Enterprise",
    tagline: "For organizations screening at scale across many teams.",
    price: "₹1,00,000",
    priceSuffix: "/ month",
    rateNote: "₹5 / min · 20,000 minutes included",
    featured: false,
    features: [
      "20,000+ screening minutes every month",
      "Volume rates below ₹5 / min available",
      "Unlimited voice agents & team seats",
      "High concurrency for peak hiring",
      "Includes everything in Growth",
      "Multi-organization platform console",
      "Dedicated onboarding & SLA",
      "Security review & procurement support",
      "SSO / custom integrations on request"
    ]
  },
  {
    name: "Custom",
    tagline: "Name your monthly budget — the plan sizes itself to fit.",
    price: "You decide",
    priceSuffix: "your budget",
    rateNote: "₹5 / min · minutes scale to your spend",
    featured: false,
    features: [
      "Set any monthly budget you want",
      "Minutes auto-calculated at ₹5 / min",
      "Agents, seats & concurrency scale automatically",
      "Includes everything in Growth",
      "Adjust your budget any time",
      "Great for seasonal or unpredictable volume",
      "Dedicated onboarding & support"
    ]
  }
];

// ─── Main landing page ────────────────────────────────────────────────────

export default function LandingPage() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="lp">
      {/* Top navigation */}
      <header className="lp-nav">
        <BrandMark />
        <nav className="lp-nav__links">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="#pricing">Pricing</a>
          <a href="#support">Support</a>
          <Link to="/documentation">Docs</Link>
        </nav>
        <div className="lp-nav__actions">
          <Link to="/login" className="lp-nav__signin">Sign in</Link>
          <Link to="/login" className="lp-nav__cta">
            Get started
            <ArrowRight size={14} />
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="lp-hero">
        <div className="lp-hero__copy">
          <h1>
            AI voice agents for
            <br />
            <span className="lp-hero__accent">every conversation that scales.</span>
          </h1>
          <p>
            Build a voice agent, point it at a list of numbers, and run hundreds of natural phone
            conversations in parallel — candidate screening, customer support, surveys, reminders,
            lead qualification. Transcripts, summaries, and insights ready the moment each call ends.
          </p>
          <div className="lp-hero__ctas">
            <Link to="/login" className="lp-btn lp-btn--primary">
              Sign in to workspace
              <ArrowRight size={14} />
            </Link>
            <a href="#how-it-works" className="lp-link">
              See how it works
              <ArrowRight size={13} />
            </a>
          </div>
          <ul className="lp-hero__meta">
            <li><Check size={13} /> Bring your own provider keys</li>
            <li><Check size={13} /> Self-hostable</li>
            <li><Check size={13} /> Per-call transcripts and ratings</li>
          </ul>
        </div>
        <HeroVisual />
      </section>

      {/* Provider line */}
      <section className="lp-providers">
        <span className="lp-providers__label">Built on</span>
        <div className="lp-providers__items">
          <span>Plivo</span>
          <span className="lp-providers__sep">·</span>
          <span>Deepgram Nova-3</span>
          <span className="lp-providers__sep">·</span>
          <span>Google Gemini 2.5 Flash</span>
          <span className="lp-providers__sep">·</span>
          <span>Cartesia Sonic-3</span>
          <span className="lp-providers__sep">·</span>
          <span>OpenAI</span>
          <span className="lp-providers__sep">·</span>
          <span>MongoDB</span>
          <span className="lp-providers__sep">·</span>
          <span>Redis</span>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="lp-section">
        <div className="lp-section__head">
          <span className="lp-section__label">Features</span>
          <h2>Built for the workflow, not the demo.</h2>
          <p>Every screen, queue, and webhook exists because a hiring team asked for it.</p>
        </div>
        <div className="lp-features">
          {features.map((f, i) => {
            const Icon = f.icon;
            return (
              <article key={f.title} className="lp-feature">
                <div className="lp-feature__head">
                  <span className="lp-feature__icon"><Icon size={18} strokeWidth={1.75} /></span>
                  <span className="lp-feature__num">{String(i + 1).padStart(2, "0")}</span>
                </div>
                <h3>{f.title}</h3>
                <p>{f.desc}</p>
              </article>
            );
          })}
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="lp-section lp-section--alt">
        <div className="lp-section__head">
          <span className="lp-section__label">Workflow</span>
          <h2>From a list of candidates to a ranked shortlist in four moves.</h2>
        </div>
        <ol className="lp-steps">
          {steps.map((s, i) => {
            const Icon = s.icon;
            return (
              <li key={s.t} className="lp-step">
                <div className="lp-step__rail" aria-hidden="true">
                  <span className="lp-step__node"><Icon size={16} strokeWidth={1.75} /></span>
                  {i < steps.length - 1 && <span className="lp-step__line" />}
                </div>
                <span className="lp-step__num">Step {String(i + 1).padStart(2, "0")}</span>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </li>
            );
          })}
        </ol>
        <div className="lp-section__cta">
          <Link to="/register" className="lp-btn lp-btn--primary">
            Start your first campaign
            <ArrowRight size={14} />
          </Link>
        </div>
      </section>

      {/* Plans + pricing calculator */}
      <section id="pricing" className="lp-section">
        <div className="lp-section__head">
          <span className="lp-section__label">Plans</span>
          <h2>A plan for every call volume.</h2>
          <p>
            Simple per-minute pricing at <strong>₹5 / call-minute</strong>. Every plan bundles a
            monthly minute allowance — pick a fixed tier, or choose <strong>Custom</strong> and name
            your own budget.
          </p>
        </div>

        <div className="lp-plans">
          {plans.map((plan) => (
            <article
              key={plan.name}
              className={`lp-plan ${plan.featured ? "lp-plan--featured" : ""}`}
            >
              {plan.featured ? <span className="lp-plan__badge">Most popular</span> : null}
              <h3 className="lp-plan__name">{plan.name}</h3>
              <p className="lp-plan__tagline">{plan.tagline}</p>
              <div className="lp-plan__price">
                <span className="lp-plan__price-value">{plan.price}</span>
                <span className="lp-plan__price-suffix">{plan.priceSuffix}</span>
              </div>
              <p className="lp-plan__rate">{plan.rateNote}</p>
              <ul className="lp-plan__features">
                {plan.features.map((f) => (
                  <li key={f}>
                    <Check size={14} />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <div className="lp-section__head lp-section__head--split">
          <div>
            <span className="lp-section__label">Pricing</span>
            <h2>Transparent, usage-based — no per-call markup.</h2>
            <p>
              AI CallAgent is self-hosted, so you pay your providers directly. The calculator below uses the production stack defaults:
              Plivo, Deepgram Nova-3, Gemini 2.5 Flash, and Cartesia Sonic-3.
            </p>
          </div>
          <Link to="/documentation/pricing-cost" className="lp-link lp-link--strong">
            Compare every provider
            <ArrowRight size={13} />
          </Link>
        </div>

        <div className="lp-stack-chips" role="list">
          {stackChips.map((chip) => (
            <div key={chip.label} className="lp-stack-chip" role="listitem">
              <span className="lp-stack-chip__dot" style={{ background: chip.dot }} />
              <div>
                <div className="lp-stack-chip__label">{chip.label}</div>
                <div className="lp-stack-chip__value">{chip.value}</div>
              </div>
            </div>
          ))}
        </div>

        <PricingCalculator />
      </section>

      {/* Roles */}
      <section className="lp-section lp-section--alt">
        <div className="lp-section__head">
          <span className="lp-section__label">Access</span>
          <h2>Four built-in roles, enforced in the API.</h2>
          <p>Role changes take effect within seconds — no re-login required.</p>
        </div>
        <div className="lp-roles">
          {roles.map((r) => (
            <div key={r.role} className="lp-role">
              <h3>{r.role}</h3>
              <p>{r.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Support */}
      <section id="support" className="lp-section">
        <div className="lp-section__head">
          <span className="lp-section__label">Support</span>
          <h2>Help when your team needs it.</h2>
          <p>
            Talk to a real person about onboarding, provider setup, or anything that comes up
            while you run campaigns. We answer fast.
          </p>
        </div>
        <div className="lp-support">
          <a href="mailto:support@aicallagent.com" className="lp-support__channel">
            <span className="lp-support__icon"><Mail size={18} /></span>
            <div className="lp-support__body">
              <strong>Email support</strong>
              <span>support@aicallagent.com</span>
              <p>For setup help, billing questions, and account issues.</p>
            </div>
          </a>
          <Link to="/documentation" className="lp-support__channel">
            <span className="lp-support__icon"><LifeBuoy size={18} /></span>
            <div className="lp-support__body">
              <strong>Documentation</strong>
              <span>Guides &amp; references</span>
              <p>Step-by-step setup, architecture, and troubleshooting.</p>
            </div>
          </Link>
          <a href="mailto:sales@aicallagent.com" className="lp-support__channel">
            <span className="lp-support__icon"><Building2 size={18} /></span>
            <div className="lp-support__body">
              <strong>Enterprise &amp; sales</strong>
              <span>sales@aicallagent.com</span>
              <p>Multi-team rollouts, custom quotas, and procurement.</p>
            </div>
          </a>
        </div>
      </section>

      {/* Final call-to-action */}
      <section className="lp-cta-band">
        <div className="lp-cta-band__inner">
          <h2>Ready to put AI on the phone?</h2>
          <p>
            Spin up a workspace, build your first voice agent for any use case, and place a
            real call today — screening, support, surveys, and more.
          </p>
          <div className="lp-cta-band__actions">
            <Link to="/register" className="lp-btn lp-btn--primary lp-btn--lg">
              Create your workspace
              <ArrowRight size={14} />
            </Link>
            <a href="mailto:sales@aicallagent.com" className="lp-btn lp-btn--ghost lp-btn--lg">
              Talk to sales
            </a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="lp-footer">
        <div className="lp-footer__grid">
          <div className="lp-footer__brand">
            <BrandMark />
            <p>
              AI voice screening for high-volume hiring teams. Configure once,
              run thousands of structured phone interviews in parallel.
            </p>
            <div className="lp-footer__stack">
              <span className="lp-footer__stack-dot" style={{ background: "#8b5cf6" }} />
              <span className="lp-footer__stack-dot" style={{ background: "#3b82f6" }} />
              <span className="lp-footer__stack-dot" style={{ background: "#10b981" }} />
              <span className="lp-footer__stack-dot" style={{ background: "#ec4899" }} />
            </div>
          </div>

          <div className="lp-footer__col">
            <h4>Product</h4>
            <ul>
              <li><a href="#features">Features</a></li>
              <li><a href="#how-it-works">How it works</a></li>
              <li><a href="#pricing">Pricing</a></li>
            </ul>
          </div>

          <div className="lp-footer__col">
            <h4>Resources</h4>
            <ul>
              <li><Link to="/documentation">Documentation</Link></li>
              <li><Link to="/documentation/pricing-cost">Pricing breakdown</Link></li>
              <li><a href="#support">Support</a></li>
              <li><a href="mailto:support@aicallagent.com">Contact support</a></li>
            </ul>
          </div>

          <div className="lp-footer__col">
            <h4>Workspace</h4>
            <ul>
              <li><Link to="/login">Sign in</Link></li>
              <li><Link to="/register">Create account</Link></li>
              <li><Link to="/documentation#getting-started">Getting started</Link></li>
            </ul>
          </div>
        </div>

        <div className="lp-footer__bar">
          <div className="lp-footer__bar-left">
            <span>© {new Date().getFullYear()} AI CallAgent</span>
            <span className="lp-footer__bar-sep">·</span>
          </div>
          <div className="lp-footer__bar-right">
            <span>Built for hiring teams.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
