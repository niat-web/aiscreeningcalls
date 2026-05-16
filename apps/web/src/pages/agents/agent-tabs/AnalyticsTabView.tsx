import { Toggle } from "@/components/ui/Toggle";
import { Textarea } from "@/components/ui/Textarea";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import type { AgentRecord } from "@/types";

interface AnalyticsTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
}

export default function AnalyticsTabView({ agent, onAgentChange }: AnalyticsTabViewProps) {
  return (
    <div className="tab-stack">
      <SectionCard title="Call Rating Template">
        <label className="field">
          <span>How calls from this agent are rated</span>
          <Select
            value={agent.ratingTemplate || "screening"}
            onChange={(event) => onAgentChange({ ratingTemplate: event.target.value })}
          >
            <option value="screening">Candidate Screening — skill scores</option>
            <option value="lead_qualification">Lead Qualification — interested? lead quality</option>
            <option value="sales">Sales / Client Interest — conversion likelihood</option>
            <option value="appointment">Appointment Confirmation — confirmed / reschedule</option>
            <option value="feedback">Customer Feedback (CSAT) — sentiment & satisfaction</option>
          </Select>
        </label>
        <p className="helper-text">
          Decides what the post-call rating evaluates and which columns appear on the
          Ratings page for this agent.
        </p>
      </SectionCard>

      <SectionCard title="Post Call Tasks">
        <label className="field">
          <span>Push all execution data to webhook</span>
          <Input
            value={agent.analyticsWebhookUrl}
            placeholder="Your webhook URL"
            onChange={(event) => onAgentChange({ analyticsWebhookUrl: event.target.value })}
          />
        </label>
        <div className="inline-control">
          <span>Summarization</span>
          <Toggle
            checked={agent.summarizationEnabled}
            onChange={(checked) => onAgentChange({ summarizationEnabled: checked })}
            ariaLabel="Enable summarization"
          />
        </div>
      </SectionCard>

      <SectionCard title="Extractions">
        <div className="inline-control">
          <span>Extraction</span>
          <Toggle
            checked={agent.extractionEnabled}
            onChange={(checked) => onAgentChange({ extractionEnabled: checked })}
            ariaLabel="Enable extraction"
          />
        </div>
        <Textarea
          value={agent.extractionPrompt}
          rows={6}
          onChange={(event) => onAgentChange({ extractionPrompt: event.target.value })}
        />
      </SectionCard>

      <SectionCard title="Custom Analytics">
        <Button
          onClick={() =>
            onAgentChange({
              extractionEnabled: true,
              extractionPrompt: agent.extractionPrompt || "Capture the candidate's most relevant technical strengths and risk areas."
            })
          }
        >
          Extract custom analytics
        </Button>
      </SectionCard>
    </div>
  );
}
