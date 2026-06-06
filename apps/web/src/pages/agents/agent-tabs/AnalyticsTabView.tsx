import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Toggle } from "@/components/ui/Toggle";
import { Textarea } from "@/components/ui/Textarea";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Combobox } from "@/components/ui/Combobox";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import { useRatingTemplates } from "@/hooks/useRatingTemplates";
import type { AgentRecord } from "@/types";

interface AnalyticsTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
}

// Truncate the secondary description so the dropdown row stays one line.
// The full label is shown on hover via the Combobox's option title (rendered
// by the browser's default tooltip behaviour on focus).
const DESCRIPTION_CHAR_LIMIT = 55;

function truncate(text: string, limit: number): string {
  const clean = text.trim();
  if (clean.length <= limit) return clean;
  const sliced = clean.slice(0, limit);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > limit * 0.6 ? sliced.slice(0, lastSpace) : sliced).trimEnd()}...`;
}

export default function AnalyticsTabView({ agent, onAgentChange }: AnalyticsTabViewProps) {
  const { data: templates = [] } = useRatingTemplates();
  const navigate = useNavigate();

  // Build Combobox options: name → main label, truncated description → hint.
  // The Combobox already supports:
  //   - search input inside the dropdown (searchable=true below)
  //   - scrolling when the list exceeds the popover max-height (~6 rows)
  //   - keyboard navigation + click-to-select
  const templateOptions = useMemo(() => {
    const list = templates.map((tpl) => ({
      value: tpl.slug,
      label: tpl.name,
      hint: tpl.description ? truncate(tpl.description, DESCRIPTION_CHAR_LIMIT) : undefined
    }));
    // Neutral default first: no rubric is pre-applied — the recruiter explicitly
    // opts in. An empty value persists as "no template chosen" (the post-call
    // rater falls back to the screening rubric at rate time).
    return [{ value: "", label: "Select any template" }, ...list];
  }, [templates]);

  // Announcement agents play a one-way message and hang up — there's no
  // candidate response to rate. Hide the rating template field entirely
  // so the recruiter isn't asked to pick something that won't ever run.
  const isAnnouncement = agent.conversationEngine === "announcement";

  return (
    <div className="tab-stack">
      {!isAnnouncement ? (
        <SectionCard title="Call Rating Template">
          <label className="field">
            <span>How calls from this agent are rated</span>
            <Combobox
              value={agent.ratingTemplate || ""}
              options={templateOptions}
              searchable
              placeholder="Select any template"
              ariaLabel="Rating template"
              onChange={(next) => onAgentChange({ ratingTemplate: next })}
              searchAction={{
                label: "Create a new template",
                onClick: () => navigate("/templates")
              }}
            />
          </label>
          <p className="helper-text">
            Decides what the post-call rating evaluates and which columns appear on the
            Ratings page for this agent. Manage templates in the sidebar under Templates.
          </p>
        </SectionCard>
      ) : (
        <SectionCard title="Call Rating Template">
          <p className="helper-text" style={{ margin: 0 }}>
            Ratings aren't applicable for announcement agents — these calls play a
            one-way message and hang up, so there's nothing to grade. Switch the
            engine to a conversational mode if you want post-call ratings.
          </p>
        </SectionCard>
      )}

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
