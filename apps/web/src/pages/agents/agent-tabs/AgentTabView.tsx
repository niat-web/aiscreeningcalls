import { FileText, MessageSquare } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import type { AgentRecord } from "@/types";

// Public docs page with ready-to-use welcome-message + agent-prompt formats.
// Both "See … formats" buttons open it in a new tab, deep-linking to the
// relevant section on the same Agent Prompts page.
const AGENT_PROMPTS_DOC_URL = "https://veytrix.dpdns.org/documentation/agent-prompts";

interface AgentTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
  // Reports which personalization field the cursor is in, so the right-rail
  // "Variables" palette inserts {tokens} into the field you were last editing.
  onFieldFocus?: (field: "welcome" | "prompt") => void;
}

// Small text + icon link that opens the Agent Prompts docs page in a new tab.
function DocFormatsLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <a
      className="section-card__doc-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {icon}
      <span>{label}</span>
    </a>
  );
}

export default function AgentTabView({ agent, onAgentChange, onFieldFocus }: AgentTabViewProps) {
  const isAnnouncement = agent.conversationEngine === "announcement";

  return (
    <div className="tab-stack">
      <SectionCard
        title={
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            Agent type
            <InfoTooltip text="Real conversation runs a two-way AI interview. Announcement plays the welcome message once and ends the call." />
          </span>
        }
      >
        <Select
          value={isAnnouncement ? "announcement" : "conversation"}
          onChange={(event) =>
            onAgentChange({
              conversationEngine:
                event.target.value === "announcement" ? "announcement" : "pipeline"
            })
          }
        >
          <option value="conversation">Real conversation — two-way AI call</option>
          <option value="announcement">Announcement — AI plays the message, then ends</option>
        </Select>
        {isAnnouncement ? (
          <p style={{ marginTop: 8, fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5 }}>
            This agent only speaks the Welcome Message below, then ends the call. The LLM, Audio
            (STT) and Engine tabs are not used for announcement agents.
          </p>
        ) : null}
      </SectionCard>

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
    </div>
  );
}
