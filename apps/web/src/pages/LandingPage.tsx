import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, Navigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  X,
  Settings2,
  Phone,
  PhoneOff,
  PhoneIncoming,
  Mic,
  FileText,
  Star,
  Workflow as WorkflowIcon,
  Upload,
  PlayCircle,
  CheckCircle2,
  Mail,
  LifeBuoy,
  Building2,
  ChevronDown,
  Calendar,
  CalendarClock,
  Clock,
  Code2,
  BookOpen,
  MessageCircle,
  Languages,
  Users,
  ShieldCheck,
  Webhook,
  KeyRound,
  Megaphone,
  MessagesSquare,
  Zap,
  BarChart3,
  Mic2,
  Database,
  Layers,
  Briefcase,
  Headphones,
  ClipboardList,
  Bell,
  Server
} from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { useSubmitLead } from "@/hooks/usePlatform";
import { toast } from "@/components/ui/Toast";
import { BarsLogo } from "@/components/brand/BarsLogo";

// ─── Sales / demo booking ─────────────────────────────────────────────────
// Calendly URL for the "Book a Demo" CTA. Anywhere on the landing page that
// links to demo booking reads from here, so swap this one line to switch
// booking provider (e.g., Cal.com, SavvyCal).
const CALENDLY_URL =
  "https://calendly.com/kellatirupathirao049/veytrix-ai-30-min-product-demo";

// ─── Pricing data ─────────────────────────────────────────────────────────
// The ₹4 / call-minute rate, shown split across the four service categories.

const USD_TO_INR = 84.1;

const DEFAULT_STACK = [
  { category: "Telephony", dot: "#8b5cf6", perMin: 1.0 },
  { category: "Speech-to-Text", dot: "#3b82f6", perMin: 1.0 },
  { category: "LLM", dot: "#10b981", perMin: 0.5 },
  { category: "Text-to-Speech", dot: "#ec4899", perMin: 1.5 }
] as const;

// Use consistent 2-decimal formatting throughout the calculator so per-row
// values visibly sum to the displayed totals. Indian numbering for separators.
const inr = (n: number) =>
  `₹${n.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const usd = (n: number) => `$${(n / USD_TO_INR).toFixed(2)}`;

// ─── Custom-plan sizing (₹4 / call-minute) ────────────────────────────────
// Mirrors deriveCustomQuota() on the server — used for the live preview when
// a visitor picks the Custom plan in the lead form.
const PLAN_RATE = 4;
function deriveLeadQuota(monthlyBudget: number) {
  const minutes = Math.max(0, Math.floor(monthlyBudget / PLAN_RATE)); // ₹4 / call-minute
  return {
    minutes,
    agents: Math.max(1, Math.floor(minutes / 250)),
    seats: Math.max(1, Math.floor(minutes / 100)),
    concurrent: Math.max(1, Math.floor(minutes / 800))
  };
}

// ─── Brand mark ───────────────────────────────────────────────────────────

function BrandMark({ size = "default" }: { size?: "default" | "small" }) {
  const cls = size === "small" ? "lp-brand lp-brand--small" : "lp-brand";
  return (
    <Link
      to="/"
      className={cls}
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
    >
      <BarsLogo size={size === "small" ? "sm" : "md"} hideLeftBars />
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

// The card plays a full outbound call on a loop: dial the candidate, wait
// for them to pick up, run the conversation, hang up, then redial.
type CallState = "dialing" | "connecting" | "in-call" | "ended";

const CALL_STATUS_LABEL: Record<CallState, string> = {
  dialing: "Dialing",
  connecting: "Connected",
  "in-call": "Live call",
  ended: "Call ended"
};

const DIAL_MS = 3200;       // ringing duration before the candidate answers
const CONNECT_MS = 1150;    // "answered" beat before the conversation starts
const HANGUP_MS = 900;      // pause on the last turn before hanging up
const ENDED_MS = 2400;      // "call ended" screen before redialing

function HeroVisual() {
  const [callState, setCallState] = useState<CallState>("dialing");
  const [turnIdx, setTurnIdx] = useState(0);
  const [phase, setPhase] = useState<"typing" | "speaking">("typing");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const idCounter = useRef(0);

  // Call lifecycle: dial → connect → talk → hang up → (loop back to dial).
  useEffect(() => {
    if (callState === "dialing") {
      const t = window.setTimeout(() => setCallState("connecting"), DIAL_MS);
      return () => window.clearTimeout(t);
    }
    if (callState === "connecting") {
      const t = window.setTimeout(() => {
        setHistory([]);
        setTurnIdx(0);
        setElapsed(0);
        setPhase("typing");
        setCallState("in-call");
      }, CONNECT_MS);
      return () => window.clearTimeout(t);
    }
    if (callState === "ended") {
      const t = window.setTimeout(() => setCallState("dialing"), ENDED_MS);
      return () => window.clearTimeout(t);
    }
  }, [callState]);

  // The duration clock ticks only while the call is live.
  useEffect(() => {
    if (callState !== "in-call") return;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [callState]);

  // Drive the conversation one turn at a time; hang up after the last turn.
  // Cleanup clears timers so StrictMode's double-invocation can't double-fire.
  useEffect(() => {
    if (callState !== "in-call") return;

    if (turnIdx >= CALL_SCRIPT.length) {
      const t = window.setTimeout(() => setCallState("ended"), HANGUP_MS);
      return () => window.clearTimeout(t);
    }

    const current = CALL_SCRIPT[turnIdx];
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
  }, [callState, turnIdx]);

  const current = CALL_SCRIPT[turnIdx % CALL_SCRIPT.length];
  const isLive = callState === "in-call";
  const showActive = isLive && turnIdx < CALL_SCRIPT.length;

  return (
    <div className="lp-hero-card">
      {/* Top strip: call-state indicator + timer */}
      <div className="lp-hero-card__head">
        <div className={`lp-hero-card__live lp-hero-card__live--${callState}`}>
          <span className="lp-hero-card__live-dot" aria-hidden="true" />
          <span>{CALL_STATUS_LABEL[callState]}</span>
        </div>
        <div className="lp-hero-card__clock">
          {isLive || callState === "ended" ? formatClock(elapsed) : "--:--"}
        </div>
      </div>

      {/* Caller info */}
      <div className="lp-hero-card__caller">
        <div
          className={`lp-hero-card__caller-avatar ${callState === "dialing" ? "is-ringing" : ""}`}
          aria-hidden="true"
        >
          PR
        </div>
        <div className="lp-hero-card__caller-info">
          <strong>Priya Ramesh</strong>
          <span>Java Fullstack · +91 98XXX 4321</span>
        </div>
        <div className="lp-hero-card__caller-badge">Outbound</div>
      </div>

      {isLive ? (
        /* Chat: alternating left (agent) / right (candidate) bubbles */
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
          {showActive ? (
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
          ) : null}
        </div>
      ) : (
        /* Dialing / connecting / ended stage */
        <div className="lp-hero-card__stage">
          <div className={`lp-hero-card__dialer lp-hero-card__dialer--${callState}`}>
            {callState === "dialing" ? (
              <>
                <span className="lp-hero-card__ring" />
                <span className="lp-hero-card__ring" />
                <span className="lp-hero-card__ring" />
              </>
            ) : null}
            <span className="lp-hero-card__dialer-core">
              {callState === "connecting" ? (
                <Check size={28} strokeWidth={3} />
              ) : callState === "ended" ? (
                <PhoneOff size={22} strokeWidth={2} />
              ) : (
                <Phone size={24} strokeWidth={2} />
              )}
            </span>
          </div>

          <div className="lp-hero-card__stage-text">
            {callState === "dialing" ? (
              <>
                Calling Priya
                <span className="lp-hero-card__dots" aria-hidden="true">
                  <span /><span /><span />
                </span>
              </>
            ) : callState === "connecting" ? (
              "Priya answered the call"
            ) : (
              `Call ended · ${formatClock(elapsed)}`
            )}
          </div>

          <div className="lp-hero-card__stage-sub">
            {callState === "dialing"
              ? "Outbound voice agent · Maya"
              : callState === "connecting"
                ? "Starting the screening conversation"
                : "Transcript, summary & rating ready"}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Pricing calculator ───────────────────────────────────────────────────

function PricingCalculator() {
  const [callsPerMonth, setCallsPerMonth] = useState(1000);
  const [minutesPerCall, setMinutesPerCall] = useState(7);

  const { perMinTotal, totalMinutes, monthly, perCall } = useMemo(() => {
    const perMinTotal = DEFAULT_STACK.reduce((s, r) => s + r.perMin, 0);
    const totalMinutes = callsPerMonth * minutesPerCall;
    const monthly = perMinTotal * totalMinutes;
    const perCall = monthly / Math.max(1, callsPerMonth);
    return { perMinTotal, totalMinutes, monthly, perCall };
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
                </div>
              </div>
              <div className="lp-calc__row-num">{inr(row.perMin)}<small>/min</small></div>
              <div className="lp-calc__row-num">{inr(u)}<small>/mo</small></div>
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
          <div className="lp-calc__total-label">Per minute</div>
          <div className="lp-calc__total-value">{inr(perMinTotal)}</div>
          <div className="lp-calc__total-sub">flat, all-inclusive rate</div>
        </div>
        <div className="lp-calc__total lp-calc__total--primary">
          <div className="lp-calc__total-label">Monthly</div>
          <div className="lp-calc__total-value">{inr(monthly)}</div>
          <div className="lp-calc__total-sub">{usd(monthly)} · {callsPerMonth.toLocaleString("en-IN")} calls</div>
        </div>
      </div>

      <div className="lp-calc__footnote">
        <strong>{inr(monthly)}</strong> / month at ₹4 per call-minute, all services included.
        Estimates only — actual spend depends on answer rate, handle time, and concurrency.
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
    desc: "Telephony works out of the box. Add a number, attach an agent, and outbound dialing works end-to-end."
  },
  {
    icon: Mic,
    title: "Swap STT, TTS, and LLM",
    desc: "Speech-to-text, text-to-speech and the language model are configurable per agent — swap your STT, TTS and LLM whenever you need."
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
  },
  {
    icon: Calendar,
    title: "Auto-schedule interviews",
    desc: "When a candidate confirms a time, the agent creates a Google Calendar event with a Meet link on your recruiter's calendar and invites the candidate — no manual booking."
  },
  {
    icon: CalendarClock,
    title: "Automatic call-backs",
    desc: "If a candidate says “call me tomorrow at 12” or “after 20 minutes”, the agent understands it and dials them back automatically at that exact time."
  },
  {
    icon: Languages,
    title: "Multilingual, Indian-first",
    desc: "Natural conversations in English, Hindi, Telugu, Tamil and more — powered by Sarvam STT and Cartesia TTS tuned for Indian accents."
  },
  {
    icon: BookOpen,
    title: "Knowledge-base answers",
    desc: "Attach your docs and the agent answers candidate questions accurately from them — about the role, the company, fees, or next steps — instead of guessing."
  },
  {
    icon: MessageCircle,
    title: "WhatsApp follow-ups",
    desc: "Send approved WhatsApp template messages for reminders and confirmations from the same CSV — reach candidates beyond the voice call."
  },
  {
    icon: Code2,
    title: "Developer API & webhooks",
    desc: "Trigger calls and pull results from your ATS or CRM with a Bearer API key, and receive signed webhooks the moment a call ends or a rating is ready."
  }
];

const steps = [
  { icon: Settings2,   t: "Configure an agent",   d: "Write the system prompt, pick the language and voice, set interruption and endpointing behaviour." },
  { icon: Upload,      t: "Upload candidates",    d: "A CSV of phone numbers and names, or a single number for a quick test. Define retry windows." },
  { icon: PlayCircle,  t: "Launch the campaign",  d: "Calls run in parallel through the worker queue. Pause, resume, or rerun individual numbers any time." },
  { icon: CheckCircle2, t: "Review and export",   d: "Transcripts, summaries, and ratings appear automatically. Export filtered CSVs for downstream teams." }
];

const roles = [
  { role: "Admin", desc: "Workspace settings, credentials, user management, and every destructive action." },
  { role: "Manager", desc: "Configure agents, run campaigns and batches, manage numbers, review calls." },
  { role: "Recruiter", desc: "Launch campaigns and batches, review transcripts, export results. No infrastructure access." },
  { role: "Viewer", desc: "Read-only access to dashboards, call history, ratings, and documentation." }
];

// ─── Use cases — the product now reaches far beyond hiring ─────────────────
const useCases = [
  {
    icon: Briefcase,
    title: "Candidate screening",
    desc: "Run structured voice interviews at volume, score every candidate on the skills you define, and hand your team a ranked shortlist."
  },
  {
    icon: Headphones,
    title: "Customer support & CX",
    desc: "Answer questions from your knowledge base, resolve routine queries, and route or call back when a human is needed."
  },
  {
    icon: ClipboardList,
    title: "Surveys & feedback",
    desc: "Collect NPS, CSAT, and open feedback over a natural phone conversation — transcribed, summarized, and scored automatically."
  },
  {
    icon: Bell,
    title: "Reminders & confirmations",
    desc: "Confirm appointments, interviews, and deliveries with a friendly call — plus WhatsApp follow-ups from the same list."
  },
  {
    icon: Zap,
    title: "Real-time alerts",
    desc: "Fire an instant multi-number call the moment an event happens — a security trigger, an outage, an SLA breach — via one API request."
  },
  {
    icon: MessageCircle,
    title: "Lead qualification",
    desc: "Call inbound leads in seconds, qualify interest and budget, book the meeting, and sync the outcome to your CRM."
  }
];

// ─── Two agent modes ───────────────────────────────────────────────────────
const agentTypes = [
  {
    icon: MessagesSquare,
    tag: "Two-way",
    title: "Real conversation agent",
    desc: "A full duplex voice agent — it listens, thinks, and speaks in real time. Handles interruptions, answers questions from your knowledge base, and follows your prompt to run a genuine back-and-forth conversation.",
    points: ["Live STT → LLM → TTS pipeline", "Barge-in & natural turn-taking", "Knowledge-base answers", "Transcripts, summaries & ratings"]
  },
  {
    icon: Megaphone,
    tag: "One-way",
    title: "Announcement agent",
    desc: "Plays a single spoken message the instant the call connects, then hangs up. Perfect for alerts, reminders, and broadcasts — no LLM cost, cached audio, and near-zero latency at any scale.",
    points: ["Instant cached playback", "No per-call AI cost", "Dial hundreds in parallel", "Ideal for alerts & reminders"]
  }
];

// ─── Developer & integrations capabilities ────────────────────────────────
const devFeatures = [
  {
    icon: KeyRound,
    title: "REST API & keys",
    desc: "Trigger calls, upload campaigns, and pull transcripts, summaries and ratings with a Bearer API key — scoped, rate-limited, and usage-tracked."
  },
  {
    icon: Webhook,
    title: "Signed webhooks",
    desc: "Receive HMAC-SHA256 signed events the moment a call ends or a rating is ready, so outcomes flow straight into your ATS or CRM."
  },
  {
    icon: Calendar,
    title: "Google Calendar",
    desc: "When a candidate confirms a time, the agent books a Calendar event with a Google Meet link on your recruiter's calendar and invites them."
  },
  {
    icon: Zap,
    title: "Instant-alert endpoint",
    desc: "One POST to /api/alert dials every number in your list at once — built for real-time, event-driven calling with sub-second dispatch."
  }
];

// ─── Additional platform capabilities ─────────────────────────────────────
const moreCapabilities = [
  {
    icon: PhoneIncoming,
    title: "Inbound calls",
    desc: "Assign a number to an agent and it answers incoming calls too — not just outbound. Same voice, same knowledge base, same ratings."
  },
  {
    icon: BarChart3,
    title: "Analytics & dashboards",
    desc: "Per-agent stats, screening funnel, cost tracking, engagement buckets, and rating distribution — live in the dashboard."
  },
  {
    icon: Mic2,
    title: "Call recordings",
    desc: "Capture full call audio to your own S3 bucket, then play, download, or share it from the Recordings page."
  },
  {
    icon: Database,
    title: "Structured extraction",
    desc: "Pull custom fields — notice period, budget, city, interest level — straight out of every transcript, ready to filter and export."
  },
  {
    icon: Layers,
    title: "Multi-org console",
    desc: "A super-admin platform view across every organization: usage, agents, calls, and revenue — with per-org limits and plans."
  },
  {
    icon: ShieldCheck,
    title: "RBAC & audit log",
    desc: "Four enforced roles and a full audit trail of every action — access changes take effect in seconds, no re-login required."
  }
];

// ─── Price comparison ─────────────────────────────────────────────────────
// Competitor rates are INDICATIVE only — rough ₹ conversions of publicly
// listed pricing. Verify and edit before relying on them publicly.
const PRICE_COMPARISON = [
  { name: "Veytrix AI", rate: 6, model: "Flat, all-inclusive", fees: "None", us: true },
  { name: "Bland AI", rate: 7.5, model: "All-inclusive per-minute", fees: "Minimal" },
  { name: "Retell AI", rate: 10, model: "Platform fee + provider costs", fees: "Yes" },
  { name: "Vapi", rate: 14, model: "Platform fee + passthrough", fees: "Yes" }
];

const COMPARE_MAX = Math.max(...PRICE_COMPARISON.map((row) => row.rate));
const COMPARE_SAVINGS = Math.round((1 - 6 / COMPARE_MAX) * 100);

// ─── FAQ ──────────────────────────────────────────────────────────────────

const FAQS = [
  {
    q: "What is Veytrix AI?",
    a: "Veytrix AI places real phone calls to your candidates, runs a voice interview with an AI agent, and returns transcripts, summaries and skill ratings — so your team reviews results instead of dialing."
  },
  {
    q: "How does pricing work?",
    a: "Every plan is priced per call-minute at ₹4, with a bundled monthly minute allowance. Pick a fixed tier, or set your own spend with the Custom plan."
  },
  {
    q: "Do I need any technical setup?",
    a: "No. Telephony works out of the box — add a number, build an agent in the dashboard, and place a call. No code required."
  },
  {
    q: "Which languages are supported?",
    a: "English and major Indian languages. Each agent's language, voice and prompt are configured independently."
  },
  {
    q: "Are calls transcribed and scored automatically?",
    a: "Yes. Every call is transcribed turn by turn, summarized, and scored on self-introduction, communication and the skills you define — usually within a few minutes of the call ending."
  },
  {
    q: "Can I run many calls at once?",
    a: "Yes. Upload a CSV and launch a campaign or batch — calls run in parallel through a worker queue, and concurrency scales with your plan."
  },
  {
    q: "Can I integrate Veytrix with my ATS or CRM?",
    a: "Yes. Use an API key to trigger calls and pull transcripts, summaries and ratings from your own systems, and register webhooks to be notified the instant a call ends or a rating is ready — so candidate outcomes flow straight into your ATS or CRM."
  },
  {
    q: "Can it book interviews automatically?",
    a: "Yes. When a candidate confirms a date and time during the call, the agent creates a Google Calendar event with a Google Meet link on your recruiter's calendar and invites the candidate — no manual scheduling."
  },
  {
    q: "What if a candidate asks to be called back later?",
    a: "The agent understands natural requests like “call me tomorrow at 12” or “after 20 minutes,” schedules it automatically, and dials the candidate back at that exact time."
  }
];

function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  // NOTE: FAQPage structured data lives ONLY in index.html (one static block).
  // It used to ALSO be injected here, so the rendered page ended up with TWO
  // FAQPage blocks → Google Search Console flagged "Duplicate field FAQPage"
  // and marked both invalid. The visible accordion below is unchanged; only the
  // duplicate JSON-LD injection was removed so there is exactly one FAQPage.

  return (
    <section id="faq" className="lp-section">
      <div className="lp-section__head">
        <span className="lp-section__label">FAQ</span>
        <h2>Frequently asked questions</h2>
        <p>Everything you need to know before you start calling.</p>
      </div>
      <div className="lp-faq">
        {FAQS.map((item, i) => {
          const isOpen = openIndex === i;
          return (
            <div key={item.q} className={`lp-faq__item ${isOpen ? "lp-faq__item--open" : ""}`}>
              <button
                type="button"
                className="lp-faq__q"
                aria-expanded={isOpen}
                onClick={() => setOpenIndex(isOpen ? null : i)}
              >
                <span>{item.q}</span>
                <ChevronDown size={18} className="lp-faq__chev" aria-hidden="true" />
              </button>
              {isOpen ? <p className="lp-faq__a">{item.a}</p> : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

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

// Pricing model: ₹4 per call-minute. Each plan bundles a monthly minute
// allowance — the monthly price is (minutes included × ₹4).
const plans: Plan[] = [
  {
    name: "Starter",
    tagline: "For small teams running their first screening campaigns.",
    price: "₹2,000",
    priceSuffix: "/ month",
    rateNote: "₹4 / min · 500 minutes included",
    featured: false,
    features: [
      "500 screening minutes every month",
      "Extra minutes billed at ₹4 / min",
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
    price: "₹20,000",
    priceSuffix: "/ month",
    rateNote: "₹4 / min · 5,000 minutes included",
    featured: true,
    features: [
      "5,000 screening minutes every month",
      "Extra minutes billed at ₹4 / min",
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
    price: "₹80,000",
    priceSuffix: "/ month",
    rateNote: "₹4 / min · 20,000 minutes included",
    featured: false,
    features: [
      "20,000+ screening minutes every month",
      "Volume rates below ₹4 / min available",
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
    price: "Flexible",
    priceSuffix: "your budget",
    rateNote: "₹4 / min · minutes scale to your spend",
    featured: false,
    features: [
      "Set any monthly budget you want",
      "Minutes auto-calculated at ₹4 / min",
      "Agents, seats & concurrency scale automatically",
      "Includes everything in Growth",
      "Adjust your budget any time",
      "Great for seasonal or unpredictable volume",
      "Dedicated onboarding & support"
    ]
  }
];

// ─── Lead capture modal (opened by the landing-page CTAs) ─────────────────

const LEAD_TITLES: Record<string, string> = {
  get_started: "Get started with Veytrix AI",
  start_campaign: "Start your first campaign",
  create_workspace: "Create your workspace",
  talk_to_sales: "Talk to our team"
};

const PLAN_OPTIONS = ["Starter", "Growth", "Enterprise", "Custom"] as const;

function LeadModal({
  source,
  initialPlan,
  onClose
}: {
  source: string;
  initialPlan?: string;
  onClose: () => void;
}) {
  const submitLead = useSubmitLead();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [message, setMessage] = useState("");
  const [plan, setPlan] = useState(initialPlan ?? "");
  const [budget, setBudget] = useState(50000);
  const [mobile, setMobile] = useState("");

  const derived = deriveLeadQuota(budget);

  useEffect(() => {
    // Note: we intentionally do NOT lock body scroll here — locking removes the
    // scrollbar and makes the landing page shift/jump. The modal is fixed-
    // positioned over a dimmed backdrop, so the page stays exactly as usual.
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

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
          onClose();
          toast.success("Submitted! We'll reply or call you back within one day.");
        },
        onError: () => toast.error("Couldn't submit right now. Please try again.")
      }
    );
  }

  return createPortal(
    <div className="lp-modal__backdrop" onClick={onClose}>
      <div className="lp-modal lp-modal--lead" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="lp-modal__close" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </button>

        <div className="lp-modal__header">
          <div className="lp-modal__heading">
            <h3 className="lp-modal__title">{LEAD_TITLES[source] ?? "Get in touch"}</h3>
            <p className="lp-modal__sub">
              Share a few details and our team will reach out within one business day.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="lp-modal__form">
          <div className="lp-modal__row">
            <label className="lp-modal__field">
              <span>Full name <em>*</em></span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Cooper" />
            </label>
            <label className="lp-modal__field">
              <span>Work email <em>*</em></span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
              />
            </label>
          </div>

          <div className="lp-modal__row">
            <label className="lp-modal__field">
              <span>Company</span>
              <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Acme Inc." />
            </label>
            <label className="lp-modal__field">
              <span>Plan of interest</span>
              <select value={plan} onChange={(e) => setPlan(e.target.value)}>
                <option value="">I'm not sure yet</option>
                {PLAN_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Third row — Mobile number. On the Custom plan it shares the row
              with Monthly budget (₹); on any other plan it spans the full
              width as a single column. */}
          {plan === "Custom" ? (
            <>
              <div className="lp-modal__row">
                <label className="lp-modal__field">
                  <span>Mobile number</span>
                  <input
                    type="tel"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="+91 98765 43210"
                  />
                </label>
                <label className="lp-modal__field">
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
              <div className="lp-lead-derived">
                <div className="lp-lead-derived__head">
                  Auto-sized at ₹{PLAN_RATE} / call-minute
                </div>
                <div className="lp-lead-derived__grid">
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
            <label className="lp-modal__field">
              <span>Mobile number</span>
              <input
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="+91 98765 43210"
              />
            </label>
          )}

          <label className="lp-modal__field">
            <span>How can we help?</span>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tell us about your use case…"
            />
          </label>

          <button
            type="submit"
            className="lp-btn lp-btn--primary lp-modal__submit"
            disabled={submitLead.isPending}
          >
            {submitLead.isPending ? "Submitting…" : "Submit request"}
            <ArrowRight size={14} />
          </button>
          <p className="lp-modal__note">
            <Check size={12} /> No credit card required · We reply within one business day
          </p>
        </form>
      </div>
    </div>,
    document.body
  );
}

// ─── Main landing page ────────────────────────────────────────────────────

export default function LandingPage() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [leadSource, setLeadSource] = useState<string | null>(null);
  const [leadPlan, setLeadPlan] = useState<string | undefined>(undefined);
  const [scrollPct, setScrollPct] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);

  // Tracks whether Calendly's widget script has finished loading. The
  // preload hint in index.html starts fetching it during HTML parse, so
  // by the time React mounts it's typically already in cache — but we
  // wait for the script to actually execute before the click can fire.
  const [calendlyReady, setCalendlyReady] = useState(false);
  const [calendlyOpening, setCalendlyOpening] = useState(false);

  // Eager-load Calendly assets on mount. The CSS is appended as a real
  // stylesheet (the preload tag alone doesn't apply styles), and the JS
  // is appended with a load listener so we know exactly when it's safe
  // to call initPopupWidget. Both are idempotent — guarded by element ID.
  useEffect(() => {
    const w = window as unknown as {
      Calendly?: { initPopupWidget: (opts: { url: string }) => void };
    };
    if (w.Calendly) {
      setCalendlyReady(true);
      return;
    }

    const cssId = "calendly-popup-css";
    if (!document.getElementById(cssId)) {
      const link = document.createElement("link");
      link.id = cssId;
      link.rel = "stylesheet";
      link.href = "https://assets.calendly.com/assets/external/widget.css";
      document.head.appendChild(link);
    }

    const scriptId = "calendly-popup-js";
    const existing = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener("load", () => setCalendlyReady(true), { once: true });
      // Already loaded but no listener fired (e.g., cached) — re-check.
      if (w.Calendly) setCalendlyReady(true);
      return;
    }

    const script = document.createElement("script");
    script.id = scriptId;
    script.src = "https://assets.calendly.com/assets/external/widget.js";
    script.async = true;
    script.addEventListener("load", () => setCalendlyReady(true), { once: true });
    document.body.appendChild(script);
  }, []);

  // Warm the Calendly iframe by preloading the booking URL when the user
  // hovers / focuses the CTA. This kicks off DNS + TLS + HTML fetch for
  // the actual calendar page, so when they then click, the iframe loads
  // from cache instead of fresh. Idempotent — only attaches once.
  function warmCalendly() {
    const id = "calendly-prefetch";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "prefetch";
    link.href = CALENDLY_URL;
    document.head.appendChild(link);
  }

  // Open Calendly inside an in-page modal. If the widget script hasn't
  // executed yet, fall back to opening the booking URL directly in a new
  // tab so the click is never wasted — the visitor still books.
  function openCalendlyPopup(e: React.MouseEvent) {
    e.preventDefault();
    const cal = (window as unknown as {
      Calendly?: { initPopupWidget: (opts: { url: string }) => void };
    }).Calendly;
    if (cal && typeof cal.initPopupWidget === "function") {
      setCalendlyOpening(true);
      cal.initPopupWidget({ url: CALENDLY_URL });
      // The modal mounts synchronously; reset the loading flag after the
      // browser has had a frame to paint the overlay.
      setTimeout(() => setCalendlyOpening(false), 300);
    } else {
      window.open(CALENDLY_URL, "_blank", "noopener,noreferrer");
    }
  }

  // Scroll-reveal: sections fade/rise into view as they enter the viewport.
  // The `.lp--reveal-ready` class is what arms the hidden initial state — if
  // this effect never runs (no JS) the page renders fully visible.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const targets = Array.from(
      root.querySelectorAll<HTMLElement>(
        ".lp-section__head, .lp-feature, .lp-step, .lp-plan, .lp-role, " +
          ".lp-usecase, .lp-agenttype, .lp-dev__feature, .lp-dev__code, " +
          ".lp-support__channel, .lp-calc, .lp-cta-band__inner, " +
          ".lp-hero h1, .lp-hero__copy > p, .lp-hero__ctas, .lp-hero__meta, .lp-hero-card"
      )
    );
    root.classList.add("lp--reveal-ready");

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || !("IntersectionObserver" in window)) {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.15 }
    );
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  // Sticky-nav shadow + top scroll-progress indicator.
  useEffect(() => {
    function onScroll() {
      const doc = document.documentElement;
      const max = doc.scrollHeight - doc.clientHeight;
      const y = window.scrollY;
      rootRef.current?.classList.toggle("lp--scrolled", y > 6);
      setScrollPct(max > 0 ? Math.min(100, (y / max) * 100) : 0);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="lp" ref={rootRef}>
      <div
        className="lp-progress"
        style={{ transform: `scaleX(${scrollPct / 100})` }}
        aria-hidden="true"
      />
      {/* Top navigation */}
      <header className="lp-nav">
        <BrandMark />
        <nav className="lp-nav__links">
          <a href="#features">Features</a>
          <a href="#use-cases">Use cases</a>
          <a href="#how-it-works">How it works</a>
          <a href="#developers">Developers</a>
          {/* Hidden per request (kept for re-enable): */}
          {/* <a href="#pricing">Pricing</a> */}
          {/* <a href="#book-demo-inline">Book demo</a> */}
          {/* <a href="#support">Support</a> */}
          <Link to="/documentation">Docs</Link>
        </nav>
        <div className="lp-nav__actions">
          <Link to="/login" className="lp-nav__signin">Sign in</Link>
          <button
            type="button"
            className="lp-nav__cta"
            onClick={() => {
              setLeadPlan(undefined);
              setLeadSource("get_started");
            }}
          >
            Get started
            <ArrowRight size={14} />
          </button>
        </div>
      </header>

      {/* Hero */}
      <section className="lp-hero">
        <div className="lp-hero__aurora" aria-hidden="true">
          <span /><span /><span />
        </div>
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
            <li><Check size={13} /> Calls placed from Indian +91 numbers</li>
            <li><Check size={13} /> Bring your own provider keys</li>
            <li><Check size={13} /> Self-hostable</li>
            <li><Check size={13} /> Per-call transcripts and ratings</li>
          </ul>
        </div>
        {/* Looping product video — muted, autoplay, loops continuously. */}
        <div className="lp-hero-video">
          <video
            className="lp-hero-video__el"
            src="https://res.cloudinary.com/dja7l3iq8/video/upload/v1779220453/mp__lsi8ix.mp4"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            aria-hidden="true"
          />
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

      {/* Use cases — product breadth beyond hiring */}
      <section id="use-cases" className="lp-section lp-section--alt">
        <div className="lp-section__head">
          <span className="lp-section__label">Use cases</span>
          <h2>One platform, every phone conversation you run.</h2>
          <p>The same voice engine powers hiring, support, surveys, reminders, alerts, and sales — outbound and inbound.</p>
        </div>
        <div className="lp-usecases">
          {useCases.map((u) => {
            const Icon = u.icon;
            return (
              <article key={u.title} className="lp-usecase">
                <span className="lp-usecase__icon"><Icon size={18} strokeWidth={1.75} /></span>
                <h3>{u.title}</h3>
                <p>{u.desc}</p>
              </article>
            );
          })}
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="lp-section">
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
          <button
            type="button"
            className="lp-btn lp-btn--primary"
            onClick={() => {
              setLeadPlan(undefined);
              setLeadSource("start_campaign");
            }}
          >
            Start your first campaign
            <ArrowRight size={14} />
          </button>
        </div>
      </section>

      {/* Agent types — two-way vs announcement */}
      <section id="agent-types" className="lp-section lp-section--alt">
        <div className="lp-section__head">
          <span className="lp-section__label">Agent types</span>
          <h2>Two ways to talk to your list.</h2>
          <p>Pick a full two-way conversation, or a one-way announcement that plays and hangs up — per agent, no code.</p>
        </div>
        <div className="lp-agenttypes">
          {agentTypes.map((t) => {
            const Icon = t.icon;
            return (
              <article key={t.title} className="lp-agenttype">
                <div className="lp-agenttype__head">
                  <span className="lp-agenttype__icon"><Icon size={20} strokeWidth={1.75} /></span>
                  <span className="lp-agenttype__tag">{t.tag}</span>
                </div>
                <h3>{t.title}</h3>
                <p>{t.desc}</p>
                <ul className="lp-agenttype__points">
                  {t.points.map((p) => (
                    <li key={p}><Check size={14} /><span>{p}</span></li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
      </section>

      {/* Developer & integrations */}
      <section id="developers" className="lp-section">
        <div className="lp-section__head">
          <span className="lp-section__label">Developers & integrations</span>
          <h2>Wire Veytrix into the tools you already run.</h2>
          <p>A clean REST API, signed webhooks, calendar booking, and an instant-alert endpoint — so calls and outcomes flow straight through your stack.</p>
        </div>
        <div className="lp-dev">
          <div className="lp-dev__features">
            {devFeatures.map((d) => {
              const Icon = d.icon;
              return (
                <article key={d.title} className="lp-dev__feature">
                  <span className="lp-dev__icon"><Icon size={18} strokeWidth={1.75} /></span>
                  <div>
                    <h3>{d.title}</h3>
                    <p>{d.desc}</p>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Code sample — a single API call that dials a whole list */}
          <div className="lp-dev__code" aria-hidden="true">
            <div className="lp-dev__code-head">
              <span className="lp-dev__code-dots"><span /><span /><span /></span>
              <span className="lp-dev__code-title"><Server size={12} /> POST /api/alert</span>
            </div>
            <pre className="lp-dev__code-body"><code>{`curl https://api.veytrix.ai/api/alert \\
  -H "Authorization: Bearer acai_••••" \\
  -H "Content-Type: application/json" \\
  -d '{
    "agentId": "ag_9f2c…",
    "phones": [
      "+9198XXXXXX01",
      "+9198XXXXXX02",
      "+9198XXXXXX03"
    ]
  }'

# → all numbers ring in parallel, in one request`}</code></pre>
          </div>
        </div>
        <div className="lp-section__cta">
          <Link to="/documentation/api-keys" className="lp-btn lp-btn--ghost">
            Read the API docs
            <ArrowRight size={14} />
          </Link>
        </div>
      </section>

      {/* More capabilities band */}
      <section id="capabilities" className="lp-section lp-section--alt">
        <div className="lp-section__head">
          <span className="lp-section__label">More capabilities</span>
          <h2>Everything else the platform does.</h2>
          <p>Inbound calls, analytics, recordings, data extraction, a multi-org console, and enforced access control — all included.</p>
        </div>
        <div className="lp-features">
          {moreCapabilities.map((f, i) => {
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

      {/* ─── Book a Demo ────────────────────────────────────────────────
          Two-column conversion section between How-It-Works and Pricing.
          Mirrors the hero's structure (copy left, visual right) so the
          page rhythm is consistent. The visual is a stylized booking-card
          preview that hints at what the user is about to schedule. */}
      {/* HIDDEN per request (kept for re-enable — flip false→true): Live Demo */}
      {false && (
      <section id="book-demo" className="lp-section lp-demo">
        <div className="lp-demo__grid">
          {/* Left: copy + bullets + CTA */}
          <div className="lp-demo__copy">
            <span className="lp-section__label lp-demo__label">Live Demo</span>
            <h2 className="lp-demo__h2">
              See Veytrix AI on a real call —{" "}
              <span className="lp-demo__accent">in 30 minutes.</span>
            </h2>
            <p className="lp-demo__lead">
              Pick a slot that works for you. We'll spin up a live agent, dial a number
              of your choice, and walk through the full pipeline — CSV upload to ratings
              to webhooks. Bring your hardest screening question; we'll answer it on the
              call.
            </p>

            <ul className="lp-demo__bullets">
              <li>
                <span className="lp-demo__bullet-icon">
                  <Phone size={15} strokeWidth={2} />
                </span>
                <div>
                  <strong>Live bot call demo</strong>
                  <span>Watch the agent handle objections, answers, and edge cases in real time.</span>
                </div>
              </li>
              <li>
                <span className="lp-demo__bullet-icon">
                  <Upload size={15} strokeWidth={2} />
                </span>
                <div>
                  <strong>CSV → calls → ratings</strong>
                  <span>End-to-end walkthrough with your actual candidate format.</span>
                </div>
              </li>
              <li>
                <span className="lp-demo__bullet-icon">
                  <Star size={15} strokeWidth={2} />
                </span>
                <div>
                  <strong>Custom Q&amp;A</strong>
                  <span>Pricing, integrations, compliance — anything specific to your team.</span>
                </div>
              </li>
              <li>
                <span className="lp-demo__bullet-icon">
                  <Building2 size={15} strokeWidth={2} />
                </span>
                <div>
                  <strong>Tailored to your hiring flow</strong>
                  <span>We'll suggest the right plan based on your monthly call volume.</span>
                </div>
              </li>
            </ul>

            <div className="lp-demo__ctas">
              <a
                href={CALENDLY_URL}
                onClick={openCalendlyPopup}
                onMouseEnter={warmCalendly}
                onFocus={warmCalendly}
                target="_blank"
                rel="noreferrer"
                className="lp-btn lp-btn--primary lp-demo__cta-primary"
                aria-busy={calendlyOpening}
              >
                <Calendar size={15} />
                <span>
                  {calendlyOpening
                    ? "Opening…"
                    : calendlyReady
                      ? "Book a 30-min Demo"
                      : "Book a 30-min Demo"}
                </span>
                <ArrowRight size={14} />
              </a>
              <button
                type="button"
                className="lp-btn lp-btn--ghost"
                onClick={() => {
                  setLeadPlan(undefined);
                  setLeadSource("get_started");
                }}
              >
                Or send us a message
              </button>
            </div>

            <ul className="lp-demo__trust">
              <li><Clock size={12} /> 30 minutes</li>
              <li><Users size={12} /> Live, not a recording</li>
              <li><ShieldCheck size={12} /> No commitment</li>
              <li><CheckCircle2 size={12} /> Instant invite</li>
            </ul>
          </div>

          {/* Right: stylized booking-preview visual.
              Decorative only — purely visual hint of what they're about to
              schedule. Hidden from screen readers via aria-hidden. */}
          <div className="lp-demo__visual" aria-hidden="true">
            <div className="lp-demo__visual-glow" />
            <div className="lp-demo__visual-card">
              {/* Card header */}
              <div className="lp-demo__visual-head">
                <div className="lp-demo__visual-brand">
                  <span className="lp-demo__visual-brand-mark">
                    <Calendar size={14} />
                  </span>
                  <span>Schedule a demo</span>
                </div>
                <span className="lp-demo__visual-status">
                  <span className="lp-demo__visual-status-dot" /> Available
                </span>
              </div>

              {/* Date + time block */}
              <div className="lp-demo__visual-when">
                <div className="lp-demo__visual-when-day">
                  <span className="lp-demo__visual-when-dow">Tuesday</span>
                  <span className="lp-demo__visual-when-date">27</span>
                  <span className="lp-demo__visual-when-month">May 2026</span>
                </div>
                <div className="lp-demo__visual-when-meta">
                  <span><Clock size={11} /> 10:00 AM IST</span>
                  <span><Users size={11} /> 30 min · Google Meet</span>
                </div>
              </div>

              {/* Time-slot chips — visual only */}
              <div className="lp-demo__visual-slots">
                <span className="lp-demo__visual-slot">9:00 AM</span>
                <span className="lp-demo__visual-slot lp-demo__visual-slot--selected">
                  10:00 AM
                </span>
                <span className="lp-demo__visual-slot">11:30 AM</span>
                <span className="lp-demo__visual-slot">2:00 PM</span>
                <span className="lp-demo__visual-slot">3:30 PM</span>
                <span className="lp-demo__visual-slot">5:00 PM</span>
              </div>

              {/* Agenda preview */}
              <div className="lp-demo__visual-agenda">
                <div className="lp-demo__visual-agenda-title">What we'll cover</div>
                <ul>
                  <li><CheckCircle2 size={12} /> Live call from your agent</li>
                  <li><CheckCircle2 size={12} /> Ratings + transcripts walkthrough</li>
                  <li><CheckCircle2 size={12} /> Plan tailored to your volume</li>
                </ul>
              </div>

              {/* Footer chip */}
              <div className="lp-demo__visual-foot">
                <span className="lp-demo__visual-foot-host">
                  <span className="lp-demo__visual-foot-avatar">T</span>
                  Hosted by Tirupathi Rao
                </span>
                <span className="lp-demo__visual-foot-tz">Asia/Kolkata</span>
              </div>
            </div>

            {/* Floating accent chip — adds depth */}
            <div className="lp-demo__visual-chip">
              <Phone size={12} /> Live call demo included
            </div>
          </div>
        </div>
      </section>
      )}

      {/* ─── Inline Calendly widget ──────────────────────────────────────
          Second touchpoint right below the Live Demo section. The button
          above opens a popup; visitors who scroll past it see the live
          calendar embedded inline — no extra click. Two paths to book,
          ~20-35% more total conversions than either alone. */}
      {/* HIDDEN per request (kept for re-enable — flip false→true): Pick a time */}
      {false && (
      <section id="book-demo-inline" className="lp-section lp-demo-inline lp-section--alt">
        <div className="lp-section__head">
          <span className="lp-section__label">Pick a time</span>
          <h2>
            Available slots —{" "}
            <span className="lp-demo__accent">book in one click.</span>
          </h2>
          <p>
            Pick any open slot below. Calendar invite + Google Meet link arrive in your
            inbox the moment you confirm.
          </p>
        </div>

        <div className="lp-demo-inline__wrap">
          <div
            className="calendly-inline-widget"
            data-url={CALENDLY_URL}
            style={{ minWidth: 320, height: 760 }}
          />
        </div>
      </section>
      )}

      {/* Plans + pricing calculator — hidden (kept in source for easy
          re-enable; the nav "Pricing" link is intentionally left in
          place per request). */}
      <section id="pricing" className="lp-section" style={{ display: "none" }}>
        <div className="lp-section__head">
          <span className="lp-section__label">Plans</span>
          <h2>A plan for every call volume.</h2>
          <p>
            Simple per-minute pricing at <strong>₹4 / call-minute</strong>. Every plan bundles a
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
              <button
                type="button"
                className={`lp-btn ${plan.featured ? "lp-btn--primary" : "lp-btn--ghost"} lp-plan__cta`}
                onClick={() => {
                  setLeadPlan(plan.name);
                  setLeadSource("get_started");
                }}
              >
                {plan.name === "Custom" ? "Build my plan" : `Get the ${plan.name} plan`}
                <ArrowRight size={14} />
              </button>
            </article>
          ))}
        </div>

        <div className="lp-section__head lp-section__head--split">
          <div>
            <span className="lp-section__label">Pricing</span>
            <h2>Simple, usage-based pricing.</h2>
            <p>
              Every call-minute is a flat ₹4 — telephony, speech-to-text, the language model
              and text-to-speech are all included. Estimate your monthly spend below.
            </p>
          </div>
        </div>

        <PricingCalculator />
      </section>

      {/* Price comparison — hidden (kept in source for easy re-enable;
          set display:block to bring it back). */}
      <section id="comparison" className="lp-section" style={{ display: "none" }}>
        <div className="lp-section__head">
          <span className="lp-section__label">Comparison</span>
          <h2>Same calls — up to {COMPARE_SAVINGS}% lower cost.</h2>
          <p>
            A flat <strong>₹4 per call-minute</strong> with telephony, speech-to-text, the
            language model and text-to-speech all included — and calls placed from Indian{" "}
            <strong>+91</strong> numbers. No platform fee, no provider passthrough. Here is how
            that compares to other voice-agent platforms.
          </p>
        </div>

        <div className="lp-cmp">
          <div className="lp-cmp__head">
            <span>Platform</span>
            <span>Price / min</span>
            <span>Pricing model</span>
            <span>Add-on fees</span>
          </div>
          {PRICE_COMPARISON.map((p) => (
            <div key={p.name} className={`lp-cmp__row ${p.us ? "lp-cmp__row--us" : ""}`}>
              <div className="lp-cmp__platform">
                <span className="lp-cmp__name">{p.name}</span>
                {p.us ? <span className="lp-cmp__badge">Best value</span> : null}
              </div>
              <div className="lp-cmp__price">
                ₹{p.rate}
                <small>/min</small>
              </div>
              <div className="lp-cmp__model">
                <span className="lp-cmp__rowlabel">Pricing model</span>
                <span className="lp-cmp__val">{p.model}</span>
              </div>
              <div className="lp-cmp__fees">
                <span className="lp-cmp__rowlabel">Add-on fees</span>
                <span className="lp-cmp__val">
                  {p.fees === "None" ? (
                    <>
                      <Check size={14} className="lp-cmp__yes" /> None
                    </>
                  ) : (
                    p.fees
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>

        <p className="lp-cmp__disclaimer">
          Competitor rates are indicative — converted to ₹ from publicly listed pricing and
          exclude add-on provider or passthrough fees where applicable. Verify current pricing
          with each provider.
        </p>
      </section>

      {/* Roles */}
      <section className="lp-section">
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

      {/* Frequently asked questions */}
      <FaqSection />

      {/* Support — HIDDEN per request (kept for re-enable — flip false→true) */}
      {false && (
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
          <a href="mailto:kellatirupathirao049@gmail.com" className="lp-support__channel">
            <span className="lp-support__icon"><Mail size={18} /></span>
            <div className="lp-support__body">
              <strong>Email support</strong>
              <span>kellatirupathirao049@gmail.com</span>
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
          <a href="mailto:kellatirupathirao049@gmail.com" className="lp-support__channel">
            <span className="lp-support__icon"><Building2 size={18} /></span>
            <div className="lp-support__body">
              <strong>Enterprise &amp; sales</strong>
              <span>kellatirupathirao049@gmail.com</span>
              <p>Multi-team rollouts, custom quotas, and procurement.</p>
            </div>
          </a>
        </div>
      </section>
      )}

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
              <li><a href="#use-cases">Use cases</a></li>
              <li><a href="#agent-types">Agent types</a></li>
              <li><a href="#developers">Developers</a></li>
              <li><a href="#how-it-works">How it works</a></li>
            </ul>
          </div>

          <div className="lp-footer__col">
            <h4>Resources</h4>
            <ul>
              <li><Link to="/documentation">Documentation</Link></li>
              <li><Link to="/documentation/pricing-cost">Pricing breakdown</Link></li>
              <li><a href="#support">Support</a></li>
              <li><a href="mailto:kellatirupathirao049@gmail.com">Contact support</a></li>
            </ul>
          </div>

          <div className="lp-footer__col">
            <h4>Workspace</h4>
            <ul>
              <li><Link to="/login">Sign in</Link></li>
              <li><Link to="/register">Create account</Link></li>
              <li><Link to="/documentation/getting-started">Getting started</Link></li>
            </ul>
          </div>
        </div>

        <div className="lp-footer__bar">
          <div className="lp-footer__bar-left">
            <span>© {new Date().getFullYear()} Veytrix AI</span>
            <span className="lp-footer__bar-sep">·</span>
          </div>
          <div className="lp-footer__bar-right">
            <span>Built for hiring teams.</span>
          </div>
        </div>
      </footer>

      {leadSource ? (
        <LeadModal
          source={leadSource}
          initialPlan={leadPlan}
          onClose={() => {
            setLeadSource(null);
            setLeadPlan(undefined);
          }}
        />
      ) : null}
    </div>
  );
}
