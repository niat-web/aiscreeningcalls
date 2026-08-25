import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Bot, IndianRupee, Rocket, Webhook,
  KeyRound, Server, ShieldCheck, CheckCircle2, Phone, Laptop, ArrowRight
} from "lucide-react";

// ── Small presentational helpers (styled by the docs2 CSS) ──────────────────
function Lead({ children }: { children: ReactNode }) {
  return <p className="docs2__lead">{children}</p>;
}
function Note({ children, type = "info" }: { children: ReactNode; type?: "info" | "warn" | "tip" }) {
  return <div className={`docs2__note docs2__note--${type}`}>{children}</div>;
}
function Code({ children }: { children: string }) {
  return (
    <pre className="docs2__code">
      <code>{children}</code>
    </pre>
  );
}

// Language-tabbed code block: shows the same request in several languages so a
// reader can grab the snippet for their stack (Python, Node, PHP, Go, curl).
// Purely presentational; each tab holds a ready-to-run string.
function CodeTabs({ tabs }: { tabs: Array<{ label: string; code: string }> }) {
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState(false);
  const current = tabs[active] ?? tabs[0];

  async function copy() {
    try {
      await navigator.clipboard.writeText(current.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked — no-op */
    }
  }

  return (
    <div className="docs2__codetabs">
      <div className="docs2__codetabs-bar" role="tablist" aria-label="Code language">
        <div className="docs2__codetabs-tabs">
          {tabs.map((t, i) => (
            <button
              key={t.label}
              type="button"
              role="tab"
              aria-selected={i === active}
              className={`docs2__codetabs-tab${i === active ? " docs2__codetabs-tab--active" : ""}`}
              onClick={() => setActive(i)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" className="docs2__codetabs-copy" onClick={copy}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="docs2__code docs2__codetabs-body"><code>{current.code}</code></pre>
    </div>
  );
}
function Title({ eyebrow, children }: { eyebrow: string; children: ReactNode }) {
  return (
    <header className="docs2__page-head">
      <div className="docs2__eyebrow">{eyebrow}</div>
      <h1>{children}</h1>
    </header>
  );
}
function CardGrid({ children }: { children: ReactNode }) {
  return <div className="docs2__cards">{children}</div>;
}
function DocCard({ to, icon, title, children }: { to: string; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <Link to={to} className="docs2__card">
      <span className="docs2__card-icon">{icon}</span>
      <span className="docs2__card-title">{title}</span>
      <span className="docs2__card-desc">{children}</span>
    </Link>
  );
}

// ── Animated explainer visuals (CSS-driven; respect prefers-reduced-motion) ──

/**
 * API key request/response animation: your app sends a request carrying the key
 * as a Bearer token; NxtDial verifies it and streams data back. The two packets
 * loop continuously so new users can "see" the round trip.
 */
function ApiKeyFlowVisual() {
  return (
    <div className="vfx" role="img" aria-label="Your app sends a request with the API key as a Bearer token; NxtDial verifies it and returns JSON data.">
      <div className="vfx__node vfx__node--app">
        <span className="vfx__node-icon"><Laptop size={20} /></span>
        <span className="vfx__node-label">Your App</span>
        <span className="vfx__node-sub">ATS · CRM · script</span>
      </div>

      <div className="vfx__track">
        <span className="vfx__wire" />
        <span className="vfx__packet vfx__packet--req">
          <KeyRound size={13} /> Bearer key
        </span>
        <span className="vfx__packet vfx__packet--res">
          <CheckCircle2 size={13} /> 200 · JSON
        </span>
      </div>

      <div className="vfx__node vfx__node--api">
        <span className="vfx__node-icon vfx__node-icon--pulse"><Server size={20} /></span>
        <span className="vfx__node-label">NxtDial API</span>
        <span className="vfx__node-sub">verifies key → responds</span>
      </div>
    </div>
  );
}

/**
 * Webhook push animation: the moment a call ends, NxtDial fires a signed event
 * to your endpoint, which verifies the signature and acknowledges with 2xx.
 */
function WebhookFlowVisual() {
  return (
    <div className="vfx" role="img" aria-label="When a call ends, NxtDial sends a signed event to your endpoint, which verifies the signature and replies 200.">
      <div className="vfx__node vfx__node--api">
        <span className="vfx__node-icon vfx__node-icon--pulse"><Phone size={20} /></span>
        <span className="vfx__node-label">NxtDial</span>
        <span className="vfx__node-sub">call ends / rating ready</span>
      </div>

      <div className="vfx__track">
        <span className="vfx__wire" />
        <span className="vfx__packet vfx__packet--req vfx__packet--event">
          <ShieldCheck size={13} /> POST · signed
        </span>
        <span className="vfx__packet vfx__packet--res vfx__packet--ack">
          <CheckCircle2 size={13} /> 200 OK
        </span>
      </div>

      <div className="vfx__node vfx__node--app">
        <span className="vfx__node-icon vfx__node-icon--pulse-soft"><Server size={20} /></span>
        <span className="vfx__node-label">Your endpoint</span>
        <span className="vfx__node-sub">verify → handle → 2xx</span>
      </div>
    </div>
  );
}

/** Small ordered step-strip used under the flow visuals. */
function FlowSteps({ steps }: { steps: string[] }) {
  return (
    <div className="vfx-steps">
      {steps.map((s, i) => (
        <div key={i} className="vfx-step">
          <span className="vfx-step__num">{i + 1}</span>
          <span className="vfx-step__text">{s}</span>
          {i < steps.length - 1 && <ArrowRight size={14} className="vfx-step__arrow" />}
        </div>
      ))}
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Introduction
// ════════════════════════════════════════════════════════════════════════════
export function DocsIntro() {
  return (
    <>
      <Title eyebrow="Get started">Introduction</Title>
      <Lead>
        NxtDial AI places real phone calls to your contacts, runs a natural voice conversation with an
        AI agent, and returns transcripts, summaries, ratings, recordings, and exports so your team
        reviews outcomes instead of manually dialing. It is built for candidate screening, lead
        qualification, reminders, feedback calls, and high-volume outreach.
      </Lead>

      <h2>How it works</h2>
      <ol className="docs2__steps">
        <li><strong>Build an agent</strong> — a persona with a welcome message, screening prompt, voice and language.</li>
        <li><strong>Point it at numbers</strong> — a single test call, or a CSV of hundreds (campaigns / batches).</li>
        <li><strong>NxtDial dials</strong> — over Plivo telephony, streaming the audio through a live STT → LLM → TTS pipeline.</li>
        <li><strong>Review results</strong> — every call is transcribed, summarized and scored against your rubric.</li>
      </ol>

      <h2>Core concepts</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Concept</th><th>What it is</th></tr></thead>
          <tbody>
            <tr><td>Agent</td><td>The AI persona that runs the conversation (prompt, voice, LLM/STT/TTS, behavior knobs).</td></tr>
            <tr><td>Campaign</td><td>A list of contacts dialed sequentially with a calling window and auto-retries.</td></tr>
            <tr><td>Batch</td><td>An ad-hoc group of calls — upload, launch, watch progress.</td></tr>
            <tr><td>Call</td><td>One phone conversation, with its transcript, summary and recording.</td></tr>
            <tr><td>Rating</td><td>The post-call score produced from a rubric (template) you choose per agent.</td></tr>
            <tr><td>Knowledge base</td><td>Reference text injected into an agent's prompt so it answers from your facts.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Dashboard at a glance</h2>
      <p>
        The Dashboard is the operating view for the workspace. Use it to understand volume, spend,
        health, and current activity before opening the deeper pages.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Dashboard section</th><th>What to watch</th></tr></thead>
          <tbody>
            <tr><td>Monthly minutes</td><td>Used minutes, plan limit, and remaining allowance.</td></tr>
            <tr><td>Call activity</td><td>Total calls, completion rate, average duration, and calls in the rolling 7-day window.</td></tr>
            <tr><td>Workspace health</td><td>Minutes used, agents, team seats, and recent issues.</td></tr>
            <tr><td>Weekly call volume</td><td>Daily call throughput and peak day.</td></tr>
            <tr><td>Cost overview</td><td>Total spend, average cost per call, total minutes, and outcome breakdown.</td></tr>
            <tr><td>Screening funnel</td><td>Placed, connected, completed, and rated counts.</td></tr>
            <tr><td>Recent call log</td><td>Latest call outcomes across campaigns and tests.</td></tr>
            <tr><td>Active campaigns</td><td>Campaigns currently running or paused.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Product areas</h2>
      <p>
        The application is organized around the full calling workflow: configure the workspace,
        create an agent, load contacts, launch calls, then review results.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Area</th><th>What you do there</th><th>Who usually uses it</th></tr></thead>
          <tbody>
            <tr><td>Dashboard</td><td>Track monthly minutes, total calls, completion rate, cost, funnel health, active campaigns, and recent calls.</td><td>Admins, managers, recruiters</td></tr>
            <tr><td>Agent Setup</td><td>Create the voice agent, prompt, LLM, speech settings, call behavior, rating template, and inbound number assignment.</td><td>Admins, managers</td></tr>
            <tr><td>My Numbers</td><td>Add Plivo numbers, set a default outbound caller ID, activate/deactivate numbers, and assign inbound numbers to agents.</td><td>Admins, managers</td></tr>
            <tr><td>Campaigns</td><td>Create reusable outreach campaigns, upload students, launch inside calling hours, pause/resume, retry, and monitor results.</td><td>Admins, managers, recruiters</td></tr>
            <tr><td>Batches</td><td>Run one-off CSV-driven calling jobs that can start immediately, then review items and batch ratings.</td><td>Admins, managers, recruiters</td></tr>
            <tr><td>Knowledge Base</td><td>Add reference documents that agents can use while answering caller questions.</td><td>Admins, managers</td></tr>
            <tr><td>Templates</td><td>Create rating rubrics and dynamic columns for the Ratings page.</td><td>Admins, managers</td></tr>
            <tr><td>WhatsApp</td><td>Send approved WhatsApp templates to CSV recipients and map template variables to CSV columns.</td><td>Admins, managers, recruiters</td></tr>
            <tr><td>Call History</td><td>Search calls, inspect transcript and summary, filter by status/provider, and export the current page.</td><td>All workspace roles</td></tr>
            <tr><td>Ratings</td><td>Review AI scoring, regenerate ratings, inspect candidate history, and export to CSV or Google Sheets.</td><td>All workspace roles</td></tr>
            <tr><td>Recordings</td><td>Play, copy, or download S3-backed recordings when platform and agent recording switches are enabled.</td><td>All workspace roles</td></tr>
            <tr><td>Settings</td><td>Configure providers, AI credentials, storage, team members, usage, invoices, API keys, and webhooks.</td><td>Admins</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Explore the docs</h2>
      <CardGrid>
        <DocCard to="/documentation/getting-started" icon={<Rocket size={20} />} title="Getting started">
          Run your first screening call in under 10 minutes.
        </DocCard>
        <DocCard to="/documentation/agents" icon={<Bot size={20} />} title="Agents">
          Build the AI persona — prompt, voice, LLM / STT / TTS, behavior.
        </DocCard>
        <DocCard to="/documentation/campaigns" icon={<Rocket size={20} />} title="Campaigns">
          Build reusable calling workflows with CSV uploads, calling windows, retries, and progress tracking.
        </DocCard>
        <DocCard to="/documentation/batches" icon={<Rocket size={20} />} title="Batches">
          Launch one-off CSV calling jobs, validate rows, watch items, and review batch outcomes.
        </DocCard>
        <DocCard to="/documentation/calls" icon={<Bot size={20} />} title="Call History">
          Review call statuses, transcripts, summaries, recordings, and exports.
        </DocCard>
        <DocCard to="/documentation/api-keys" icon={<Webhook size={20} />} title="API Keys">
          Create workspace keys for secure integrations with your ATS or CRM.
        </DocCard>
        <DocCard to="/documentation/pricing" icon={<IndianRupee size={20} />} title="Pricing">
          Simple ₹4 / minute, all-inclusive — track spend and runway.
        </DocCard>
      </CardGrid>

      <Note type="tip">
        New here? Jump to <Link to="/documentation/getting-started">Getting started</Link> to run your first
        call in under 10 minutes.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Getting started
// ════════════════════════════════════════════════════════════════════════════
export function DocsGettingStarted() {
  return (
    <>
      <Title eyebrow="Get started">Getting started</Title>
      <Lead>From zero to your first screened call, then your first CSV launch.</Lead>

      <h2>1. Create your workspace</h2>
      <p>
        Sign in or register. The first user becomes the workspace admin. Admins can later invite
        teammates from <strong>Settings &gt; Team</strong> and control provider credentials, usage,
        storage, developer access, and billing-related settings.
      </p>
      <p>
        You can sign in with your <strong>email and password</strong>, or use <strong>Sign in with
        Google</strong> on the login page. Google sign-in only works for emails that are already
        registered as a user — if the email isn&rsquo;t in the workspace, you&rsquo;ll see &ldquo;This
        email is not registered&rdquo;. It never creates new accounts.
      </p>

      <h2>2. Configure providers</h2>
      <p>Before calling, make sure these settings are ready:</p>
      <ul>
        <li><strong>Settings &gt; Providers</strong> - add or verify the Plivo account used for dialing.</li>
        <li><strong>Settings &gt; AI Services</strong> - add credentials for the LLM, STT, and TTS providers your agents use.</li>
        <li><strong>Settings &gt; Storage</strong> - configure S3 if you plan to store call recordings.</li>
        <li><strong>Settings &gt; Usage</strong> - check monthly minute allowance and wallet balance before large runs.</li>
        <li><strong>Integrations</strong> - connect Google Calendar account(s) if you want agents to auto-book interview slots (see the Tools tab in <Link to="/documentation/build-agent">Build an Agent</Link>).</li>
      </ul>

      <h2>3. Add a phone number</h2>
      <p>
        Go to <strong>My Numbers</strong>. Add a Plivo number, keep it active, and mark one number
        as the default outbound caller ID. This is the number candidates see when campaigns or
        batches call them. For inbound calling, edit a number and assign it to exactly one agent.
      </p>

      <h2>4. Build an agent</h2>
      <p>Open <strong>Agent Setup &gt; New agent</strong> and configure:</p>
      <ul>
        <li><strong>Welcome message</strong> — the first line the candidate hears (pre-synthesized for instant playback).</li>
        <li><strong>System prompt</strong> — the agent's instructions and the questions it should ask.</li>
        <li><strong>LLM</strong> - model, API credential, tokens, temperature, and linked knowledge bases.</li>
        <li><strong>Audio</strong> - language, STT provider/model, TTS provider/model, voice, speed, and credentials.</li>
        <li><strong>Engine</strong> - Pipeline for modular STT + LLM + TTS, or Gemini Live for speech-to-speech.</li>
        <li><strong>Call</strong> - Plivo account, ambient noise, voicemail detection, recording, silence timeout, and call timeout.</li>
        <li><strong>Analytics</strong> - rating template, webhook URL, summarization, and extraction prompt.</li>
      </ul>

      <h2>5. Test it</h2>
      <p>
        In the agent builder action rail, enter your phone number and request a test call. Your
        phone rings and the agent runs the live conversation. Check whether the greeting, question
        order, language, interruptions, and final message feel correct before scaling.
      </p>

      <h2>6. Prepare contacts</h2>
      <p>
        Use a CSV with at least <code>name</code> and <code>phone</code> (<code>email</code> is optional).
        Phone numbers must be Indian mobiles in the form <code>+91</code> followed by 10 digits, with no
        spaces — for example <code>+916303639014</code>. When you upload, the rows are shown in a preview
        table and validated: any number that isn&apos;t a valid <code>+91</code> 10-digit mobile is flagged,
        and the <strong>Create Draft</strong> / <strong>Launch</strong> buttons stay disabled until every row
        is valid.
      </p>
      <Code>{`name,phone,email
Asha Rao,+919876543210,asha@example.com
Vikram S,+918765432109,`}</Code>

      <h2>7. Choose campaign or batch</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Use this</th><th>When</th><th>Behavior</th></tr></thead>
          <tbody>
            <tr><td>Campaign</td><td>Reusable outreach workflow, hiring drive, lead campaign, or scheduled calling window.</td><td>Create draft first, upload students, launch from overview, calls run during 9 AM - 9 PM IST, retries about 30 minutes apart.</td></tr>
            <tr><td>Batch</td><td>One-off CSV run, quick validation list, urgent calling job, or admin/recruiter ad-hoc task.</td><td>Create draft or launch immediately, rows appear as batch items, retries about 5 minutes apart.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>8. Review results</h2>
      <ul>
        <li><strong>Call History</strong> - search by call ID, phone, candidate, status, or provider; open a call to read transcript and summary.</li>
        <li><strong>Ratings</strong> - review template-based scoring, regenerate a rating, inspect candidate history, and export.</li>
        <li><strong>Recordings</strong> - play or download audio if recordings are enabled at platform and agent level.</li>
        <li><strong>Dashboard</strong> - monitor call volume, cost, completion rate, funnel progress, and active campaigns.</li>
      </ul>

      <Note>
        Each answered call is billed per minute. Watch your allowance under <strong>Settings &gt; Usage</strong>{" "}
        and add funds before a large campaign or batch.
        See <Link to="/documentation/pricing">Pricing</Link>.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Agents
// ════════════════════════════════════════════════════════════════════════════
export function DocsAgents() {
  return (
    <>
      <Title eyebrow="Build">Agents</Title>
      <Lead>
        An agent is the AI persona that runs each conversation. Configure the script, language,
        voice, models, call behavior, analytics, and inbound phone assignment from one builder.
      </Lead>

      <h2>Create an agent</h2>
      <ol className="docs2__steps">
        <li>Open <strong>Agent Setup</strong> from the sidebar.</li>
        <li>Click <strong>New agent</strong>. The app creates a draft agent with safe defaults.</li>
        <li>Rename the agent from the summary header so it is easy to select later in campaigns and batches.</li>
        <li>Fill the Agent, LLM, Audio, Engine, Call, Analytics, Inbound, and Tools tabs.</li>
        <li>Click <strong>Save</strong> from the action rail before using the agent at scale.</li>
      </ol>

      <h2>Build with AI (AI Agent Builder)</h2>
      <p>
        Instead of writing everything by hand, open <strong>AI Agent Builder</strong> and describe the
        screening call in plain English. The system generates a complete agent — welcome message, full
        call prompt, and a matching rating template — that you review, tweak, and save.
      </p>
      <ol className="docs2__steps">
        <li>Give the agent a <strong>title</strong> and pick its <strong>spoken name</strong> (e.g. Isha) — the name the agent says on the call.</li>
        <li>In <strong>Describe the screening call</strong>, type what you need (role, skills, number of questions, what to evaluate). Not sure what to write? Click <strong>Examples</strong> (top-right) to drop in a ready-made description.</li>
        <li>Optionally fill the structured fields: <strong>Calling from</strong> (the company the agent names in the opener — defaults to NxtWave), <strong>Role</strong>, <strong>Client / hiring company</strong>, <strong>Number of questions</strong>, and <strong>Focus areas</strong>. All optional — they sharpen the result.</li>
        <li>Click <strong>Generate</strong>, review the welcome / prompt / rating template, then <strong>Save this agent</strong>.</li>
        <li>Finish by attaching a phone number and a voice.</li>
      </ol>
      <Note type="tip">
        The <strong>Calling from</strong> value is spoken in the opener — e.g. &ldquo;Hi, I&rsquo;m Isha,
        calling from NxtWave&hellip;&rdquo;. Change it to the company the candidate should hear.
      </Note>

      <h2>Agent tab</h2>
      <p>This tab controls the conversation purpose.</p>
      <ul>
        <li><strong>Agent type</strong> - choose Real conversation for two-way AI calls, or Announcement for one-way calls that play the welcome message and hang up.</li>
        <li><strong>Welcome message</strong> - the first line spoken to the caller. Write it as fixed text; voice agents don&apos;t substitute CSV columns, so don&apos;t use <code>{`{name}`}</code>-style placeholders (they are read aloud literally).</li>
        <li><strong>Agent prompt</strong> - the core instruction set: goal, tone, required questions, disqualification rules, and closing behavior.</li>
      </ul>
      <Code>{`You are a screening agent for a Java Full Stack role.
Greet the candidate by name.
Confirm availability for the role and location.
Ask about Java, Spring Boot, React, SQL, and project experience.
Ask one follow-up when an answer is unclear.
Keep each response under two sentences.
If the candidate asks a policy question, answer only from the linked knowledge base.
End politely after all required questions are complete.`}</Code>

      <h2>The conversation pipeline</h2>
      <p>NxtDial streams call audio through three pluggable providers, each chosen per agent:</p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Stage</th><th>Providers</th><th>Role</th></tr></thead>
          <tbody>
            <tr><td>STT (speech-to-text)</td><td>Sarvam, Deepgram, Cartesia</td><td>Transcribes the candidate in real time.</td></tr>
            <tr><td>LLM</td><td>Gemini, Groq, OpenAI, Cerebras</td><td>Decides what the agent says next (sentence-streamed).</td></tr>
            <tr><td>TTS (text-to-speech)</td><td>Cartesia, Sarvam, ElevenLabs</td><td>Speaks the agent's reply.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>LLM tab</h2>
      <ul>
        <li><strong>Provider and model</strong> - choose OpenAI, Groq, Cerebras, or Gemini, then select a supported model.</li>
        <li><strong>API credential</strong> - select the workspace credential from <strong>Settings &gt; AI Services</strong>.</li>
        <li><strong>Tokens</strong> - maximum generated tokens for each response. Higher values allow longer replies but can slow the call.</li>
        <li><strong>Temperature</strong> - lower values are more consistent; higher values are more varied.</li>
        <li><strong>Knowledge bases</strong> - multi-select reference documents that the agent can use during the call.</li>
      </ul>

      <h2>Audio tab</h2>
      <ul>
        <li><strong>Language</strong> - currently configured from the app language list, such as English, Telugu, and Hindi.</li>
        <li><strong>Speech-to-text</strong> - choose Sarvam, Deepgram, or Cartesia and select the transcription model.</li>
        <li><strong>Keywords</strong> - add important names, skills, products, or acronyms to improve recognition.</li>
        <li><strong>Text-to-speech</strong> - choose Cartesia, Sarvam, or ElevenLabs, then select model, voice, speed, and credential.</li>
        <li><strong>Voice quality</strong> - for Sarvam, choose telephony, standard, or high-quality sample rate based on the model.</li>
      </ul>

      <h2>Conversation engines</h2>
      <ul>
        <li><strong>Pipeline</strong> (default) — the modular STT → LLM → TTS chain above. Maximum control; ~0.8–2s response.</li>
        <li><strong>Gemini-Live</strong> — Google's speech-to-speech model; lowest latency, fewer knobs.</li>
      </ul>

      <h2>Engine tab</h2>
      <ul>
        <li><strong>Pipeline</strong> uses separate STT, LLM, and TTS settings. Use it when you need provider control, knowledge bases, and detailed tuning.</li>
        <li><strong>Gemini Live</strong> uses one speech-to-speech model. Use it when low latency is more important than separate provider control.</li>
        <li><strong>Interrupt after words</strong> controls how quickly the agent can interrupt after the caller starts speaking.</li>
        <li><strong>Endpointing</strong> controls how quickly the system treats caller speech as complete.</li>
        <li><strong>Response rate</strong> lets you trade speed against smoother delivery.</li>
      </ul>

      <h2>Call tab</h2>
      <p>Use this tab to control telephony and call safety behavior.</p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Field</th><th>What it does</th></tr></thead>
          <tbody>
            <tr><td>Telephony provider</td><td>Currently Plivo.</td></tr>
            <tr><td>Account / Number</td><td>Uses the default Plivo account or a selected credential/number.</td></tr>
            <tr><td>Ambient noise</td><td>Adds optional office/cafe/street-style background noise.</td></tr>
            <tr><td>Noise cancellation</td><td>Attempts to reduce caller-side background noise.</td></tr>
            <tr><td>Voicemail detection</td><td>Helps identify voicemail instead of a live candidate.</td></tr>
            <tr><td>Record calls</td><td>Records only when the platform recording switch and agent toggle are both enabled.</td></tr>
            <tr><td>Auto Reschedule</td><td>Automatically re-dials no-answer / failed calls one more time.</td></tr>
            <tr><td>Auto Callback</td><td>When a candidate asks to be called back at a specific time (e.g. &ldquo;tomorrow around 12&rdquo; or &ldquo;after 20 minutes&rdquo;), the agent automatically dials them again at that time after the call is rated. Off by default.</td></tr>
            <tr><td>Final call message</td><td>What the agent says before ending the call.</td></tr>
            <tr><td>Hangup on user silence</td><td>Ends the call when the caller stays silent longer than the configured seconds.</td></tr>
            <tr><td>Total call timeout</td><td>Maximum total call length.</td></tr>
          </tbody>
        </table>
      </div>

      <Note type="tip">
        <strong>Auto Callback</strong> needs nothing extra to set up — just turn it on. The agent reads the
        time the candidate said (today, tomorrow, a weekday, &ldquo;after an hour&rdquo;, &ldquo;evening 5 pm&rdquo;,
        etc.) and schedules a fresh call automatically. Vague times like &ldquo;later&rdquo; are skipped (no guessing).
      </Note>

      <h2>Analytics tab</h2>
      <ul>
        <li><strong>Call rating template</strong> decides which rubric and columns are used on the Ratings page.</li>
        <li><strong>Analytics webhook URL</strong> sends execution data to your own endpoint.</li>
        <li><strong>Summarization</strong> creates a post-call summary.</li>
        <li><strong>Extraction</strong> captures custom structured fields from the transcript.</li>
      </ul>

      <h2>Inbound tab</h2>
      <p>
        Assign an inbound-capable number to the agent. One inbound number can ring exactly one
        agent, and numbers already assigned to other agents are hidden. Manage the full number list
        from <strong>My Numbers</strong>.
      </p>

      <h2>Tools tab — Google Calendar</h2>
      <p>
        Turn on <strong>Google Calendar</strong> to auto-create a calendar event (with a Google Meet
        link) shortly after a call is rated — using the date and time the candidate confirmed during
        the call. The event is created on a host&rsquo;s Workspace calendar and the candidate is invited.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Field</th><th>What it does</th></tr></thead>
          <tbody>
            <tr><td>Calendar account</td><td>Which connected Google Calendar account to use (or the org default). Add accounts under <strong>Integrations</strong>.</td></tr>
            <tr><td>Host email</td><td>The Workspace user whose calendar the event is created on (e.g. recruiter@yourdomain). Must be in your Google Workspace.</td></tr>
            <tr><td>Event name</td><td>Event title template — supports personalization like {"{name}"} or {"{role}"}.</td></tr>
            <tr><td>Event duration</td><td>Length of the created event, in minutes.</td></tr>
          </tbody>
        </table>
      </div>
      <Note type="tip">
        For this to work the agent&rsquo;s rating template must capture an <strong>Available Date</strong> and
        <strong> Available Time</strong> (the built-in &ldquo;Appointment Confirmation&rdquo; template has them),
        and a Google Calendar account must be connected under <strong>Integrations</strong>.
      </Note>

      <h2>Key settings</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Setting</th><th>Default</th><th>Effect</th></tr></thead>
          <tbody>
            <tr><td>Hang up on silence</td><td>20s</td><td>Ends the call after this much candidate silence.</td></tr>
            <tr><td>Call timeout</td><td>600s</td><td>Hard cap on total call length.</td></tr>
            <tr><td>LLM temperature</td><td>0.2</td><td>Lower = more consistent answers.</td></tr>
            <tr><td>Recording</td><td>off</td><td>Per-agent opt-in (also needs the platform recording switch on).</td></tr>
            <tr><td>Summarization / Extraction</td><td>off</td><td>Post-call summary and structured field extraction.</td></tr>
            <tr><td>Rating template</td><td>screening</td><td>The rubric used to score the call.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Test and publish</h2>
      <ol className="docs2__steps">
        <li>Save the agent.</li>
        <li>Use the test-call action with your own phone number.</li>
        <li>Check greeting, pronunciation, language, interruption timing, and final message.</li>
        <li>Open <strong>Call History</strong> to inspect transcript and summary.</li>
        <li>Open <strong>Ratings</strong> to confirm the selected rating template produces the expected columns.</li>
        <li>After validation, select this agent when creating a campaign or batch.</li>
      </ol>

      <Note type="tip">
        Link a <Link to="/documentation/knowledge-base">Knowledge Base</Link> to an agent so it answers
        candidate questions from your facts instead of guessing.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Campaigns
// ════════════════════════════════════════════════════════════════════════════
export function DocsAnnouncementAgent() {
  return (
    <>
      <Title eyebrow="After Build">Announcement Calls</Title>
      <Lead>
        Announcement calls are one-way voice calls. The agent dials the contact, plays the prepared
        welcome or announcement message, and then ends the call. Use this when you do not need the
        candidate or customer to answer questions.
      </Lead>

      <h2>How announcement calls work</h2>
      <ol className="docs2__steps">
        <li>Create an agent and choose <strong>Announcement</strong> as the agent type.</li>
        <li>Write the message that should be played after the recipient answers.</li>
        <li>Select the voice, language, provider credential, and Plivo calling number.</li>
        <li>Launch from a campaign, batch, or test call.</li>
        <li>NxtDial plays the message and hangs up after the announcement is complete.</li>
      </ol>

      <h2>Best use cases</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Use case</th><th>Example</th></tr></thead>
          <tbody>
            <tr><td>Interview reminders</td><td>Your interview is scheduled tomorrow at 10 AM.</td></tr>
            <tr><td>Payment reminders</td><td>Your payment is due today. Please complete it before 6 PM.</td></tr>
            <tr><td>Event alerts</td><td>Your webinar starts in 30 minutes.</td></tr>
            <tr><td>Operational updates</td><td>Your slot has been confirmed. No action is needed.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Mandatory tabs</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Tab</th><th>Required?</th><th>What to fill</th></tr></thead>
          <tbody>
            <tr><td>Agent</td><td>Required</td><td>Agent type, name, and announcement message.</td></tr>
            <tr><td>Audio</td><td>Required</td><td>TTS provider, voice, model, speed, language, and credential.</td></tr>
            <tr><td>Call</td><td>Required</td><td>Plivo account/number, timeout, voicemail detection, and recording if needed.</td></tr>
            <tr><td>LLM</td><td>Usually not required</td><td>Only needed if your announcement is generated by prompt logic.</td></tr>
            <tr><td>Engine</td><td>Usually not required</td><td>Announcement calls do not need live endpointing or interruption tuning.</td></tr>
            <tr><td>Analytics</td><td>Optional</td><td>Use for webhooks, summaries, extraction, or audit workflows.</td></tr>
            <tr><td>Inbound</td><td>Optional</td><td>Use only if this agent should answer inbound calls.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Agent tab setup</h2>
      <ol className="docs2__steps">
        <li>Open <strong>Agent Setup</strong> and create or edit an agent.</li>
        <li>Select <strong>Announcement</strong> as the agent type.</li>
        <li>Give the agent a clear name, such as <em>Interview Reminder Announcement</em>.</li>
        <li>Write the announcement in the welcome message field.</li>
        <li>
          Write it as plain text for everyone. Voice agents do <strong>not</strong> substitute CSV columns,
          so avoid <code>{`{name}`}</code>-style placeholders — they would be read aloud literally.
        </li>
      </ol>
      <Code>{`Hello, this is a reminder from the placement team.
Your technical interview is scheduled tomorrow at 10 AM.
Please keep your phone available and join from the link shared on email.
Thank you.`}</Code>

      <h2>Audio tab setup</h2>
      <ul>
        <li><strong>Language</strong> - select the language used in the announcement text.</li>
        <li><strong>TTS provider</strong> - choose Cartesia, Sarvam, or ElevenLabs.</li>
        <li><strong>Voice</strong> - select a voice that matches the tone of the message.</li>
        <li><strong>Speed</strong> - keep it close to normal speed for clear phone delivery.</li>
        <li><strong>Credential</strong> - select the matching provider key from <strong>Settings &gt; AI Services</strong>.</li>
      </ul>

      <h2>Call tab setup</h2>
      <ul>
        <li>Select the Plivo account or outbound number used for dialing.</li>
        <li>Keep call timeout short because there is no conversation after the message.</li>
        <li>Enable recording only if your policy requires proof that the message was played.</li>
        <li>Use voicemail detection if announcements should not be counted as successful when voicemail answers.</li>
      </ul>

      <h2>CSV requirements</h2>
      <p>
        Announcement campaigns and batches use the same CSV flow as other calls. Include
        <code>name</code> and <code>phone</code> (<code>email</code> optional); the phone must be a valid
        Indian mobile — <code>+91</code> followed by 10 digits, no spaces. Voice calls only use the
        <code>name</code>, <code>phone</code> and <code>email</code> columns; any other columns are ignored,
        and no variables are inserted into the spoken message.
      </p>
      <Code>{`name,phone,email
Asha Rao,+919876543210,asha@example.com
Vikram S,+918765432109,`}</Code>

      <h2>Test before launch</h2>
      <ol className="docs2__steps">
        <li>Save the agent.</li>
        <li>Place a test call to your own number.</li>
        <li>Confirm pronunciation, speed, silence, and hangup timing.</li>
        <li>Check Call History to confirm the call status and duration.</li>
        <li>Launch through campaign or batch only after the message sounds correct.</li>
      </ol>

      <Note type="tip">
        If the recipient must answer questions, use{" "}
        <Link to="/documentation/agent-types/conversation">Two-way Conversation</Link> instead.
      </Note>
    </>
  );
}

export function DocsConversationAgent() {
  return (
    <>
      <Title eyebrow="After Build">Two-way Conversation</Title>
      <Lead>
        Two-way conversation agents run real-time AI phone calls. The agent listens, understands,
        asks follow-up questions, and produces transcripts, summaries, ratings, recordings, and
        exports after the call.
      </Lead>

      <h2>How two-way calls work</h2>
      <ol className="docs2__steps">
        <li>The call connects through Plivo.</li>
        <li>STT transcribes the caller in real time.</li>
        <li>The LLM decides the next response using the prompt and linked knowledge bases.</li>
        <li>TTS speaks the response back to the caller.</li>
        <li>The call continues until the script is complete, silence timeout triggers, or total timeout is reached.</li>
        <li>After the call, NxtDial stores transcript, summary, rating, recording, and webhook events based on settings.</li>
      </ol>

      <h2>Best use cases</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Use case</th><th>What the agent does</th></tr></thead>
          <tbody>
            <tr><td>Candidate screening</td><td>Asks eligibility, experience, skills, salary, location, and availability questions.</td></tr>
            <tr><td>Lead qualification</td><td>Checks interest, budget, timeline, requirements, and next-step readiness.</td></tr>
            <tr><td>Feedback calls</td><td>Collects structured feedback and asks follow-up questions when answers are unclear.</td></tr>
            <tr><td>Support triage</td><td>Understands the issue, asks clarifying questions, and records structured details.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Mandatory tabs</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Tab</th><th>Required?</th><th>What to fill</th></tr></thead>
          <tbody>
            <tr><td>Agent</td><td>Required</td><td>Agent type, welcome message, prompt, tone, required questions, and closing behavior.</td></tr>
            <tr><td>LLM</td><td>Required</td><td>Provider, model, credential, max tokens, temperature, and knowledge bases.</td></tr>
            <tr><td>Audio</td><td>Required</td><td>Language, STT provider/model, TTS provider/model, voice, speed, and credentials.</td></tr>
            <tr><td>Engine</td><td>Required</td><td>Pipeline or Gemini Live, interruption, endpointing, and response timing settings.</td></tr>
            <tr><td>Call</td><td>Required</td><td>Plivo account/number, silence timeout, call timeout, recording, voicemail detection, final message.</td></tr>
            <tr><td>Analytics</td><td>Recommended</td><td>Rating template, summary, extraction prompt, and webhook URL.</td></tr>
            <tr><td>Inbound</td><td>Optional</td><td>Assign a phone number if this agent should receive inbound calls.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Agent tab setup</h2>
      <ol className="docs2__steps">
        <li>Select <strong>Real conversation</strong> as the agent type.</li>
        <li>Write a short welcome message that explains who is calling and why.</li>
        <li>Write the system prompt with objective, question order, follow-up rules, allowed knowledge, and closing message.</li>
        <li>Keep responses short so the call feels natural.</li>
      </ol>
      <Code>{`You are an AI screening agent for a Java Full Stack role.
Greet the candidate by name and confirm if they can speak now.
Ask about Java, Spring Boot, React, SQL, and project experience.
Ask one follow-up when the answer is vague.
If the candidate asks job details, answer only from the linked knowledge base.
Collect availability, expected salary, and current location.
End politely after all required questions are complete.`}</Code>

      <h2>LLM tab setup</h2>
      <ul>
        <li><strong>Provider</strong> - choose OpenAI, Gemini, Groq, or Cerebras based on your configured keys.</li>
        <li><strong>Model</strong> - select the model your workspace uses for real-time calls.</li>
        <li><strong>Credential</strong> - select the API key from <strong>Settings &gt; AI Services</strong>.</li>
        <li><strong>Max tokens</strong> - keep responses controlled; too high can make the agent speak too long.</li>
        <li><strong>Temperature</strong> - use lower values for consistent screening and higher values only for flexible conversations.</li>
        <li><strong>Knowledge bases</strong> - attach FAQs, role details, policy notes, or product information.</li>
      </ul>

      <h2>Audio tab setup</h2>
      <ul>
        <li><strong>Language</strong> - choose the speaking language expected for the call.</li>
        <li><strong>STT</strong> - choose Sarvam, Deepgram, or Cartesia and select a transcription model.</li>
        <li><strong>Keywords</strong> - add names, role titles, course names, or technical words that must be recognized correctly.</li>
        <li><strong>TTS</strong> - choose Cartesia, Sarvam, or ElevenLabs for the agent voice.</li>
        <li><strong>Voice and speed</strong> - test speed on phone audio; faster voices can reduce clarity.</li>
      </ul>

      <h2>Engine tab setup</h2>
      <ul>
        <li><strong>Pipeline</strong> - separate STT, LLM, and TTS providers. Best for provider control and knowledge bases.</li>
        <li><strong>Gemini Live</strong> - speech-to-speech for lower latency when separate provider control is less important.</li>
        <li><strong>Interrupt settings</strong> - tune how quickly the agent stops speaking when the caller interrupts.</li>
        <li><strong>Endpointing</strong> - tune how long the system waits before treating caller speech as complete.</li>
      </ul>

      <h2>Call tab setup</h2>
      <ul>
        <li>Select the Plivo account or outbound number.</li>
        <li>Set <strong>Hangup on user silence</strong> so silent calls end automatically.</li>
        <li>Set <strong>Total call timeout</strong> to protect usage and avoid very long calls.</li>
        <li>Enable voicemail detection when campaign quality depends on live answers.</li>
        <li>Enable recording only when your workspace policy allows it and S3 storage is configured.</li>
        <li>Write a final call message the agent can say before ending.</li>
      </ul>

      <h2>Analytics tab setup</h2>
      <ul>
        <li>Select a <strong>rating template</strong> so completed calls appear with the correct score columns.</li>
        <li>Enable <strong>summarization</strong> for quick review from Call History.</li>
        <li>Use <strong>extraction</strong> to capture fields such as notice period, salary, city, or interest level.</li>
        <li>Add a webhook URL if another system needs call or rating results automatically.</li>
      </ul>

      <h2>Inbound tab setup</h2>
      <p>
        Use this only when callers should call a number and reach this agent. Assign one available
        number from My Numbers. If the number is already assigned to another agent, remove that
        assignment first.
      </p>

      <h2>Test checklist</h2>
      <ol className="docs2__steps">
        <li>Run a test call to your own phone number.</li>
        <li>Interrupt the agent once to confirm barge-in behavior.</li>
        <li>Answer vaguely and confirm the agent asks a useful follow-up.</li>
        <li>Ask a knowledge-base question and confirm it answers from your document.</li>
        <li>Check Call History transcript and summary.</li>
        <li>Check Ratings to confirm the expected rubric columns are generated.</li>
      </ol>

      <Note type="warn">
        Two-way conversation calls consume voice minutes for answered talk time. Check usage and
        remaining minutes before launching large campaigns or batches.
      </Note>
    </>
  );
}

export function DocsCampaigns() {
  return (
    <>
      <Title eyebrow="Build">Campaigns</Title>
      <Lead>
        Campaigns are reusable outreach workflows for candidate screening or lead calling. Create
        a draft, upload contacts, launch during calling hours, monitor progress, pause/resume, and
        retry missed contacts.
      </Lead>

      <h2>When to use campaigns</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Use campaign when</th><th>Why</th></tr></thead>
          <tbody>
            <tr><td>Hiring drives</td><td>You need one reusable campaign record with students, calls, and ratings.</td></tr>
            <tr><td>Scheduled outreach</td><td>Calls should respect the 9 AM - 9 PM IST campaign calling window.</td></tr>
            <tr><td>Recruiter operations</td><td>Recruiters need pause/resume/retry controls and campaign-level monitoring.</td></tr>
            <tr><td>Reporting</td><td>You want campaign-specific review in Call History and Ratings.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Prepare your CSV</h2>
      <p>
        Use the template available from the campaign upload card. The required columns are
        <code>name</code> and <code>phone</code>; <code>email</code> is optional. Keep headers lowercase
        and avoid merged cells or extra title rows.
      </p>
      <Code>{`name,phone,email
Asha Rao,+919876543210,asha@example.com
Vikram S,+918765432109,
Priya K,+917654321098,priya@example.com`}</Code>
      <ul>
        <li><strong>Phone format</strong> - Indian mobiles only: <code>+91</code> followed by 10 digits, no spaces, e.g. <code>+919876543210</code>. Other formats are flagged and rejected during the upload preview.</li>
        <li><strong>Duplicates</strong> - remove duplicate phone numbers unless you intentionally want repeat attempts as separate rows.</li>
        <li><strong>Names</strong> - keep names readable; they appear in Call History, transcripts and the Ratings page.</li>
        <li><strong>Encoding</strong> - save as CSV, not XLSX. If Excel is used, export/download as comma-separated CSV.</li>
      </ul>

      <h2>Create a campaign</h2>
      <ol className="docs2__steps">
        <li>Open <strong>Campaigns</strong> and click <strong>New Campaign</strong>.</li>
        <li>Enter a clear campaign name, such as <em>June Java Screening - Hyderabad</em>.</li>
        <li>Select the agent. This decides the prompt, voice, rating template, and call behavior.</li>
        <li>Select <strong>Plivo</strong> as telephony provider.</li>
        <li>Select the from number. This is the caller ID candidates see.</li>
        <li>Click <strong>Save Campaign</strong> or <strong>Create Draft</strong>. No calls are placed yet.</li>
      </ol>

      <h2>Upload and launch a campaign</h2>
      <ol className="docs2__steps">
        <li>After saving, open the campaign overview.</li>
        <li>Upload your CSV using the upload card.</li>
        <li>Review the imported students before launch.</li>
        <li>Click <strong>Launch</strong> from the campaign overview.</li>
        <li>Monitor totals, completed calls, failed calls, and retryable contacts from the campaign pages.</li>
      </ol>

      <h2>Campaign calling behavior</h2>
      <ul>
        <li><strong>Calling hours</strong> - calls are placed between 9 AM and 9 PM IST. If launched outside the window, calls wait until the next open window.</li>
        <li><strong>Automatic retries</strong> - no answer, busy, or failed calls are retried up to 3 times about 30 minutes apart.</li>
        <li><strong>Completed calls</strong> - completed calls are not redialed automatically.</li>
        <li><strong>Pause</strong> - stops new dials while keeping campaign progress.</li>
        <li><strong>Resume</strong> - continues the remaining queued contacts.</li>
        <li><strong>Retry</strong> - manually retries unreachable students when retryable rows exist.</li>
      </ul>

      <h2>Monitor campaign results</h2>
      <ul>
        <li><strong>Campaign overview</strong> - see total contacts, processed calls, success count, failed count, and current status.</li>
        <li><strong>Students tab</strong> - check imported contacts and per-student status.</li>
        <li><strong>Calls tab</strong> - review campaign calls in context.</li>
        <li><strong>Call History</strong> - inspect transcript, summary, provider, status, and recording.</li>
        <li><strong>Ratings</strong> - review post-call rubric output for completed calls.</li>
      </ul>

      <h2>Troubleshooting campaigns</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Problem</th><th>Fix</th></tr></thead>
          <tbody>
            <tr><td>CSV upload says missing columns</td><td>Make sure the first row contains <code>name</code> and <code>phone</code>.</td></tr>
            <tr><td>Phone numbers fail</td><td>Use country code with plus sign. Example: <code>+919876543210</code>.</td></tr>
            <tr><td>Calls are not starting</td><td>Check monthly minutes, wallet balance, provider credentials, from number, and whether the campaign is outside calling hours.</td></tr>
            <tr><td>Wrong agent selected</td><td>Create a new campaign with the correct agent, or edit before launch if the status allows it.</td></tr>
          </tbody>
        </table>
      </div>

      <Note type="warn">
        Calling pauses when monthly minute allowance is exhausted. Add funds or update the plan before
        launching a large CSV.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Batches
// ════════════════════════════════════════════════════════════════════════════
export function DocsBatches() {
  return (
    <>
      <Title eyebrow="Build">Batches</Title>
      <Lead>
        Batches are one-off CSV-driven calling jobs. Use them when you want to upload contacts,
        select an agent and from number, then create a draft or launch immediately.
      </Lead>

      <h2>When to use batches</h2>
      <ul>
        <li>Use a batch for an urgent calling list that does not need campaign scheduling.</li>
        <li>Use a batch for quick validation runs before creating a full campaign.</li>
        <li>Use a batch when an admin or recruiter needs a simple CSV launch and item-level progress.</li>
      </ul>

      <h2>Prepare your CSV</h2>
      <p>
        Download the batch CSV template from the create or overview page. Required columns are
        <code>name</code> and <code>phone</code>; <code>email</code> is optional.
      </p>
      <Code>{`name,phone,email
Asha Rao,+919876543210,asha@example.com
Vikram S,+918765432109,
Priya K,+917654321098,priya@example.com`}</Code>

      <h2>Create a batch</h2>
      <ol className="docs2__steps">
        <li>Open <strong>Batches</strong> and click <strong>Create Batch</strong>.</li>
        <li>Enter a batch name.</li>
        <li>Select the agent that should run every call in the batch.</li>
        <li>Select <strong>Plivo</strong> and choose the from number.</li>
        <li>Upload a CSV with <code>name</code>, <code>phone</code>, and optional <code>email</code>.</li>
        <li>Click <strong>Create Draft</strong> to save rows as pending items, or <strong>Launch Batch</strong> to create and start dialing immediately.</li>
      </ol>

      <h2>Launch an existing batch</h2>
      <p>
        From a draft batch overview, upload a CSV. Rows are saved as <strong>Pending</strong> items and
        appear on the Items tab. Click <strong>Launch Batch</strong> to enqueue all pending rows.
      </p>

      <h2>Batch calling behavior</h2>
      <ul>
        <li><strong>Immediate launch</strong> - batches do not wait for the campaign calling-hour window.</li>
        <li><strong>Automatic retries</strong> - no answer, busy, and failed calls retry up to 3 attempts about 5 minutes apart.</li>
        <li><strong>Pause/resume</strong> - pause a running batch to stop queued calls, then resume when ready.</li>
        <li><strong>Manual retry</strong> - retry unreachable candidates from the batch detail page when retryable rows exist.</li>
        <li><strong>Items tab</strong> - shows name, phone, email, status, duration, started time, and call ID.</li>
        <li><strong>Ratings</strong> - completed batch calls are rated automatically and shown inside the batch and on the global Ratings page.</li>
      </ul>

      <h2>Review batch results</h2>
      <ul>
        <li><strong>Overview</strong> - see total, processed, success, failed, and total duration.</li>
        <li><strong>Items tab</strong> - inspect each row with name, phone, email, status, duration, started time, and call ID.</li>
        <li><strong>Embedded ratings</strong> - review ratings for calls from this batch.</li>
        <li><strong>Export CSV</strong> - download batch items from the Items tab.</li>
      </ul>

      <h2>CSV troubleshooting</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Problem</th><th>Fix</th></tr></thead>
          <tbody>
            <tr><td>CSV upload says missing columns</td><td>Make sure the first row contains <code>name</code> and <code>phone</code>.</td></tr>
            <tr><td>Phone numbers fail</td><td>Use country code with plus sign. Example: <code>+919876543210</code>.</td></tr>
            <tr><td>Wrong agent selected</td><td>Create a new batch with the correct agent, or edit before launching if the status allows it.</td></tr>
            <tr><td>Launch button disabled</td><td>Upload a CSV first and wait for rows to appear as pending items.</td></tr>
          </tbody>
        </table>
      </div>

      <Note type="warn">
        Calling pauses when monthly minute allowance is exhausted. Add funds or update the plan before
        launching a large CSV.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Knowledge Base
// ════════════════════════════════════════════════════════════════════════════
export function DocsKnowledge() {
  return (
    <>
      <Title eyebrow="Build">Knowledge Base</Title>
      <Lead>
        Knowledge bases control what the agent can answer during the call. Use them for FAQs,
        policies, job details, course information, support instructions, and eligibility rules.
      </Lead>

      <h2>Knowledge Base</h2>
      <p>
        A knowledge base is reference text such as FAQs, job details, course information, company
        policy, pricing, eligibility rules, or support instructions. Link one or more knowledge bases
        to an agent from the LLM tab. The content is provided to the agent during calls so it can
        answer from your facts.
      </p>

      <h2>Create a knowledge base</h2>
      <ol className="docs2__steps">
        <li>Open <strong>Knowledge Base</strong> from the sidebar.</li>
        <li>Click <strong>New Knowledge Base</strong>.</li>
        <li>Enter a name that describes the content, such as <em>Java Full Stack FAQ</em>.</li>
        <li>Add an optional description for search and team clarity.</li>
        <li>Paste content or import a <code>.txt</code> / <code>.md</code> file.</li>
        <li>Keep content under the 60,000 character limit shown in the drawer.</li>
        <li>Click <strong>Create Knowledge Base</strong>.</li>
      </ol>

      <h2>Attach a knowledge base to an agent</h2>
      <ol className="docs2__steps">
        <li>Open <strong>Agent Setup</strong> and select the agent.</li>
        <li>Open the <strong>LLM</strong> tab.</li>
        <li>Under <strong>Add knowledge base</strong>, tick the documents this agent should use.</li>
        <li>Save the agent.</li>
        <li>Run a test call and ask a question that should be answered from the document.</li>
      </ol>

      <h2>Knowledge base writing tips</h2>
      <ul>
        <li>Keep one document focused on one topic, such as one job role, one course, or one policy area.</li>
        <li>Use direct Q/A pairs where possible. Example: <code>Q: What is the stipend?</code></li>
        <li>Write exact rules for eligibility, salary, location, dates, and next steps.</li>
        <li>Tell the agent in the prompt what to do when the answer is not in the knowledge base.</li>
        <li>Large documents can slow the first response slightly, so avoid dumping unrelated content.</li>
      </ul>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Rating Templates
// ════════════════════════════════════════════════════════════════════════════
export function DocsTemplates() {
  return (
    <>
      <Title eyebrow="Build">Rating Templates</Title>
      <Lead>
        Rating templates define how completed calls are evaluated. Each template has a prompt and
        column headers; each header becomes a column on the Ratings page.
      </Lead>
      <h2>Rating Templates</h2>
      <p>
        A rating template is the rubric the post-call evaluator uses. Each column header becomes one
        dynamic column on the Ratings page. Agents choose a template from the Analytics tab.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Template</th><th>Use</th></tr></thead>
          <tbody>
            <tr><td>Screening</td><td>Self-intro + communication + per-skill scores (1–5).</td></tr>
            <tr><td>Lead qualification</td><td>Interested, lead quality, budget, timeline.</td></tr>
            <tr><td>Sales</td><td>Interest, conversion likelihood, sentiment, next step.</td></tr>
            <tr><td>Appointment</td><td>Outcome, will-attend.</td></tr>
            <tr><td>Feedback</td><td>Sentiment, satisfaction, issue resolved.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Create a rating template</h2>
      <ol className="docs2__steps">
        <li>Open <strong>Templates</strong>.</li>
        <li>Click <strong>New Template</strong>.</li>
        <li>Enter a template name and optional description.</li>
        <li>Write the rating prompt. This tells the evaluator how to score the transcript.</li>
        <li>Add one column header per line. At least one column is required.</li>
        <li>Click <strong>Create template</strong>.</li>
      </ol>

      <h2>Example rating template</h2>
      <Code>{`Prompt:
Evaluate the screening call for a Java Full Stack role.
Use only the transcript.
Give short reasons under 25 words.
If evidence is missing, mark the column as unclear.

Column headers:
Self Intro
Communication
Java
Spring Boot
ReactJS
SQL
Project Experience
Overall Fit`}</Code>

      <h2>Use a rating template in an agent</h2>
      <ol className="docs2__steps">
        <li>Open the agent in <strong>Agent Setup</strong>.</li>
        <li>Go to <strong>Analytics</strong>.</li>
        <li>Select the template under <strong>Call Rating Template</strong>.</li>
        <li>Save the agent.</li>
        <li>Run a test call and open <strong>Ratings</strong> to confirm the columns and output.</li>
      </ol>

      <Note type="tip">
        Templates already used by agents may be protected from deletion. Create a new template when
        you need a different rubric for future calls.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// WhatsApp
// ════════════════════════════════════════════════════════════════════════════
export function DocsWhatsapp() {
  return (
    <>
      <Title eyebrow="Build">WhatsApp</Title>
      <Lead>
        Send approved WhatsApp template messages to a CSV list for reminders, confirmations,
        follow-ups, and outreach outside the voice-call flow.
      </Lead>

      <h2>Before you start</h2>
      <ul>
        <li>Your message template must be approved by Meta in the Plivo dashboard.</li>
        <li>Your workspace needs a WhatsApp-registered Plivo number.</li>
        <li>Use utility templates for operational messages such as reminders and confirmations.</li>
        <li>Prepare a CSV with <code>name</code>, <code>phone</code>, and any fields required by template variables.</li>
      </ul>

      <h2>Create a WhatsApp campaign</h2>
      <ol className="docs2__steps">
        <li>Open <strong>WhatsApp</strong> and click <strong>New</strong>.</li>
        <li>Enter a campaign name.</li>
        <li>Pick an approved template from the list. If the template list is unavailable, enter the approved template name manually.</li>
        <li>Confirm the language code, such as <code>en</code>.</li>
        <li>Upload your CSV.</li>
        <li>Map every template variable to a CSV column.</li>
        <li>Preview the rendered messages when a template body is available.</li>
        <li>Click <strong>Send messages</strong>.</li>
      </ol>

      <h2>CSV format</h2>
      <p>
        The app reads CSV headers and lets you map those columns to variables like
        <code>{`{{1}}`}</code> and <code>{`{{2}}`}</code>. Extra columns are allowed.
      </p>
      <Code>{`name,phone,interview_date,interview_time,role
Asha Rao,+919876543210,2026-06-18,10:30 AM,Java Full Stack
Vikram S,+918765432109,2026-06-18,11:00 AM,React Developer`}</Code>

      <h2>Variable mapping example</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Template variable</th><th>CSV column</th><th>Rendered value for Asha</th></tr></thead>
          <tbody>
            <tr><td><code>{`{{1}}`}</code></td><td><code>name</code></td><td>Asha Rao</td></tr>
            <tr><td><code>{`{{2}}`}</code></td><td><code>interview_date</code></td><td>2026-06-18</td></tr>
            <tr><td><code>{`{{3}}`}</code></td><td><code>interview_time</code></td><td>10:30 AM</td></tr>
            <tr><td><code>{`{{4}}`}</code></td><td><code>role</code></td><td>Java Full Stack</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Track delivery</h2>
      <p>
        After launch, open the WhatsApp campaign detail page to review recipients and delivery
        status. Plivo webhooks update statuses such as sent, delivered, read, and failed. Failed
        recipients can be retried from the campaign detail page when retryable rows exist.
      </p>

      <h2>Quick send</h2>
      <p>
        Use <strong>WhatsApp &gt; Quick send</strong> for a one-off template message that does not need
        a full CSV campaign.
      </p>

      <Note type="tip">
        Keep WhatsApp CSV columns human-readable. Clear headers make variable mapping safer before
        sending to real recipients.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Integrations — Overview
// ════════════════════════════════════════════════════════════════════════════
export function DocsIntegrations() {
  return (
    <>
      <Title eyebrow="Integrations">Integrations</Title>
      <Lead>
        Integrations connect NxtDial to external services so the platform can act beyond the phone
        call — for example, automatically placing a confirmed interview on a recruiter&rsquo;s
        calendar. Open <strong>Integrations</strong> from the sidebar to manage them.
      </Lead>

      <h2>What&rsquo;s available</h2>
      <p>
        Today <strong>Google Calendar</strong> is fully available. Other providers (Slack, CRM/ATS,
        Zapier, WhatsApp, Zoom, Microsoft Teams) appear as previews on the Integrations page and are
        on the roadmap.
      </p>

      <CardGrid>
        <DocCard to="/documentation/integrations/google-calendar" icon={<Rocket size={18} />} title="Google Calendar">
          Auto-create interview events with a Meet link after a call is rated. Setup &amp; how it works.
        </DocCard>
        <DocCard to="/documentation/integrations/coming-soon" icon={<Bot size={18} />} title="Slack, CRM &amp; more">
          Preview of providers coming next and what each will do.
        </DocCard>
      </CardGrid>

      <h2>Two pieces you&rsquo;ll hear about</h2>
      <ul>
        <li>
          <strong>Service account (the credential)</strong> — a Google &ldquo;robot&rdquo; identity (a
          JSON key) that has <em>permission</em> to write to calendars. It is NOT a person and has no
          calendar of its own that you use.
        </li>
        <li>
          <strong>Host email (per agent)</strong> — a real person or shared mailbox in your Workspace.
          The event is created on <em>this</em> person&rsquo;s calendar, and they become the organizer.
        </li>
      </ul>

      <Note type="tip">
        Think of it as a <strong>key &amp; door</strong>: the service account is the master key, the
        host email is the door (which calendar). One key opens every door in your domain — you just
        pick the door per agent.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Integrations — Google Calendar
// ════════════════════════════════════════════════════════════════════════════
export function DocsGoogleCalendar() {
  return (
    <>
      <Title eyebrow="Integrations">Google Calendar</Title>
      <Lead>
        After a screening call is rated, if the candidate confirmed a clear date &amp; time, NxtDial
        automatically creates an interview event (with a Google Meet link) on the host&rsquo;s
        calendar and invites the candidate.
      </Lead>

      <h2>How it works</h2>
      <ol className="docs2__steps">
        <li><strong>You add a service account</strong> — create one in Google Cloud, download its JSON key, and paste it in Integrations → Add Account. NxtDial encrypts and stores it.</li>
        <li><strong>Admin authorizes the key</strong> — your Workspace admin grants that service account&rsquo;s Client ID domain-wide delegation with scope <code>calendar.events</code>. This is what lets the key touch your users&rsquo; calendars — the JSON alone is not enough.</li>
        <li><strong>You set a host email per agent</strong> — on an agent (Tools tab → Google Calendar) set the host email: the real Workspace user whose calendar the event lands on.</li>
        <li><strong>NxtDial creates the event</strong> — when a rated call has a confirmed slot, NxtDial builds a token from the key that says &ldquo;act as the host email&rdquo;, and Google creates the event on that host&rsquo;s primary calendar with a Meet link.</li>
      </ol>

      <Note type="info">
        The event lands on the <strong>host email&rsquo;s</strong> calendar — not the service
        account&rsquo;s. The service account only provides permission; the host email decides which
        calendar.
      </Note>

      <h2>One-time setup</h2>
      <ol className="docs2__steps">
        <li>In Google Cloud Console, create (or pick) a project and <strong>enable the Google Calendar API</strong>.</li>
        <li>Create a <strong>Service Account</strong> → Keys → Add Key → <strong>JSON</strong>, and download the file.</li>
        <li>Copy the service account&rsquo;s <strong>Client ID</strong> (a long number) from its details.</li>
        <li>In <strong>Google Workspace Admin → Security → API controls → Domain-wide delegation</strong>, add that Client ID with scope <code>https://www.googleapis.com/auth/calendar.events</code>.</li>
        <li>In <strong>NxtDial → Integrations → Add Account</strong>, paste the JSON, give it a label, and Save.</li>
        <li>On each agent (<strong>Tools tab → Google Calendar</strong>), enable the tool and set the <strong>host email</strong> (a real user in your Workspace domain).</li>
        <li>Use <strong>Test Connection</strong> on the credential to confirm it works before relying on it in a live call.</li>
      </ol>

      <h2>Example service account JSON</h2>
      <Code>{`{
  "type": "service_account",
  "project_id": "your-project",
  "private_key": "-----BEGIN PRIVATE KEY-----\\n...\\n-----END PRIVATE KEY-----\\n",
  "client_email": "veytrix-calendar@your-project.iam.gserviceaccount.com",
  "client_id": "1234567890..."
}`}</Code>

      <h2>Multiple calendars &amp; multiple accounts</h2>
      <ul>
        <li><strong>Different calendars, one account</strong> — to book different recruiters&rsquo; calendars you do NOT need extra Google accounts. One service account covers every calendar in your domain; just set a different <strong>host email per agent</strong> (e.g. recruiter1@, recruiter2@, or a shared interviews@ mailbox).</li>
        <li><strong>When to add a second credential</strong> — only if you have a second, separate Workspace domain (e.g. <code>@nxtwave.in</code> and <code>@nxtwave.co.in</code>), because delegation is authorized per domain. Then pick the matching calendar account on the agent.</li>
      </ul>

      <h2>Where results show up</h2>
      <p>
        Open <strong>Call History → a call → the &ldquo;Calendar event&rdquo; row</strong>. It shows
        <strong> Created</strong> (with a clickable Meet/event link) or the exact <strong>skip / fail
        reason</strong>.
      </p>

      <h2>Common issues</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Symptom</th><th>Cause &amp; fix</th></tr></thead>
          <tbody>
            <tr><td>unauthorized_client</td><td>Domain-wide delegation not authorized — complete the Workspace Admin step.</td></tr>
            <tr><td>invalid_grant / user not found</td><td>Host email isn&rsquo;t a real user in the delegated domain.</td></tr>
            <tr><td>Event was skipped</td><td>Candidate didn&rsquo;t confirm a clear date/time, or no host email set on the agent.</td></tr>
            <tr><td>Nothing created at all</td><td>Calendar tool not enabled on the agent, or no credential added.</td></tr>
          </tbody>
        </table>
      </div>

      <Note type="warn">
        The downloaded JSON key is a secret. NxtDial stores it encrypted and never shows it again —
        keep your own copy safe and never commit it to source control.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Integrations — Coming soon
// ════════════════════════════════════════════════════════════════════════════
export function DocsIntegrationsComingSoon() {
  return (
    <>
      <Title eyebrow="Integrations">Slack, CRM &amp; more</Title>
      <Lead>
        These providers appear in the Integrations page as previews and are not yet functional. They
        show the roadmap so you know what&rsquo;s coming next.
      </Lead>

      <h2>On the roadmap</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Provider</th><th>What it will do</th></tr></thead>
          <tbody>
            <tr><td>Google Sheets</td><td>Auto-export call ratings &amp; outcomes to a shared spreadsheet.</td></tr>
            <tr><td>Slack</td><td>Post call summaries and alerts to a Slack channel.</td></tr>
            <tr><td>Salesforce / HubSpot (CRM/ATS)</td><td>Sync candidates and call outcomes with your CRM or ATS.</td></tr>
            <tr><td>Zapier / Webhooks</td><td>Send call events to any tool via webhooks or Zapier.</td></tr>
            <tr><td>WhatsApp</td><td>Send WhatsApp follow-ups after a call automatically.</td></tr>
            <tr><td>Zoom / Microsoft Teams</td><td>Create meetings on Zoom or Teams instead of Google Meet.</td></tr>
          </tbody>
        </table>
      </div>

      <Note type="tip">
        Need one of these sooner? Tell your NxtDial admin which integration matters most so it can be
        prioritized.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Call History
// ════════════════════════════════════════════════════════════════════════════
export function DocsCalls() {
  return (
    <>
      <Title eyebrow="Results">Call History</Title>
      <Lead>
        Call History is the operational record of every voice call. Use it to confirm whether a
        call was placed, inspect call status, read transcripts, review summaries, and export rows.
      </Lead>

      <h2>Call History</h2>
      <p>
        The <strong>Call History</strong> page lists all calls with status, phone number, provider,
        agent, duration, started time, summary, and transcript. It is the first place to check when
        a candidate says they did not receive a call or when a campaign/batch row looks unexpected.
      </p>

      <h2>Find a call</h2>
      <ul>
        <li>Search by call ID, phone number, or candidate name.</li>
        <li>Filter by provider, currently Plivo.</li>
        <li>Filter by status such as Completed, Failed, No Answer, Candidate Went Silent, Time Limit Reached, Busy, Running, or Ringing.</li>
        <li>Use pagination and page size controls for large workspaces.</li>
        <li>Click a call to open the detail panel with metadata, AI summary, recording, and transcript turns.</li>
      </ul>

      <h2>Call status meanings</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Status</th><th>Meaning</th><th>Next action</th></tr></thead>
          <tbody>
            <tr><td>Completed</td><td>The call connected and finished normally.</td><td>Review transcript, summary, rating, and recording if enabled.</td></tr>
            <tr><td>No Answer</td><td>The candidate did not answer.</td><td>Wait for automatic retry or manually retry from the campaign/batch page.</td></tr>
            <tr><td>Busy</td><td>The candidate line was busy.</td><td>Retry later.</td></tr>
            <tr><td>Failed</td><td>The provider or call flow failed.</td><td>Check provider credentials, phone format, and retry.</td></tr>
            <tr><td>Candidate Went Silent</td><td>The user stayed silent beyond the configured silence timeout.</td><td>Check the agent's silence settings and transcript.</td></tr>
            <tr><td>Time Limit Reached</td><td>The call hit the total timeout configured on the agent.</td><td>Shorten the prompt or increase timeout if appropriate.</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Export call history</h2>
      <p>
        Use <strong>Export CSV</strong> to download the current visible page. If you need more rows,
        increase the page size or filter to the exact subset before exporting.
      </p>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Ratings
// ════════════════════════════════════════════════════════════════════════════
export function DocsRatings() {
  return (
    <>
      <Title eyebrow="Results">Ratings</Title>
      <Lead>
        Ratings are generated from completed call transcripts using the rating template selected on
        the agent. Use this page to review scores, reasons, summaries, and exports.
      </Lead>
      <h2>Ratings</h2>
      <p>
        Each completed call is graded against the agent's rating template. The <strong>Ratings</strong>
        page shows one row per call with dynamic columns based on the selected template, plus overall
        rating, remarks, end reason, source, duration, and candidate details.
      </p>

      <h2>Use the Ratings page</h2>
      <ul>
        <li>Filter by agent to see only that agent's rubric columns.</li>
        <li>Filter by source to separate test calls from campaign calls.</li>
        <li>Search by candidate name or phone number.</li>
        <li>Click a row to open the rating drawer with transcript, summary, column reasons, and overall score.</li>
        <li>Use <strong>Reload</strong> to enqueue rating generation for calls that are still pending.</li>
        <li>Use the regenerate action on a row when the rubric or rating output needs to be refreshed.</li>
        <li>Use candidate history to see all rated attempts for the same phone number.</li>
      </ul>

      <h2>Export ratings</h2>
      <p>
        Export ratings to CSV or Google Sheets. Exports respect the current filters, so apply agent,
        source, and search filters before exporting when you want a focused file.
      </p>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Recordings
// ════════════════════════════════════════════════════════════════════════════
export function DocsRecordings() {
  return (
    <>
      <Title eyebrow="Results">Recordings</Title>
      <Lead>
        Recordings let your team listen back to completed calls when recording is enabled before the
        call starts. Audio is stored in your configured S3 bucket.
      </Lead>
      <h2>Recordings</h2>
      <p>
        Recordings appear only when both switches are enabled: the platform-level recording switch
        and the agent-level <strong>Record Calls</strong> toggle. Audio is stored in your S3 bucket.
        From the <strong>Recordings</strong> page you can search by candidate, phone, agent, or call ID,
        then play, copy URL, or download the recording.
      </p>

      <h2>Enable recordings</h2>
      <ol className="docs2__steps">
        <li>Configure S3 under <strong>Settings &gt; Storage</strong>.</li>
        <li>Enable the platform recording switch if your role has access.</li>
        <li>Open the agent's <strong>Call</strong> tab.</li>
        <li>Enable <strong>Record Calls</strong>.</li>
        <li>Place a new call. Existing calls are not retroactively recorded.</li>
      </ol>

      <Note type="tip">
        If a recording is missing, check whether S3 was configured, platform recording was enabled,
        and the agent's Record Calls toggle was on before the call started.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// API Keys
// ════════════════════════════════════════════════════════════════════════════
export function DocsApiKeys() {
  return (
    <>
      <Title eyebrow="Developer">API Keys</Title>
      <Lead>
        API keys authenticate programmatic access to your NxtDial workspace. Use them when your ATS,
        CRM, admin panel, or automation service needs to call backend APIs securely.
      </Lead>

      {/* Visual: how an API key works in real time (non-technical overview) */}
      <h2>How it works</h2>
      <ApiKeyFlowVisual />
      <FlowSteps
        steps={[
          "Your app makes a request and attaches the API key as a Bearer token",
          "NxtDial checks the key is valid and belongs to your workspace",
          "If valid, NxtDial runs the action and returns JSON; if not, it returns 401"
        ]}
      />

      <p>API keys are managed under <strong>Settings → Developer → API keys</strong>.</p>

      {/* ── API keys ─────────────────────────────────────────────────────── */}
      <h2 id="api-keys">API keys</h2>
      <p>
        An API key is a secret token that lets an external program act as your workspace — like a
        password for machines instead of people. Each integration should get its own key so you can
        revoke one without affecting the others.
      </p>

      <h3>Create a key</h3>
      <ol className="docs2__steps">
        <li>Go to <strong>Settings → Developer → API keys</strong>.</li>
        <li>Enter a descriptive name (e.g. <em>ATS integration</em>) and click <strong>Create key</strong>.</li>
        <li>Copy the full key <strong>immediately</strong> — it's shown <strong>once</strong> and never again.</li>
      </ol>
      <p>Keys look like this (only the prefix is stored after creation, so we can show it in the list):</p>
      <Code>{`acai_db3e3994f7be9340728e64ecb993eb08f3742e30894b90aa`}</Code>

      <h3>Use a key</h3>
      <p>
        Send it as a Bearer token in the <code>Authorization</code> header of your requests — exactly
        like an OpenAI or Gemini key. No login session is needed; the key authenticates each request as
        your workspace.
      </p>
      <Code>{`# Read recent calls
curl https://nxtwave-screening.fly.dev/api/calls \\
  -H "Authorization: Bearer acai_db3e3994f7be9340728e64ecb993eb08f3742e30894b90aa"

# Trigger a batch of screening calls from your own backend
curl -X POST https://nxtwave-screening.fly.dev/api/batches \\
  -H "Authorization: Bearer acai_…" \\
  -H "Content-Type: application/json" \\
  -d '{ "agentId": "…", "fromNumber": "+91…", "contacts": [{"name":"Asha","phone":"+9198…"}] }'`}</Code>

      <h2 id="code-examples">Use it in your code</h2>
      <p>
        <strong>Yes — you can call the API from any language.</strong> An API key is just an HTTP
        <code>Authorization: Bearer</code> header, so anything that can make an HTTPS request works:
        Python, Node.js, PHP, Go, Java, Ruby, or plain <code>curl</code>. Pick your stack below — each
        example reads recent calls and triggers an instant alert dial. Replace{" "}
        <code>acai_YOUR_KEY</code> and <code>YOUR_AGENT_ID</code> with your real values.
      </p>

      <h3>Read data (GET) &amp; trigger a call (POST)</h3>
      <CodeTabs
        tabs={[
          {
            label: "Python",
            code: `# pip install requests
import requests

BASE = "https://nxtwave-screening.fly.dev"
HEADERS = {"Authorization": "Bearer acai_YOUR_KEY"}

# 1) Read recent calls
resp = requests.get(f"{BASE}/api/calls", headers=HEADERS, timeout=20)
resp.raise_for_status()
print(resp.json())

# 2) Instantly dial one or more numbers
payload = {
    "agentId": "YOUR_AGENT_ID",
    "fromNumber": "+91XXXXXXXXXX",
    "phones": [{"name": "Asha", "phone": "+919876543210"}],
}
r = requests.post(f"{BASE}/api/alert", json=payload, headers=HEADERS, timeout=20)
print(r.status_code, r.json())`
          },
          {
            label: "Node.js",
            code: `// Node 18+ has fetch built in (no install needed)
const BASE = "https://nxtwave-screening.fly.dev";
const HEADERS = {
  Authorization: "Bearer acai_YOUR_KEY",
  "Content-Type": "application/json",
};

// 1) Read recent calls
const calls = await fetch(\`\${BASE}/api/calls\`, { headers: HEADERS });
console.log(await calls.json());

// 2) Instantly dial one or more numbers
const res = await fetch(\`\${BASE}/api/alert\`, {
  method: "POST",
  headers: HEADERS,
  body: JSON.stringify({
    agentId: "YOUR_AGENT_ID",
    fromNumber: "+91XXXXXXXXXX",
    phones: [{ name: "Asha", phone: "+919876543210" }],
  }),
});
console.log(res.status, await res.json());`
          },
          {
            label: "PHP",
            code: `<?php
$base = "https://nxtwave-screening.fly.dev";
$headers = [
  "Authorization: Bearer acai_YOUR_KEY",
  "Content-Type: application/json",
];

// Trigger an instant dial
$ch = curl_init("$base/api/alert");
curl_setopt_array($ch, [
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_POST => true,
  CURLOPT_HTTPHEADER => $headers,
  CURLOPT_POSTFIELDS => json_encode([
    "agentId" => "YOUR_AGENT_ID",
    "fromNumber" => "+91XXXXXXXXXX",
    "phones" => [["name" => "Asha", "phone" => "+919876543210"]],
  ]),
]);
$response = curl_exec($ch);
echo $response;`
          },
          {
            label: "Go",
            code: `package main

import (
    "bytes"
    "fmt"
    "io"
    "net/http"
)

func main() {
    base := "https://nxtwave-screening.fly.dev"
    body := []byte(\`{
      "agentId": "YOUR_AGENT_ID",
      "fromNumber": "+91XXXXXXXXXX",
      "phones": [{"name": "Asha", "phone": "+919876543210"}]
    }\`)

    req, _ := http.NewRequest("POST", base+"/api/alert", bytes.NewBuffer(body))
    req.Header.Set("Authorization", "Bearer acai_YOUR_KEY")
    req.Header.Set("Content-Type", "application/json")

    res, _ := http.DefaultClient.Do(req)
    defer res.Body.Close()
    out, _ := io.ReadAll(res.Body)
    fmt.Println(res.StatusCode, string(out))
}`
          },
          {
            label: "curl",
            code: `# Read recent calls
curl https://nxtwave-screening.fly.dev/api/calls \\
  -H "Authorization: Bearer acai_YOUR_KEY"

# Instantly dial one or more numbers
curl -X POST https://nxtwave-screening.fly.dev/api/alert \\
  -H "Authorization: Bearer acai_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "agentId": "YOUR_AGENT_ID",
    "fromNumber": "+91XXXXXXXXXX",
    "phones": [{ "name": "Asha", "phone": "+919876543210" }]
  }'`
          }
        ]}
      />
      <Note type="warn">
        Keep the key on your <strong>server / backend</strong> only — never put it in browser
        JavaScript, a mobile app, or a public repo, since anyone who sees it can act as your workspace.
        Store it in an environment variable (e.g. <code>VEYTRIX_API_KEY</code>), not hard-coded.
      </Note>

      <h3>What a key can access (scope)</h3>
      <p>
        An API key is scoped to the <strong>programmatic surface</strong> — triggering calls and reading
        results — and acts within your workspace only. Sensitive areas (workspace settings, provider
        credentials, integrations, and platform admin) are <strong>not</strong> reachable with a key and
        return <code>403</code>; use a logged-in session for those.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Area</th><th>Endpoints</th><th>API key</th></tr></thead>
          <tbody>
            <tr><td>Agents</td><td><code>/api/agents</code></td><td>✅</td></tr>
            <tr><td>Campaigns &amp; Batches</td><td><code>/api/campaigns</code>, <code>/api/batches</code></td><td>✅</td></tr>
            <tr><td>Calls &amp; Recordings</td><td><code>/api/calls</code>, <code>/api/recordings</code></td><td>✅</td></tr>
            <tr><td>Ratings</td><td><code>/api/ratings</code></td><td>✅</td></tr>
            <tr><td>Dashboard &amp; Analytics</td><td><code>/api/dashboard</code>, <code>/api/analytics</code></td><td>✅</td></tr>
            <tr><td>Usage &amp; Wallet</td><td><code>/api/wallet</code>, <code>/api/balances</code></td><td>✅</td></tr>
            <tr><td>Phone Numbers</td><td><code>/api/numbers</code></td><td>✅</td></tr>
            <tr><td>Settings / Credentials / Platform</td><td><code>/api/settings</code>, <code>/api/integrations</code>, …</td><td>⛔ 403</td></tr>
          </tbody>
        </table>
      </div>
      <p>
        Each key&rsquo;s <strong>last used</strong> time is tracked and shown in Settings → Developer, so
        you can spot unused or stale keys.
      </p>

      <h2 id="endpoints">Endpoints reference</h2>
      <p>
        The table above shows the <strong>prefixes</strong> a key may reach. Below are the exact
        endpoints to call — note that <strong>dashboard</strong> and <strong>analytics</strong> data live
        under a <code>/overview</code> sub-path, so <code>GET /api/dashboard</code> on its own returns
        404. Replace <code>{`{callId}`}</code> with a real id.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Method</th><th>Endpoint</th><th>Returns</th><th>Typical latency</th></tr></thead>
          <tbody>
            <tr><td><code>GET</code></td><td><code>/api/agents</code></td><td>List of agents</td><td>15–30 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/calls</code></td><td>List of calls</td><td>40–90 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/calls/{`{callId}`}</code></td><td>One call (detail)</td><td>15–40 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/calls/{`{callId}`}/transcript</code></td><td>Call transcript</td><td>20–50 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/ratings</code></td><td>List of ratings</td><td>~100 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/ratings/stats</code></td><td>Rating stats</td><td>20–40 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/dashboard/overview</code></td><td>Dashboard metrics</td><td>20–60 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/dashboard/call-volume</code></td><td>Call-volume chart data</td><td>20–60 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/dashboard/status-breakdown</code></td><td>Call status breakdown</td><td>20–50 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/dashboard/recent-calls</code></td><td>Most recent calls</td><td>20–50 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/analytics/overview</code></td><td>Analytics summary</td><td>30–80 ms</td></tr>
            <tr><td><code>GET</code></td><td><code>/api/numbers</code></td><td>Phone numbers</td><td>10–25 ms</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/batches</code></td><td>Trigger a batch of calls</td><td>60–200 ms</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/campaigns</code></td><td>Create a campaign</td><td>60–200 ms</td></tr>
            <tr><td><code>POST</code></td><td><code>/api/alert</code></td><td>Instant multi-number dial (1 call)</td><td>40–120 ms</td></tr>
          </tbody>
        </table>
      </div>
      <Note type="tip">
        <code>/api/agents</code>, <code>/api/calls</code> and <code>/api/ratings</code> respond at the
        base path, but <code>dashboard</code> and <code>analytics</code> need the <code>/overview</code>
        sub-path. A <code>Cannot GET</code> response means the path is wrong, not the key.
      </Note>
      <Note type="info">
        <strong>Typical latency</strong> is server processing time measured on the Mumbai (BOM)
        region — time from request received to response sent, excluding your network round-trip to
        the server. Most reads return in <strong>under 100&nbsp;ms</strong>; larger list payloads
        (ratings, calls) grow with the number of rows returned, so use <code>limit</code> and
        pagination to keep responses fast.
      </Note>

      <h2 id="instant-alert">Instant alert dial &mdash; <code>POST /api/alert</code></h2>
      <p>
        The fastest way to dial one or many numbers from an automation (e.g. a camera/IoT alert
        that must ring a set of people the instant an event fires). It does in <strong>one
        request</strong> what a batch does in two (create then start): it creates a call per number
        and queues every dial immediately, so all numbers ring near-simultaneously. There is no
        batch record and no draft/start lifecycle to manage.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Field</th><th>Required</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>agentId</code></td><td>Yes</td><td>The agent that speaks on the call.</td></tr>
            <tr><td><code>phones</code></td><td>Yes</td><td>Array of <code>{`{ "name": "...", "phone": "+91..." }`}</code> objects, or a plain array of E.164 strings. Invalid/placeholder numbers are skipped, not rejected.</td></tr>
            <tr><td><code>fromNumber</code></td><td>No</td><td>Caller ID override. Omitted &rarr; resolved from the agent&rsquo;s telephony credential / org default.</td></tr>
            <tr><td><code>variables</code></td><td>No</td><td>Key/value map applied to every call (fills <code>{`{name}`}</code>, <code>{`{role}`}</code>, &hellip; in the welcome/prompt).</td></tr>
          </tbody>
        </table>
      </div>
      <p>Example:</p>
      <Code>{`curl -X POST https://nxtwave-screening.fly.dev/api/alert \\
  -H "Authorization: Bearer acai_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "agentId": "YOUR_AGENT_ID",
    "fromNumber": "+91XXXXXXXXXX",
    "phones": [
      { "name": "Guard 1", "phone": "+919876543210" },
      { "name": "Guard 2", "phone": "+919876500000" }
    ]
  }'`}</Code>
      <p>
        Response: <code>{`{ "message": "...", "calls": [{ "callId", "phone" }], "dialed": N, "skipped": M }`}</code>.
        The endpoint returns as soon as the dials are queued (typically 40&ndash;120&nbsp;ms); the
        phones then ring over the telephony network a few seconds later.
      </p>

      <h2 id="rate-limits">Rate limits &amp; quotas</h2>
      <p>
        Every API key is rate-limited so one integration can&rsquo;t overload the platform. Limits are
        counted per key over <strong>IST calendar windows</strong> — a daily cap and a monthly cap.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Window</th><th>Default</th><th>Resets</th></tr></thead>
          <tbody>
            <tr><td>Daily</td><td>5,000 requests</td><td>Midnight IST</td></tr>
            <tr><td>Monthly</td><td>1,00,000 requests</td><td>1st of the month, IST</td></tr>
          </tbody>
        </table>
      </div>
      <p>
        When a key goes over either cap, requests get <strong><code>429 Too Many Requests</code></strong>
        until the window resets. Every response also carries standard headers so your client can
        self-throttle:
      </p>
      <Code>{`X-RateLimit-Limit:     5000        # the daily cap
X-RateLimit-Remaining: 4987        # requests left today
X-RateLimit-Reset:     1751221800  # epoch seconds until the daily reset
Retry-After:           1820        # (on a 429) seconds to wait`}</Code>
      <Note type="tip">
        Build for <code>429</code>: on a 429, read <code>Retry-After</code> and pause that long before
        retrying. Spread large jobs out instead of bursting thousands of calls at once.
      </Note>
      <p>
        Limits are set by your <strong>platform administrator</strong> and apply to every workspace. A
        specific key can be given a higher or lower override. Organization admins can&rsquo;t change
        limits — they&rsquo;re governance controls — but can always <strong>view</strong> current usage
        and remaining quota.
      </p>

      <h2 id="api-usage">Monitor usage</h2>
      <p>
        Open <strong>Settings → Developers → API Usage</strong> to see how your keys are being used over
        a chosen period (today, last 24 hours, 7 / 30 days, or 12 months):
      </p>
      <ul>
        <li><strong>Requests over time</strong> — a bar chart of successful, failed and rate-limited (429) requests.</li>
        <li><strong>Per-key table</strong> — today&rsquo;s and this month&rsquo;s usage vs the limit, success rate, and 429 count for each key.</li>
      </ul>
      <p>
        Outcomes are categorized by HTTP status: <strong>2xx = success</strong>, <strong>4xx/5xx =
        failed</strong>, and <strong>429 = rate-limited</strong>. Use this to confirm an integration is
        healthy and to spot keys that are nearing their cap.
      </p>

      <Note type="warn">
        Treat keys like passwords. Never commit them to git or expose them in frontend code. If a key
        leaks, revoke it from <strong>Settings → Developer</strong> and create a new one. Revocation is
        immediate.
      </Note>
    </>
  );
}

// Webhooks
export function DocsWebhooks() {
  return (
    <>
      <Title eyebrow="Developer">Webhooks</Title>
      <Lead>
        Webhooks push NxtDial events to your URL in real time. Use them to update an ATS, notify a
        team channel, start an automation, or store completed call and rating results in another system.
      </Lead>
      <p>
        Webhooks are managed under <strong>Settings → Developer → Webhooks</strong>. The instant a call
        finishes or a rating is ready, NxtDial sends an HTTP <code>POST</code> with a JSON body to the
        endpoint you register.
      </p>

      {/* Visual: how a webhook fires in real time (non-technical overview) */}
      <h2>How it works</h2>
      <WebhookFlowVisual />
      <FlowSteps
        steps={[
          "An event happens in NxtDial (a call ends or a rating is ready)",
          "NxtDial POSTs the event to your URL with a signature header",
          "Your endpoint verifies the signature, then replies 2xx to acknowledge"
        ]}
      />

      <h3>Events</h3>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Event</th><th>Fires when</th></tr></thead>
          <tbody>
            <tr><td><code>call.completed</code></td><td>A call ends and the candidate took part.</td></tr>
            <tr><td><code>call.failed</code></td><td>A call ends with no answer / failure.</td></tr>
            <tr><td><code>rating.created</code></td><td>A call's rating has been generated.</td></tr>
          </tbody>
        </table>
      </div>

      <h3>Register an endpoint</h3>
      <ol className="docs2__steps">
        <li>Go to <strong>Settings → Developer → Webhooks</strong>.</li>
        <li>Paste your receiving URL (your server, or a Zapier / Make "catch hook" URL).</li>
        <li>Tick the events you want, then <strong>Add webhook</strong>. A signing secret (<code>whsec_…</code>) is generated for you.</li>
      </ol>

      <h3>Payload</h3>
      <p>Every delivery is a JSON body shaped like this:</p>
      <Code>{`POST  (your endpoint)
Content-Type: application/json
X-Veytrix-Event: call.completed
X-Veytrix-Signature: sha256=9f0b…   ← HMAC of the body

{
  "event": "call.completed",
  "organizationId": "org_…",
  "data": {
    "callId": "b872001f-41d2-4a1a-9b14-f63c80b050a5",
    "status": "completed",
    "durationSeconds": 75,
    "targetName": "Asha Rao",
    "targetPhone": "+919876543210",
    "summaryText": "Candidate confirmed availability…"
  },
  "sentAt": "2026-06-02T11:21:25.000Z"
}`}</Code>
      <p>For <code>rating.created</code>, <code>data</code> contains <code>callId</code>, <code>candidateName</code>, <code>overallRating</code> and <code>agentName</code>.</p>

      <h3>Verify the signature</h3>
      <p>
        Each request carries <code>X-Veytrix-Signature: sha256=&lt;hex&gt;</code> — an HMAC-SHA256 of the
        raw request body keyed by your webhook's secret. Always verify it before trusting a payload, so
        nobody can forge events:
      </p>
      <Code>{`import crypto from "node:crypto";
import express from "express";

const SECRET = process.env.VEYTRIX_WEBHOOK_SECRET; // whsec_…
const app = express();

app.post("/veytrix-webhook",
  express.raw({ type: "application/json" }),   // need the RAW body
  (req, res) => {
    const sig = req.header("X-Veytrix-Signature") || "";
    const expected =
      "sha256=" + crypto.createHmac("sha256", SECRET).update(req.body).digest("hex");

    // constant-time compare
    const ok = sig.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    if (!ok) return res.status(401).end();

    const event = JSON.parse(req.body.toString());
    // handle event.event / event.data …
    res.sendStatus(200);
  });`}</Code>

      <h3>Behavior &amp; best practices</h3>
      <ul>
        <li>Respond with <strong>2xx</strong> quickly. Do heavy work asynchronously after acknowledging.</li>
        <li>Deliveries are <strong>fire-and-forget</strong> with a 10-second timeout; a broken endpoint never blocks your calls.</li>
        <li>Make your handler <strong>idempotent</strong> — dedupe on <code>data.callId</code> in case of a repeat.</li>
        <li>Toggle a webhook off (instead of deleting) to pause deliveries; the secret is retained.</li>
      </ul>

      <Note type="tip">
        Want to see it live? Create a free "catch hook" on <strong>make.com</strong> or a URL on{" "}
        <strong>webhook.site</strong>, paste it as your webhook, make a test call, and watch the payload arrive.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Pricing
// ════════════════════════════════════════════════════════════════════════════
export function DocsPricing() {
  return (
    <>
      <Title eyebrow="Reference">Pricing</Title>
      <Lead>Simple, all-inclusive per-minute pricing — no hidden platform fees.</Lead>

      <h2>Per-minute rate</h2>
      <p>Every plan is billed at <strong>₹4 per call-minute</strong> with a bundled monthly minute allowance. Billing counts answered talk time (from pickup), not ring time.</p>

      <h2>WhatsApp pricing</h2>
      <p>
        WhatsApp outbound template messages are billed separately from voice minutes at{" "}
        <strong>&#8377;0.13 per delivered outbound message</strong>. In Plivo logs this appears as a
        carrier surcharge of <strong>&#8377;0.13 / unit</strong>, with total amount{" "}
        <strong>&#8377;0.13</strong> for a one-unit outbound utility message.
      </p>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Channel</th><th>What is billed</th><th>Rate</th><th>Example</th></tr></thead>
          <tbody>
            <tr><td>Voice calls</td><td>Answered call talk time</td><td>&#8377;4 / minute</td><td>A 2-minute answered call = &#8377;8</td></tr>
            <tr><td>WhatsApp</td><td>Outbound delivered template message</td><td>&#8377;0.13 / message</td><td>1 delivered message = &#8377;0.13</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Plans</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Plan</th><th>Minutes / month</th><th>Price</th></tr></thead>
          <tbody>
            <tr><td>Starter</td><td>500</td><td>₹2,000</td></tr>
            <tr><td>Growth</td><td>5,000</td><td>₹20,000</td></tr>
            <tr><td>Enterprise</td><td>20,000+</td><td>₹80,000 (volume rates below ₹4/min)</td></tr>
            <tr><td>Custom</td><td>Your budget</td><td>Name your spend — limits scale to fit</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Tracking spend</h2>
      <p>See your wallet balance, this-month minutes, spend per agent / campaign and a projected runway under <strong>Settings → Usage</strong>. Calling pauses automatically when the monthly allowance is exhausted; top up via <strong>Add more funds</strong>.</p>

      <h2>Add more funds</h2>
      <p>
        Use <strong>Add Funds</strong> from the Dashboard or <strong>Add more funds</strong> from usage
        areas to submit a funding request. The form captures contact name, work email, optional
        phone, requested amount, and an optional message about expected volume. No payment is taken
        inside the form; the team follows up and adds funds manually.
      </p>

      <h2>Before large launches</h2>
      <ul>
        <li>Check remaining monthly minutes on the Dashboard.</li>
        <li>Check wallet balance and current usage under <strong>Settings &gt; Usage</strong>.</li>
        <li>Confirm the right agent, from number, and CSV before launching a campaign or batch.</li>
        <li>For WhatsApp campaigns, estimate message cost as recipient count x &#8377;0.13.</li>
        <li>Remember that answered talk time is what consumes minutes.</li>
      </ul>

      <Note>Bring your own provider keys (Plivo, Gemini, Sarvam, Cartesia, …) under <strong>Settings</strong> to run on your own accounts.</Note>
    </>
  );
}
