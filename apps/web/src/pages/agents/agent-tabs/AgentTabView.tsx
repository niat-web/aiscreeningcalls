import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import type { AgentRecord } from "@/types";

interface AgentTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
  onAiEdit: () => void;
}

export default function AgentTabView({ agent, onAgentChange, onAiEdit }: AgentTabViewProps) {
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

      <SectionCard title="Agent Welcome Message" description="You can define variables using {variable_name}.">
        <Textarea
          id="agent-welcome-message"
          value={agent.welcomeMessage}
          rows={3}
          onChange={(event) => onAgentChange({ welcomeMessage: event.target.value })}
        />
      </SectionCard>

      <SectionCard title="Agent Prompt" action={<Button onClick={onAiEdit}>AI Edit</Button>}>
        <Textarea
          id="agent-prompt-field"
          value={agent.prompt}
          rows={16}
          onChange={(event) => onAgentChange({ prompt: event.target.value })}
        />
      </SectionCard>
    </div>
  );
}
