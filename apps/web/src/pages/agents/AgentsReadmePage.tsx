import { useEffect, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { Activity, ArrowLeft, BookOpen, Bot, Code2, IndianRupee, Menu, Search, Sparkles, X } from "lucide-react";
import { BarsLogo } from "@/components/brand/BarsLogo";

/**
 * Agent Builder guide. Linked from the floating "Documentation" button on the
 * Agent Builder page. Rebuilt on the shared `docs2` design system so it matches
 * the public documentation site exactly — docs top bar (real brand lockup),
 * a left chapter sidebar with scroll-spy, and the docs2 article typography.
 *
 * Renders WITHOUT the app layout, so .docs2__main owns the scroll container
 * (the global body{overflow:hidden} would otherwise clip it).
 */

const CHAPTERS: { id: string; label: string }[] = [
  { id: "what", label: "What is an agent?" },
  { id: "create", label: "1 · Creating an agent" },
  { id: "agent-tab", label: "2 · Agent tab" },
  { id: "llm-tab", label: "3 · LLM tab" },
  { id: "audio-tab", label: "4 · Audio tab" },
  { id: "engine-tab", label: "5 · Engine tab" },
  { id: "call-tab", label: "6 · Call tab" },
  { id: "tools-tab", label: "7 · Tools tab" },
  { id: "analytics-tab", label: "8 · Analytics tab" },
  { id: "inbound-tab", label: "9 · Inbound tab" },
  { id: "save-test", label: "10 · Save & test" },
  { id: "recipes", label: "11 · Use-case recipes" }
];

function GuideImage({ src, alt, caption }: { src: string; alt: string; caption: string }) {
  return (
    <figure className="docs2__figure">
      <img src={src} alt={alt} loading="lazy" />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

export default function AgentsReadmePage() {
  const mainRef = useRef<HTMLElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [activeId, setActiveId] = useState<string>(CHAPTERS[0].id);
  const [navOpen, setNavOpen] = useState(false);
  const [query, setQuery] = useState("");

  // Scroll-spy: highlight the chapter that's currently in view (root = the
  // docs2 main scroll container).
  useEffect(() => {
    const root = mainRef.current;
    if (!root) return;
    const sections = CHAPTERS.map((c) => document.getElementById(c.id)).filter(
      (el): el is HTMLElement => !!el
    );
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId((visible[0].target as HTMLElement).id);
      },
      { root, rootMargin: "0px 0px -75% 0px", threshold: 0 }
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "/") return;
      const el = document.activeElement;
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      if (typing) return;
      e.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function jump(e: React.MouseEvent, id: string) {
    e.preventDefault();
    setNavOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const q = query.trim().toLowerCase();
  const filteredChapters = q ? CHAPTERS.filter((c) => c.label.toLowerCase().includes(q)) : CHAPTERS;

  return (
    <div className={`docs2 docs2--public${navOpen ? " docs2--nav-open" : ""}`}>
      {/* ── Top bar (real brand lockup + back to app) ─────────────────────── */}
      <header className="docs2__topbar">
        <button
          type="button"
          className="docs2__menu-btn"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          onClick={() => setNavOpen((v) => !v)}
        >
          {navOpen ? <X size={18} /> : <Menu size={18} />}
        </button>

        <Link to="/" className="lp-brand docs2__brand" aria-label="Veytrix AI home">
          <BarsLogo size="sm" hideLeftBars />
          <span className="docs2__brand-tag">Guide</span>
        </Link>

        <div className="docs2__search">
          <Search size={15} className="docs2__search-icon" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search agent guide..."
            aria-label="Search agent guide"
          />
          <kbd className="docs2__search-kbd">/</kbd>
        </div>

        <div className="docs2__utility-links" aria-label="Guide shortcuts">
          <Link to="/agents" className="docs2__utility-link">
            <ArrowLeft size={16} />
            <span>Back to Agents</span>
          </Link>
          <Link to="/documentation/agents" className="docs2__utility-link">
            <Bot size={16} />
            <span>Agents Docs</span>
          </Link>
          <Link to="/documentation/pricing" className="docs2__utility-link">
            <IndianRupee size={16} />
            <span>Pricing</span>
          </Link>
        </div>

        <div className="docs2__topbar-actions">
          <Link to="/documentation" className="docs2__topbar-cta">Full docs</Link>
        </div>
      </header>

      <nav className="docs2__tabs" aria-label="Guide sections">
        <NavLink to="/documentation" className="docs2__tab">
          <BookOpen size={16} />
          <span>Documentation</span>
        </NavLink>
        <NavLink to="/agents-readme/documentation" className="docs2__tab docs2__tab--active">
          <Sparkles size={16} />
          <span>Agent Builder Guide</span>
        </NavLink>
        <NavLink to="/documentation/api-keys" className="docs2__tab">
          <Code2 size={16} />
          <span>API Reference</span>
        </NavLink>
        <NavLink to="/documentation/calls" className="docs2__tab">
          <Activity size={16} />
          <span>Call Status</span>
        </NavLink>
      </nav>

      {/* Backdrop for the mobile drawer */}
      <div className="docs2__backdrop" onClick={() => setNavOpen(false)} aria-hidden="true" />

      <div className="docs2__body">
        {/* ── Left: chapter navigation (scroll-spy) ───────────────────────── */}
        <aside className="docs2__sidebar">
          <nav className="docs2__nav">
            <div className="docs2__group">
              <div className="docs2__group-label">
                <Bot size={14} aria-hidden="true" />
                <span>Agent Builder Guide</span>
              </div>
              {filteredChapters.length === 0 ? (
                <div className="docs2__nav-empty">No matches for "{query}".</div>
              ) : null}
              {filteredChapters.map((c) => (
                <a
                  key={c.id}
                  href={`#${c.id}`}
                  onClick={(e) => jump(e, c.id)}
                  className={`docs2__link${activeId === c.id ? " docs2__link--active" : ""}`}
                >
                  {c.label}
                </a>
              ))}
            </div>
          </nav>
        </aside>

        {/* ── Content ─────────────────────────────────────────────────────── */}
        <main className="docs2__main" ref={mainRef}>
          <div className="docs2__article">
            <header className="docs2__page-head">
              <div className="docs2__eyebrow">Guide</div>
              <h1>Agent Builder — Complete Guide</h1>
            </header>
            <p className="docs2__lead">
              Everything a new user needs to create, configure, test, and launch an AI voice call agent —
              explained tab by tab, with practical recipes for common use cases.
            </p>

            <section id="what">
              <h2>What is an agent?</h2>
              <p>
                An <strong>agent</strong> is one configured AI caller. It can place outbound calls (campaigns,
                batches, test calls) and answer inbound calls. Every call flows through the same pipeline:
              </p>
              <div className="docs2__note docs2__note--info">
                <p>
                  Phone (Plivo) → <strong>Speech-to-Text</strong> (hears the caller) → <strong>LLM</strong>{" "}
                  (thinks &amp; replies) → <strong>Text-to-Speech</strong> (speaks) → Phone
                </p>
              </div>
              <p>
                Each agent stores its own brain (prompt), voice, language, and call settings — so you can run a
                Telugu support line and an English screening interviewer side by side.
              </p>
            </section>

            <section id="create">
              <GuideImage
                src="/docs/agents/agent-setup.webp.png"
                alt="Agent Setup page showing the agents list and creation entry point"
                caption="Agent Setup is where users create and manage all voice agents."
              />
              <h2>1 · Creating an agent</h2>
              <ol className="docs2__steps">
                <li>In the left sidebar, click <strong>Agent Setup</strong>.</li>
                <li>Click the <strong>+ New</strong> button at the top of the agents list. A draft agent is created instantly and you land in the <strong>Agent Builder</strong>.</li>
                <li>The builder has <strong>7 tabs</strong> across the top — Agent, LLM, Audio, Engine, Call, Analytics, Inbound. Fill them in order.</li>
                <li>The <strong>Setup Progress</strong> bar (Transcriber · LLM · Voice · Telephony · Platform) turns green as each part is ready. Aim for <strong>5 / 5 ready</strong>.</li>
                <li>Click <strong>Save agent</strong> (top-right rail) when done. Nothing is live until you save.</li>
              </ol>
              <div className="docs2__note docs2__note--tip">
                <p>Rename the agent at the top of the builder (e.g. "Telugu Support Line"). A clear name helps when you have many agents.</p>
              </div>
              <GuideImage
                src="/docs/agents/agent-builder-tabs.webp.png"
                alt="Agent Builder showing the available configuration tabs"
                caption="The builder is organized into tabs. Complete each required tab before using the agent in campaigns, batches, or inbound calls."
              />

              <h3>Faster: build with AI</h3>
              <p>
                Don&rsquo;t want to write the prompt by hand? Open <strong>AI Agent Builder</strong> from the
                sidebar and describe the screening call in plain English. It generates the welcome message,
                the full call prompt, and a matching rating template for you to review and save.
              </p>
              <ol className="docs2__steps">
                <li>Enter an <strong>agent title</strong> and pick the agent&rsquo;s <strong>spoken name</strong> (e.g. Isha).</li>
                <li>Describe the call in the box. New to this? Click <strong>Examples</strong> (top-right) for ready-made descriptions you can apply and edit.</li>
                <li>Optionally fill <strong>Calling from</strong> (company named in the opener — defaults to NxtWave), <strong>Role</strong>, <strong>Client / hiring company</strong>, <strong>Number of questions</strong>, and <strong>Focus areas</strong>. All optional.</li>
                <li>Click <strong>Generate</strong>, review &amp; tweak, then <strong>Save this agent</strong> — and finish by attaching a number and a voice.</li>
              </ol>
              <div className="docs2__note docs2__note--tip">
                <p>&ldquo;Calling from&rdquo; is spoken in the opener — e.g. &ldquo;Hi, I&rsquo;m Isha, calling from NxtWave&hellip;&rdquo;.</p>
              </div>
            </section>

            <section id="agent-tab">
              <h2>2 · Agent tab — identity &amp; brain</h2>
              <GuideImage
                src="/docs/agents/agent-tab.webp.png"
                alt="Agent tab showing agent type, welcome message, and prompt settings"
                caption="Use the Agent tab to define what kind of agent this is, what it says first, and how it should behave."
              />
              <h3>Agent type</h3>
              <p>Choose how the agent runs. <strong>Real conversation — two-way AI call</strong> is the normal setting: the caller and the agent talk back and forth.</p>
              <h3>Agent Welcome Message</h3>
              <p>The <strong>first thing the caller hears</strong> when the call connects. It is spoken before the conversation starts.</p>
              <ul>
                <li><strong>Keep it short</strong> — about 5–8 seconds. A long welcome makes callers think the line is broken and hang up.</li>
                <li>Write it in the agent's language (Telugu welcome for a Telugu agent).</li>
                <li>You can insert variables with <code>{"{variable_name}"}</code>.</li>
              </ul>
              <div className="docs2__note docs2__note--info">
                <p>
                  Good: <em>"Hello! Welcome to NxtWave support. Please tell me your question."</em>
                  <br />Too long: a full paragraph greeting that runs 15+ seconds.
                </p>
              </div>
              <h3>Agent Prompt</h3>
              <p>This is the agent's <strong>brain</strong> — it defines the role, personality, rules, and what the agent should do on the call. Be specific. A good prompt covers:</p>
              <ul>
                <li><strong>Role</strong> — "You are an inbound Telugu support agent for NxtWave."</li>
                <li><strong>Goal</strong> — what the call should achieve.</li>
                <li><strong>Behaviour rules</strong> — tone, what to do when unsure, when to escalate.</li>
                <li><strong>Boundaries</strong> — never invent facts, prices, or policies.</li>
              </ul>
              <div className="docs2__note docs2__note--tip">
                <p>The system already adds voice-call mechanics (one-sentence replies, no re-greeting, language handling). Your prompt only needs the <em>role and task</em> — the agent's language is taken from the Audio tab.</p>
              </div>
            </section>

            <section id="llm-tab">
              <h2>3 · LLM tab — the thinking model</h2>
              <GuideImage
                src="/docs/agents/llm-tab.webp.png"
                alt="LLM tab showing provider, model, credential, temperature, tokens, and knowledge base settings"
                caption="The LLM tab controls the model that decides the agent's next response."
              />
              <p>The LLM decides what the agent says on each turn.</p>
              <h3>Provider &amp; Model</h3>
              <ul>
                <li><strong>Google Gemini</strong> — recommended default; good quality, fast, multilingual.</li>
                <li><strong>Groq / Cerebras</strong> — very fast first response; good for low-latency English calls.</li>
                <li><strong>OpenAI</strong> — high quality.</li>
              </ul>
              <p>Pick a model from the list — e.g. <code>gemini-2.5-flash</code> for a good speed/quality balance.</p>
              <h3>API Credential</h3>
              <p>Select the saved credential to use. Add credentials under <strong>Settings → AI Services</strong> first.</p>
              <h3>Model parameters</h3>
              <ul>
                <li><strong>Tokens generated per output</strong> — caps reply length. ~450 is fine for voice (replies are short anyway).</li>
                <li><strong>Temperature</strong> — 0 = consistent &amp; predictable, higher = more varied. Use <strong>0.2</strong> for screening/support; 0.5+ only if you want a chattier feel.</li>
              </ul>
              <h3>Knowledge base (multi-select)</h3>
              <p>Link one or more knowledge bases (created in the <strong>Knowledge Base</strong> section). Their content is given to the agent on every call, so it can answer from your FAQs/policies instead of guessing. Essential for support/queries agents.</p>
            </section>

            <section id="audio-tab">
              <h2>4 · Audio tab — language &amp; voice</h2>
              <GuideImage
                src="/docs/agents/audio-tab.webp.png"
                alt="Audio tab showing language, speech-to-text, and text-to-speech settings"
                caption="The Audio tab connects language, transcription, and voice. These settings must match for natural calls."
              />
              <div className="docs2__note docs2__note--warn">
                <p>This tab is where most language problems are fixed. The three settings — Language, Speech-to-Text, Text-to-Speech — must all agree.</p>
              </div>
              <h3>Configure Language</h3>
              <p>Sets the call language (English / Telugu / Hindi). It drives the speech-to-text language and the language the agent speaks.</p>
              <h3>Speech-to-Text (STT) — hearing the caller</h3>
              <ul>
                <li><strong>Sarvam</strong> — best for Indian languages (Telugu, Hindi). Use this for any non-English agent.</li>
                <li><strong>Deepgram / Cartesia</strong> — good for English.</li>
                <li><strong>Keywords</strong> — optional words/names the transcriber should recognise more reliably.</li>
                <li><strong>API Credential</strong> — the saved STT credential to use.</li>
              </ul>
              <h3>Text-to-Speech (TTS) — the agent's voice</h3>
              <ul>
                <li><strong>Provider</strong> — <strong>Cartesia</strong> (use model <code>sonic-3</code> — it supports 42 languages including Telugu) or <strong>Sarvam</strong> (<code>bulbul</code>, built for Indian languages).</li>
                <li><strong>Voice</strong> — pick a voice that matches the language (a Telugu voice for a Telugu agent).</li>
                <li><strong>Speed rate</strong> — 1.0 is normal; below 1.0 is slower/clearer.</li>
                <li><strong>API Credential</strong> — the saved TTS credential.</li>
              </ul>
              <div className="docs2__note docs2__note--warn">
                <p>Mismatch is the #1 cause of "wrong voice language". For a Telugu agent: Language = Telugu, STT = Sarvam, TTS = Cartesia <code>sonic-3</code> with a Telugu voice (or Sarvam). The old Cartesia <code>sonic-2</code> / <code>sonic-turbo</code> models are being retired — use <code>sonic-3</code>.</p>
              </div>
            </section>

            <section id="engine-tab">
              <h2>5 · Engine tab — conversation timing</h2>
              <GuideImage
                src="/docs/agents/engine-tab.webp.png"
                alt="Engine tab showing conversation timing and endpointing controls"
                caption="The Engine tab controls response timing, interruption behavior, and online detection."
              />
              <ul>
                <li><strong>Generate precise transcript</strong> — higher-accuracy transcript (slightly more processing).</li>
                <li><strong>Words to wait before interrupting</strong> — how many words the caller must say before the agent stops talking and listens (barge-in). Higher = the agent is harder to interrupt.</li>
                <li><strong>Response Rate</strong> — overall pace preset (Balanced is a safe default).</li>
                <li><strong>Endpointing (ms)</strong> — how long a pause counts as "the caller finished".</li>
                <li><strong>Linear delay (ms)</strong> — small fixed delay before the agent responds.</li>
                <li><strong>User Online Detection</strong> — if the caller goes silent, the agent can prompt them ("Are you still there?") after the set number of seconds.</li>
              </ul>
              <div className="docs2__note docs2__note--tip">
                <p>Defaults work well for most agents. Only change these if calls feel too slow, or the agent talks over the caller.</p>
              </div>
            </section>

            <section id="call-tab">
              <h2>6 · Call tab — telephony &amp; call behaviour</h2>
              <GuideImage
                src="/docs/agents/call-tab.webp.png"
                alt="Call tab showing telephony provider, caller number, and call behavior options"
                caption="The Call tab controls the phone provider, caller ID, timeout, recording, and call behavior."
              />
              <ul>
                <li><strong>Telephony Provider</strong> — Plivo.</li>
                <li><strong>Account / Number</strong> — the phone number shown as the caller ID on outbound calls.</li>
                <li><strong>Ambient Noise</strong> — optional background ambience.</li>
                <li><strong>Noise Cancellation / Voicemail Detection / Keypad Input (DTMF) / Auto Reschedule</strong> — optional toggles.</li>
                <li><strong>Auto Callback</strong> — when ON, if a candidate asks to be called back at a specific time (e.g. &ldquo;tomorrow around 12&rdquo;, &ldquo;after 20 minutes&rdquo;, &ldquo;evening 5 pm&rdquo;), the agent automatically dials them again at that time after the call is rated. Vague times like &ldquo;later&rdquo; are skipped. Off by default.</li>
                <li><strong>Final Call Message</strong> — an optional closing line spoken before the call ends.</li>
              </ul>
              <p>Manage accounts &amp; numbers under <strong>Settings → Providers</strong> and <strong>My Numbers</strong>.</p>
            </section>

            <section id="tools-tab">
              <h2>7 · Tools tab — Google Calendar</h2>
              <p>
                Turn on <strong>Google Calendar</strong> to automatically create a calendar event with a
                Google Meet link shortly after the call is rated — using the date &amp; time the candidate
                confirmed on the call. The candidate is invited automatically.
              </p>
              <ul>
                <li><strong>Calendar account</strong> — which connected Google account to use, or the org default. Connect accounts under <strong>Integrations</strong>.</li>
                <li><strong>Host email</strong> — the Workspace user whose calendar the event is created on (must be in your Google Workspace).</li>
                <li><strong>Event name</strong> — title template; supports personalization like {"{name}"} / {"{role}"}.</li>
                <li><strong>Event duration</strong> — length of the event in minutes.</li>
              </ul>
              <div className="docs2__note docs2__note--tip">
                <p>
                  The agent&rsquo;s rating template must capture an <strong>Available Date</strong> and
                  <strong> Available Time</strong> (the built-in &ldquo;Appointment Confirmation&rdquo; template
                  has them), and a Google Calendar account must be connected under <strong>Integrations</strong>.
                </p>
              </div>
            </section>

            <section id="analytics-tab">
              <h2>8 · Analytics tab — rating, summary &amp; extraction</h2>
              <GuideImage
                src="/docs/agents/analytics-tab.webp.png"
                alt="Analytics tab showing rating, summarization, extraction, and webhook settings"
                caption="The Analytics tab decides what is generated after each call: ratings, summaries, extractions, and webhook events."
              />
              <h3>Call Rating Template</h3>
              <p>Decides what the automatic post-call rating evaluates and which columns appear on the <strong>Ratings</strong> page for this agent. Pick the one that matches the agent's job:</p>
              <div className="docs2__table-wrap">
                <table className="docs2__table">
                  <thead><tr><th>Template</th><th>Use it when the agent…</th></tr></thead>
                  <tbody>
                    <tr><td>Candidate Screening — skill scores</td><td>interviews/tests a candidate; rates skills.</td></tr>
                    <tr><td>Lead Qualification — lead quality</td><td>checks if a prospect is interested; scores lead quality.</td></tr>
                    <tr><td>Sales / Client Interest</td><td>pitches/sells; scores conversion likelihood.</td></tr>
                    <tr><td>Appointment Confirmation</td><td>confirms or reschedules a booking.</td></tr>
                    <tr><td>Customer Feedback (CSAT)</td><td>handles support/queries; rates caller sentiment &amp; satisfaction.</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="docs2__note docs2__note--tip">
                <p>For a support/queries agent, choose <strong>Customer Feedback (CSAT)</strong> — it measures how the caller felt, not skills. To actually capture the caller's name and their question, use <strong>Extraction</strong> below.</p>
              </div>
              <h3>Post Call Tasks</h3>
              <ul>
                <li><strong>Webhook URL</strong> — optional; all call execution data is POSTed here after the call.</li>
                <li><strong>Summarization</strong> — when ON, every call gets a short auto-summary you can read in the call detail. Recommended for support and screening agents.</li>
              </ul>
              <h3>Extractions</h3>
              <p>When ON, after each call the system pulls <strong>structured data</strong> out of the conversation using the prompt you write. This is how you capture specific fields — name, query, phone, resolved/not — without "rating" anyone.</p>
              <div className="docs2__note docs2__note--info">
                <p>
                  Example extraction prompt:<br />
                  <em>"From this Telugu support call, extract — name: the caller's full name; query: a one-line summary of their question; resolved: true if answered, false if it needs the team. Return only JSON with those keys."</em>
                </p>
              </div>
            </section>

            <section id="inbound-tab">
              <h2>9 · Inbound tab — receiving calls</h2>
              <GuideImage
                src="/docs/agents/inbound-tab.webp.png"
                alt="Inbound tab showing phone number assignment for inbound calls"
                caption="Use the Inbound tab when callers should dial a number and reach this agent."
              />
              <p>To let people <strong>call the agent</strong>, assign a phone number here. Open the Inbound tab, find the number, and click <strong>Assign</strong>. When someone dials that number, this agent answers.</p>
              <p>An agent can do both: place outbound calls (via campaigns/test calls) <em>and</em> answer inbound calls on its assigned number — they don't conflict.</p>
            </section>

            <section id="save-test">
              <h2>10 · Save &amp; test the agent</h2>
              <GuideImage
                src="/docs/agents/test-call.webp.png"
                alt="Test call panel for placing a test call from the agent"
                caption="Use a test call before launching. Confirm the greeting, voice, latency, interruption behavior, and closing message."
              />
              <ul>
                <li><strong>Save agent</strong> — saves all tabs. Always save after changes.</li>
                <li><strong>Test Call → Get call from agent</strong> — enter your number; the agent calls you so you can hear it live.</li>
                <li><strong>Chat with agent</strong> — try the agent's responses in text first, without spending a call.</li>
              </ul>
              <div className="docs2__note docs2__note--tip">
                <p>After changing the voice or welcome, test <strong>twice</strong> — the first call re-renders the welcome audio, the next one plays it instantly.</p>
              </div>
            </section>

            <section id="recipes">
              <h2>11 · Use-case recipes</h2>
              <p>Practical end-to-end settings for the most common agent types.</p>

              <h3>A · English candidate-screening interviewer</h3>
              <ul>
                <li><strong>Agent prompt:</strong> "You are a technical interviewer… ask the questions, never reveal answers."</li>
                <li><strong>Audio:</strong> Language English · STT Deepgram/Cartesia · TTS Cartesia <code>sonic-3</code>, an English voice.</li>
                <li><strong>Analytics:</strong> Rating template <strong>Candidate Screening</strong> · Summarization ON.</li>
                <li><strong>Knowledge base:</strong> not needed.</li>
              </ul>

              <h3>B · Telugu customer-support / queries agent</h3>
              <ul>
                <li><strong>Agent prompt:</strong> "You are an inbound Telugu support agent… answer the caller's questions, escalate if unsure."</li>
                <li><strong>Welcome:</strong> short Telugu greeting (~5s).</li>
                <li><strong>Audio:</strong> Language Telugu · STT <strong>Sarvam</strong> · TTS Cartesia <code>sonic-3</code> with a Telugu voice (or Sarvam <code>bulbul</code>).</li>
                <li><strong>LLM:</strong> link a <strong>Knowledge Base</strong> with your FAQs so it can actually answer.</li>
                <li><strong>Analytics:</strong> Rating template <strong>Customer Feedback (CSAT)</strong> · <strong>Extraction ON</strong> (capture name + query) · Summarization ON.</li>
                <li><strong>Inbound:</strong> assign your inbound number.</li>
              </ul>

              <h3>C · Lead-qualification / sales agent</h3>
              <ul>
                <li><strong>Agent prompt:</strong> "You qualify leads for… ask about need, budget, timeline."</li>
                <li><strong>Audio:</strong> match language to your audience.</li>
                <li><strong>Analytics:</strong> Rating template <strong>Lead Qualification</strong> or <strong>Sales / Client Interest</strong> · Extraction ON for contact details.</li>
              </ul>

              <h3>D · Appointment-confirmation / reminder agent</h3>
              <ul>
                <li><strong>Agent prompt:</strong> "You confirm appointments… confirm, or offer to reschedule."</li>
                <li><strong>Welcome:</strong> include the booking detail via a <code>{"{variable}"}</code>.</li>
                <li><strong>Analytics:</strong> Rating template <strong>Appointment Confirmation</strong>.</li>
              </ul>
            </section>
          </div>
        </main>

        <aside className="docs2__toc" aria-label="On this page">
          <div className="docs2__toc-label">On this page</div>
          <nav className="docs2__toc-nav">
            {CHAPTERS.map((c) => (
              <a
                key={c.id}
                href={`#${c.id}`}
                onClick={(e) => jump(e, c.id)}
                className={`docs2__toc-link${activeId === c.id ? " docs2__toc-link--active" : ""}`}
              >
                {c.label}
              </a>
            ))}
          </nav>
        </aside>
      </div>
    </div>
  );
}
