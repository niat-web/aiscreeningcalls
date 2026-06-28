import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Toggle } from "@/components/ui/Toggle";
import { Input } from "@/components/ui/Input";
import { Combobox } from "@/components/ui/Combobox";
import { Button } from "@/components/ui/Button";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import { useIntegrations } from "@/hooks/useIntegrations";
import type { AgentRecord } from "@/types";

interface ToolsTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
}

export default function ToolsTabView({ agent, onAgentChange }: ToolsTabViewProps) {
  const { data: calendarAccounts = [] } = useIntegrations("google_calendar");
  const navigate = useNavigate();

  const credentialOptions = useMemo(
    () => [
      { value: "", label: "Use default account" },
      ...calendarAccounts.map((c) => ({
        value: c.id,
        label: c.name,
        hint: c.serviceAccountEmail || undefined
      }))
    ],
    [calendarAccounts]
  );

  const hasAccounts = calendarAccounts.length > 0;

  return (
    <div className="tab-stack">
      <SectionCard title="Google Calendar">
        <div className="inline-control">
          <span>Auto-create a calendar event after the call is rated</span>
          <Toggle
            checked={agent.calendarEnabled}
            onChange={(checked) => onAgentChange({ calendarEnabled: checked })}
            ariaLabel="Enable Google Calendar scheduling"
          />
        </div>
        <p className="helper-text">
          When on, ~30 seconds after a call is rated the agent creates a Google Calendar event with a
          Google Meet link on the host's calendar and invites the candidate — using the date and time
          the candidate confirmed during the call.
        </p>

        {agent.calendarEnabled && (
          <>
            {!hasAccounts && (
              <div
                style={{
                  padding: 12,
                  border: "1px solid var(--card-border)",
                  borderRadius: 8,
                  background: "var(--slate-soft)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  margin: "8px 0 4px"
                }}
              >
                <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                  No Google Calendar accounts connected yet. Add one in Integrations first.
                </span>
                <Button variant="primary" onClick={() => navigate("/integrations")}>
                  Open Integrations
                </Button>
              </div>
            )}

            <label className="field">
              <span>Calendar account {hasAccounts ? `(${calendarAccounts.length} connected)` : ""}</span>
              <Combobox
                value={agent.calendarCredentialId || ""}
                options={credentialOptions}
                searchable
                placeholder="Use default account"
                ariaLabel="Google Calendar account"
                onChange={(next) => onAgentChange({ calendarCredentialId: next })}
                searchAction={{
                  label: "Manage Google Calendar accounts",
                  onClick: () => navigate("/integrations")
                }}
              />
            </label>

            <label className="field">
              <span>Host email (whose calendar the event lands on)</span>
              <Input
                value={agent.calendarHostEmail}
                placeholder="recruiter@nxtwave.in"
                onChange={(event) => onAgentChange({ calendarHostEmail: event.target.value })}
              />
            </label>
            <p className="helper-text">
              The interview event is created on <strong>this person's Google Calendar</strong>, and they
              become the meeting organizer (the candidate is invited with a Meet link). It must be a real
              user in your Google Workspace domain (e.g. @nxtwave.in / @nxtwave.co.in); candidates can be
              any email. Set a <strong>different host email per agent</strong> to book onto different
              recruiters' calendars — one connected service account covers them all. Leave blank and no
              event is created.
            </p>

            <label className="field">
              <span>Event name</span>
              <Input
                value={agent.calendarEventName}
                placeholder="Interview with {name}"
                onChange={(event) => onAgentChange({ calendarEventName: event.target.value })}
              />
            </label>
            <p className="helper-text">
              You can use personalization variables like {"{name}"} or {"{role}"} in the event title.
            </p>

            <label className="field">
              <span>Event duration (minutes)</span>
              <Input
                type="number"
                min={5}
                value={String(agent.calendarEventDurationMinutes)}
                onChange={(event) =>
                  onAgentChange({
                    calendarEventDurationMinutes: Math.max(5, Math.round(Number(event.target.value) || 30))
                  })
                }
              />
            </label>

            <p className="helper-text">
              For this to work, the agent's rating template must include <strong>Available Date</strong> and{" "}
              <strong>Available Time</strong> columns (the built-in "Appointment Confirmation" template has
              them). The agent will confirm a concrete date and time during the call.
            </p>
          </>
        )}
      </SectionCard>
    </div>
  );
}
