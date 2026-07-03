import { useState, type ReactNode } from "react";
import { ChevronDown, Copy, Check, FileText, MessageSquare } from "lucide-react";
import { AGENT_PROMPT_TEMPLATES, AGENT_WELCOME_TEMPLATES } from "@screening/shared";

function Title({ eyebrow, children }: { eyebrow: string; children: ReactNode }) {
  return (
    <header className="docs2__page-head">
      <div className="docs2__eyebrow">{eyebrow}</div>
      <h1>{children}</h1>
    </header>
  );
}
function Lead({ children }: { children: ReactNode }) {
  return <p className="docs2__lead">{children}</p>;
}

/**
 * Public docs page: a gallery of ready-to-use agent prompts, one per use case.
 * Each card is clickable — clicking expands its full prompt inline (with a Copy
 * button) and collapses whichever card was previously open (accordion). Clicking
 * an open card's header collapses it. Same prompts the AI Agent Builder uses.
 */
export function DocsAgentPrompts() {
  // id of the currently-open card, or null when all collapsed. Only one open.
  // Prompt cards and welcome cards track their open/copied state separately so
  // opening a welcome card doesn't collapse an open prompt card and vice-versa.
  const [openId, setOpenId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openWelcomeId, setOpenWelcomeId] = useState<string | null>(null);
  const [copiedWelcomeId, setCopiedWelcomeId] = useState<string | null>(null);

  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1800);
    } catch {
      /* clipboard blocked — no-op */
    }
  }

  async function copyWelcome(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWelcomeId(id);
      window.setTimeout(() => setCopiedWelcomeId((c) => (c === id ? null : c)), 1800);
    } catch {
      /* clipboard blocked — no-op */
    }
  }

  return (
    <>
      <Title eyebrow="Build">Agent Prompts</Title>
      <Lead>
        Ready-to-use prompt templates for the most common call types. Every prompt is built on the
        proven structure — a short, natural flow, one question at a time, and a strict rule that the
        agent never stops on a bare &ldquo;Okay, got it&rdquo; but always moves the call forward. Click a
        card to see the full prompt, copy it, and paste it into your agent&rsquo;s <strong>Agent Prompt</strong> box
        (or generate a fresh one in the <strong>AI Agent Builder</strong>).
      </Lead>

      <h2 id="templates">Prompt templates</h2>
      <p>Pick the use case closest to your call, then tweak the bracketed parts (role, company, questions).</p>

      <div className="docs2__prompts">
        {AGENT_PROMPT_TEMPLATES.map((tpl) => {
          const open = openId === tpl.id;
          return (
            <div key={tpl.id} className={`docs2__prompt-card${open ? " docs2__prompt-card--open" : ""}`} id={tpl.id}>
              <button
                type="button"
                className="docs2__prompt-head"
                aria-expanded={open}
                onClick={() => setOpenId((cur) => (cur === tpl.id ? null : tpl.id))}
              >
                <span className="docs2__prompt-icon"><FileText size={16} /></span>
                <span className="docs2__prompt-meta">
                  <span className="docs2__prompt-title">
                    {tpl.title}
                    <span className="docs2__prompt-tag">{tpl.category}</span>
                  </span>
                  <span className="docs2__prompt-desc">{tpl.description}</span>
                </span>
                <ChevronDown size={18} className="docs2__prompt-chevron" aria-hidden="true" />
              </button>

              {open ? (
                <div className="docs2__prompt-body">
                  <div className="docs2__prompt-toolbar">
                    <span className="docs2__prompt-hint">Copy and paste into the agent&rsquo;s Agent Prompt field.</span>
                    <button
                      type="button"
                      className="docs2__prompt-copy"
                      onClick={() => copy(tpl.id, tpl.prompt)}
                    >
                      {copiedId === tpl.id ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedId === tpl.id ? "Copied" : "Copy prompt"}</span>
                    </button>
                  </div>
                  <pre className="docs2__code docs2__prompt-code"><code>{tpl.prompt}</code></pre>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <h2 id="welcome-formats">Agent welcome message formats</h2>
      <p>
        The <strong>welcome message</strong> is the first line the agent speaks when the call connects. A good
        opener follows a simple shape — greeting → your name → who you&rsquo;re calling from → the reason for
        the call → a permission check like &ldquo;is this a good time?&rdquo;. Use <code>...</code> for natural
        pauses and <code>{"{name}"}</code>, <code>{"{role}"}</code>, <code>{"{company}"}</code> variables that
        your batch CSV fills per call. Click a card to see the full opener and copy it into the{" "}
        <strong>Agent Welcome Message</strong> box.
      </p>

      <div className="docs2__prompts">
        {AGENT_WELCOME_TEMPLATES.map((tpl) => {
          const open = openWelcomeId === tpl.id;
          return (
            <div key={tpl.id} className={`docs2__prompt-card${open ? " docs2__prompt-card--open" : ""}`} id={tpl.id}>
              <button
                type="button"
                className="docs2__prompt-head"
                aria-expanded={open}
                onClick={() => setOpenWelcomeId((cur) => (cur === tpl.id ? null : tpl.id))}
              >
                <span className="docs2__prompt-icon"><MessageSquare size={16} /></span>
                <span className="docs2__prompt-meta">
                  <span className="docs2__prompt-title">
                    {tpl.title}
                    <span className="docs2__prompt-tag">{tpl.category}</span>
                  </span>
                  <span className="docs2__prompt-desc">{tpl.description}</span>
                </span>
                <ChevronDown size={18} className="docs2__prompt-chevron" aria-hidden="true" />
              </button>

              {open ? (
                <div className="docs2__prompt-body">
                  <div className="docs2__prompt-toolbar">
                    <span className="docs2__prompt-hint">Copy and paste into the agent&rsquo;s Agent Welcome Message field.</span>
                    <button
                      type="button"
                      className="docs2__prompt-copy"
                      onClick={() => copyWelcome(tpl.id, tpl.welcome)}
                    >
                      {copiedWelcomeId === tpl.id ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedWelcomeId === tpl.id ? "Copied" : "Copy message"}</span>
                    </button>
                  </div>
                  <pre className="docs2__code docs2__prompt-code"><code>{tpl.welcome}</code></pre>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <h2 id="how-to-use">How to use a template</h2>
      <ol className="docs2__ol">
        <li>Click the card matching your call type and press <strong>Copy prompt</strong>.</li>
        <li>Open your agent in <strong>Agent Setup</strong> and paste it into the <strong>Agent Prompt</strong> box.</li>
        <li>Replace the bracketed parts — <code>[ROLE]</code>, <code>[COMPANY]</code>, the questions list — with your specifics.</li>
        <li>Save the agent and run a test call to confirm the flow feels natural.</li>
      </ol>

      <div className="docs2__note docs2__note--tip">
        <strong>Why these prompts don&rsquo;t stall:</strong> a common mistake is telling the agent to reply in
        &ldquo;exactly one sentence&rdquo;, which forces it to choose between acknowledging and asking the next
        question — so it acknowledges and goes silent. These templates instead require every reply to end
        with a question or next step, so the agent always keeps the call moving.
      </div>
    </>
  );
}
