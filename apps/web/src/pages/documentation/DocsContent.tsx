import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Bot, IndianRupee, Rocket, Webhook } from "lucide-react";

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

// ════════════════════════════════════════════════════════════════════════════
// Introduction
// ════════════════════════════════════════════════════════════════════════════
export function DocsIntro() {
  return (
    <>
      <Title eyebrow="Get started">Introduction</Title>
      <Lead>
        Veytrix AI places real phone calls to your contacts, runs a natural voice conversation with an
        AI agent, and returns transcripts, summaries and skill ratings — so your team reviews results
        instead of dialing. It's built for high-volume candidate screening, lead qualification, surveys,
        reminders and support.
      </Lead>

      <h2>How it works</h2>
      <ol className="docs2__steps">
        <li><strong>Build an agent</strong> — a persona with a welcome message, screening prompt, voice and language.</li>
        <li><strong>Point it at numbers</strong> — a single test call, or a CSV of hundreds (campaigns / batches).</li>
        <li><strong>Veytrix dials</strong> — over Plivo telephony, streaming the audio through a live STT → LLM → TTS pipeline.</li>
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

      <h2>Explore the docs</h2>
      <CardGrid>
        <DocCard to="/documentation/getting-started" icon={<Rocket size={20} />} title="Getting started">
          Run your first screening call in under 10 minutes.
        </DocCard>
        <DocCard to="/documentation/agents" icon={<Bot size={20} />} title="Agents">
          Build the AI persona — prompt, voice, LLM / STT / TTS, behavior.
        </DocCard>
        <DocCard to="/documentation/developer" icon={<Webhook size={20} />} title="API &amp; Webhooks">
          Integrate Veytrix with your ATS or CRM via keys and signed webhooks.
        </DocCard>
        <DocCard to="/documentation/pricing" icon={<IndianRupee size={20} />} title="Pricing">
          Simple ₹6 / minute, all-inclusive — track spend and runway.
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
      <Lead>From zero to your first screened call in five steps.</Lead>

      <h2>1. Create your workspace</h2>
      <p>Sign in (or register, if public registration is enabled). You become the workspace admin and can invite teammates later under <strong>Settings → Users &amp; Roles</strong>.</p>

      <h2>2. Add a phone number</h2>
      <p>Go to <strong>My Numbers</strong>. Your workspace is provisioned with a Plivo number; mark one as the default outbound dialer. This is the number candidates see.</p>

      <h2>3. Build an agent</h2>
      <p>Open <strong>Agent Setup → New agent</strong> and configure:</p>
      <ul>
        <li><strong>Welcome message</strong> — the first line the candidate hears (pre-synthesized for instant playback).</li>
        <li><strong>System prompt</strong> — the agent's instructions and the questions it should ask.</li>
        <li><strong>Voice &amp; language</strong>, and the <strong>LLM / STT / TTS</strong> providers (see <Link to="/documentation/agents">Agents</Link>).</li>
      </ul>

      <h2>4. Test it</h2>
      <p>In the agent builder, enter your phone number under <strong>Test call</strong> and click <em>Get call from agent</em>. Your phone rings; the agent runs the conversation live.</p>

      <h2>5. Run at scale &amp; review</h2>
      <p>Create a <Link to="/documentation/campaigns">Campaign or Batch</Link>, upload a CSV of contacts, and launch. As calls complete, open <strong>Call History</strong> and <strong>Ratings</strong> to read transcripts and scores.</p>

      <Note>
        Each call is billed per minute. Watch your balance and per-agent spend under <strong>Settings → Balances</strong>.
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
      <Lead>An agent is the AI persona that runs each conversation. Everything about how a call sounds and behaves is configured on the agent.</Lead>

      <h2>The conversation pipeline</h2>
      <p>Veytrix streams call audio through three pluggable providers, each chosen per agent:</p>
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

      <h2>Conversation engines</h2>
      <ul>
        <li><strong>Pipeline</strong> (default) — the modular STT → LLM → TTS chain above. Maximum control; ~0.8–2s response.</li>
        <li><strong>Gemini-Live</strong> — Google's speech-to-speech model; lowest latency, fewer knobs.</li>
      </ul>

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

      <Note type="tip">
        Link a <Link to="/documentation/knowledge-base">Knowledge Base</Link> to an agent so it answers
        candidate questions from your facts instead of guessing.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Campaigns & Batches
// ════════════════════════════════════════════════════════════════════════════
export function DocsCampaigns() {
  return (
    <>
      <Title eyebrow="Build">Campaigns &amp; Batches</Title>
      <Lead>Both place many calls from a CSV. Campaigns add a calling window, retries and student tracking; batches are a simpler ad-hoc run.</Lead>

      <h2>Run a campaign</h2>
      <ol className="docs2__steps">
        <li>Create a campaign — choose an agent, from-number, calling window and timezone.</li>
        <li>Upload a CSV with <code>name</code> and <code>phone</code> columns (email optional).</li>
        <li>Click <strong>Start</strong>. Calls are dialed sequentially with a 15-second gap.</li>
      </ol>

      <h2>Calling window &amp; retries</h2>
      <ul>
        <li><strong>Window</strong> — calls only dial between your start/end times (e.g. 09:00–21:00 IST). Outside the window, jobs wait until it opens.</li>
        <li><strong>Auto-retry</strong> — failed / no-answer / busy / timed-out calls get one automatic retry pass after the first run; you can also retry manually anytime.</li>
        <li><strong>Pause / Resume</strong> — pause stops new dials; resume re-queues the remaining contacts.</li>
      </ul>

      <Note type="warn">
        Calling stops automatically when your monthly minute allowance is used up — top up or upgrade to continue.
      </Note>

      <h2>CSV format</h2>
      <Code>{`name,phone,email
Asha Rao,+919876543210,asha@example.com
Vikram S,+918765432109,`}</Code>
      <p>Phone numbers must be E.164 (a leading <code>+</code> and country code).</p>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Knowledge Base & Templates
// ════════════════════════════════════════════════════════════════════════════
export function DocsKnowledge() {
  return (
    <>
      <Title eyebrow="Build">Knowledge Base &amp; Templates</Title>
      <Lead>Two ways to shape what the agent knows and how it scores.</Lead>

      <h2>Knowledge Base</h2>
      <p>A knowledge base is a document of reference text (FAQs, policies, course/company info). Link one or more to an agent and that content is injected into the agent's prompt at call time, so it answers from your facts and says "I'm not sure, the team will follow up" instead of inventing answers.</p>
      <ul>
        <li>Create documents under <strong>Knowledge Base</strong> (paste text).</li>
        <li>Attach them to an agent in the agent builder.</li>
        <li>Keep each document focused — large content slows the first response slightly.</li>
      </ul>

      <h2>Rating Templates</h2>
      <p>A rating template is the rubric the post-call evaluator uses. Veytrix ships five starters; you can create your own with custom column headers.</p>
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
      <p>An agent binds to a template by slug. Ratings appear on the <strong>Ratings</strong> page with one column per rubric header.</p>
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
      <Lead>Send approved WhatsApp template messages to a list — reminders, confirmations, follow-ups — separately from voice calls.</Lead>

      <h2>Before you start</h2>
      <ul>
        <li>Your template must be <strong>approved by Meta</strong> in the Plivo dashboard.</li>
        <li>Your org needs a WhatsApp-registered Plivo number (set as the WhatsApp source).</li>
      </ul>

      <h2>Send a campaign</h2>
      <ol className="docs2__steps">
        <li>Go to <strong>WhatsApp → New</strong>, pick the approved template and language.</li>
        <li>Map each template variable <code>{`{{1}}`}</code>, <code>{`{{2}}`}</code>… to a CSV column.</li>
        <li>Upload recipients and launch — delivery status (sent / delivered / read / failed) updates from Plivo webhooks.</li>
      </ol>

      <Note>Quick one-off message? Use <strong>WhatsApp → Quick send</strong>.</Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Calls, Ratings & Recordings
// ════════════════════════════════════════════════════════════════════════════
export function DocsCalls() {
  return (
    <>
      <Title eyebrow="Results">Calls, Ratings &amp; Recordings</Title>
      <Lead>Every call produces a transcript, a summary and a score — reviewable without listening to a single recording.</Lead>

      <h2>Call History</h2>
      <p>The <strong>Call History</strong> page lists every call with status, duration and outcome. Search matches candidate, phone, agent — and the transcript &amp; summary text, so you can find "everyone who mentioned Kubernetes". Open a call for its full turn-by-turn transcript.</p>

      <h2>Ratings</h2>
      <p>Each completed call is graded against the agent's rating template within a few minutes. The <strong>Ratings</strong> page shows one row per call with a column per rubric header, plus the overall score. You can re-generate a rating, filter by agent / source, and export to CSV.</p>

      <h2>Recordings</h2>
      <p>If recording is enabled (platform switch <em>and</em> the agent's toggle), the call audio is captured as a stereo file (candidate on one channel, agent on the other) and stored in your S3 bucket. Play it from the <strong>Recordings</strong> page — playback uses a short-lived signed URL, so your bucket stays private.</p>
      <Note type="tip">
        Configure your S3 bucket under <strong>Settings → Storage</strong> and click <em>Test Connection</em> to validate it.
      </Note>
    </>
  );
}

// ════════════════════════════════════════════════════════════════════════════
// Developer — API Keys & Webhooks  (the detailed page)
// ════════════════════════════════════════════════════════════════════════════
export function DocsDeveloper() {
  return (
    <>
      <Title eyebrow="Developer">API Keys &amp; Webhooks</Title>
      <Lead>
        Integrate Veytrix AI with your own systems — your ATS, CRM, Slack, or no-code tools like
        Zapier and Make. <strong>API keys</strong> authenticate programmatic access to your workspace;
        <strong> webhooks</strong> push events to you the moment they happen.
      </Lead>
      <p>Both are managed under <strong>Settings → Developer</strong>.</p>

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
      <p>Send it as a Bearer token in the <code>Authorization</code> header of your requests:</p>
      <Code>{`curl https://nxtwave-screening.fly.dev/api/... \\
  -H "Authorization: Bearer acai_db3e3994f7be9340728e64ecb993eb08f3742e30894b90aa"`}</Code>

      <Note type="warn">
        Treat keys like passwords. Never commit them to git or expose them in frontend code. If a key
        leaks, revoke it from <strong>Settings → Developer</strong> and create a new one. Revocation is
        immediate.
      </Note>

      {/* ── Webhooks ─────────────────────────────────────────────────────── */}
      <h2 id="webhooks">Webhooks</h2>
      <p>
        A webhook lets Veytrix <strong>push events to your URL</strong> in real time, so you don't have
        to poll. The instant a call finishes or a rating is ready, we send an HTTP <code>POST</code> with
        a JSON body to the endpoint you register.
      </p>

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
      <p>Every plan is billed at <strong>₹6 per call-minute</strong> with a bundled monthly minute allowance. Billing counts answered talk time (from pickup), not ring time.</p>

      <h2>Plans</h2>
      <div className="docs2__table-wrap">
        <table className="docs2__table">
          <thead><tr><th>Plan</th><th>Minutes / month</th><th>Price</th></tr></thead>
          <tbody>
            <tr><td>Starter</td><td>500</td><td>₹3,000</td></tr>
            <tr><td>Growth</td><td>5,000</td><td>₹30,000</td></tr>
            <tr><td>Enterprise</td><td>20,000+</td><td>₹1,20,000 (volume rates below ₹6/min)</td></tr>
            <tr><td>Custom</td><td>Your budget</td><td>Name your spend — limits scale to fit</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Tracking spend</h2>
      <p>See your wallet balance, this-month minutes, spend per agent / campaign and a projected runway under <strong>Settings → Balances</strong>. Calling pauses automatically when the monthly allowance is exhausted; top up via <strong>Add more funds</strong>.</p>

      <Note>Bring your own provider keys (Plivo, Gemini, Sarvam, Cartesia, …) under <strong>Settings</strong> to run on your own accounts.</Note>
    </>
  );
}
