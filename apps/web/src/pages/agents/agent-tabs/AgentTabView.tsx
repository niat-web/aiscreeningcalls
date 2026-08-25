import { FileText, MessageSquare } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import { DEFAULT_KEYPAD_CONFIG, KeypadMenuEditor } from "@/components/agent-builder/KeypadMenuEditor";
import type { AgentRecord } from "@/types";

const AGENT_PROMPTS_DOC_URL = "https://veytrix.dpdns.org/documentation/agent-prompts";

interface AgentTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
  onFieldFocus?: (field: "welcome" | "prompt") => void;
}

function DocFormatsLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <a className="section-card__doc-link" href={href} target="_blank" rel="noopener noreferrer">
      {icon}
      <span>{label}</span>
    </a>
  );
}

export default function AgentTabView({ agent, onAgentChange, onFieldFocus }: AgentTabViewProps) {
  const isAnnouncement = agent.conversationEngine === "announcement";
  const isKeypad = agent.conversationEngine === "keypad";
  const typeValue = isAnnouncement ? "announcement" : isKeypad ? "keypad" : "conversation";

  return (
    <div className="tab-stack">
      <SectionCard
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            Agent type
            <InfoTooltip text="Real conversation runs a two-way AI interview. Announcement plays one message. Keypad plays a touch-tone menu and acts on the digit pressed." />
          </span>
        }
      >
        <Select
          value={typeValue}
          onChange={(event) => {
            const value = event.target.value;
            const changes: Partial<AgentRecord> = {
              conversationEngine:
                value === "announcement" ? "announcement" : value === "keypad" ? "keypad" : "pipeline"
            };
            if (value === "keypad" && !agent.keypadConfig) changes.keypadConfig = DEFAULT_KEYPAD_CONFIG;
            onAgentChange(changes);
          }}
        >
          <option value="conversation">Real conversation — two-way AI call</option>
          <option value="announcement">Announcement — AI plays the message, then ends</option>
          <option value="keypad">Keypad (DTMF) — play a menu and act on the key pressed</option>
        </Select>

        {isAnnouncement ? (
          <p style={{ marginTop: 8, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
            This agent only speaks the Welcome Message below, then ends the call. The LLM, Audio
            (STT) and Engine tabs are not used for announcement agents.
          </p>
        ) : null}
        {isKeypad ? (
          <p style={{ marginTop: 8, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
            This agent speaks the welcome and menu, waits for a keypad digit, and runs the mapped
            action. It does not use STT, an LLM, or conversational TTS streaming.
          </p>
        ) : null}
      </SectionCard>

      {isKeypad ? (
        <SectionCard
          title={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              Keypad menu
              <InfoTooltip text="Map each digit to snooze, transfer, opt out, record a response, repeat the menu, or hang up." />
            </span>
          }
        >
          <KeypadMenuEditor
            config={agent.keypadConfig}
            onChange={(keypadConfig) => onAgentChange({ keypadConfig })}
          />
        </SectionCard>
      ) : null}

      <SectionCard
        title="Agent Welcome Message"
        description="You can define variables using {variable_name} — add them from the Variables panel on the right."
        action={
          <DocFormatsLink
            href={`${AGENT_PROMPTS_DOC_URL}#welcome-formats`}
            icon={<MessageSquare size={15} />}
            label="See welcome message formats"
          />
        }
      >
        <Textarea
          id="agent-welcome-message"
          value={agent.welcomeMessage}
          rows={3}
          onFocus={() => onFieldFocus?.("welcome")}
          onChange={(event) => onAgentChange({ welcomeMessage: event.target.value })}
        />
      </SectionCard>

      {isKeypad ? null : (
        <SectionCard
          title="Agent Prompt"
          action={
            <DocFormatsLink
              href={`${AGENT_PROMPTS_DOC_URL}#templates`}
              icon={<FileText size={15} />}
              label="See agent prompt formats"
            />
          }
        >
          <Textarea
            id="agent-prompt-field"
            value={agent.prompt}
            rows={16}
            onFocus={() => onFieldFocus?.("prompt")}
            onChange={(event) => onAgentChange({ prompt: event.target.value })}
          />
        </SectionCard>
      )}
    </div>
  );
}
