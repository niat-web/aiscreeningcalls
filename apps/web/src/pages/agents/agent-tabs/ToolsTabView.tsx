import { useMemo, useState, useEffect, useRef, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Info } from "lucide-react";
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

/**
 * Small info icon that reveals help text on hover AND on click (click keeps it
 * open until you click outside / press Escape — useful on touch). Keeps section
 * headers clean instead of always showing long descriptions.
 */
function InfoTip({ label = "More info", children }: { label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <span
      className="infotip"
      ref={ref}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="infotip__btn"
        aria-label={label}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault();
          setOpen((v) => !v);
        }}
      >
        <Info size={14} />
      </button>
      {open && (
        <span className="infotip__pop" role="tooltip">
          {children}
        </span>
      )}
    </span>
  );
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
      <SectionCard
        title={
          <span className="section-title-with-info">
            Google Calendar
            <InfoTip label="How Google Calendar scheduling works">
              When on, ~30 seconds after a call is rated the agent creates a Google Calendar event with
              a Google Meet link on the host's calendar and invites the candidate — using the date and
              time the candidate confirmed during the call.
            </InfoTip>
          </span>
        }
      >
        <div className="inline-control">
          <span>Auto-create a calendar event after the call is rated</span>
          <Toggle
            checked={agent.calendarEnabled}
            onChange={(checked) => onAgentChange({ calendarEnabled: checked })}
            ariaLabel="Enable Google Calendar scheduling"
          />
        </div>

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
