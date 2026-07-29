import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Upload, Rocket, Clock, RotateCcw, PauseCircle, Star, Info } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useAgents } from "@/hooks/useAgents";
import { useNumbers } from "@/hooks/useNumbers";
import { useCreateCampaign } from "@/hooks/useCampaigns";
import { toast } from "@/components/ui/Toast";

export default function CampaignCreatePage() {
  const navigate = useNavigate();
  const { data: agents = [] } = useAgents();
  const { data: numbers = [] } = useNumbers();
  const createCampaign = useCreateCampaign();

  const [name, setName] = useState("");
  // No default agent — the user must explicitly pick one ("Select an agent").
  const [agentId, setAgentId] = useState("");
  const [telephonyProvider, setTelephonyProvider] = useState("plivo");
  const [fromNumberPhone, setFromNumberPhone] = useState(numbers[0]?.phoneNumber ?? "");
  // Optional scheduled start. Held as the raw datetime-local string ("" = none)
  // and converted to ISO only when sending.
  const [scheduledStartAt, setScheduledStartAt] = useState("");

  // Update defaults when data loads
  // Default the from-number to the first available once it loads. The agent is
  // intentionally NOT defaulted — the user picks it from "Select an agent".
  useEffect(() => {
    if (!fromNumberPhone && numbers.length) setFromNumberPhone(numbers[0].phoneNumber);
  }, [numbers, fromNumberPhone]);

  const canSubmit = name.trim() && agentId && telephonyProvider && fromNumberPhone;

  function handleSubmit() {
    if (!canSubmit) {
      toast.error("Please fill in all required fields.");
      return;
    }

    // datetime-local gives a local-time string with no zone; converting via the
    // Date constructor yields the correct absolute ISO instant. Only sent when set.
    const scheduledIso =
      scheduledStartAt && !Number.isNaN(new Date(scheduledStartAt).getTime())
        ? new Date(scheduledStartAt).toISOString()
        : undefined;

    createCampaign.mutate(
      {
        name: name.trim(),
        agentId,
        telephonyProvider,
        fromNumber: fromNumberPhone,
        ...(scheduledIso ? { scheduledStartAt: scheduledIso } : {})
      },
      {
        onSuccess: (campaign) => {
          navigate(`/campaigns/${campaign.id}/overview`);
        },
        onError: () => {
          toast.error("Failed to create campaign.");
        }
      }
    );
  }

  return (
    <div className="page-stack">
      <PageHeader title="Create Campaign" subtitle="Configure a reusable outreach workflow" />
      <Card className="form-card">
        <div className="form-grid form-grid--2">
          <label className="field">
            <span>Campaign Name</span>
            <Input placeholder="Campaign name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <div className="field">
            <span>Select Agent</span>
            <SearchableSelect
              value={agentId}
              onChange={setAgentId}
              options={agents.map((agent) => ({ value: agent.id, label: agent.name }))}
              includeAll={false}
              allLabel={agents.length ? "Select an agent" : "No agents available"}
              placeholder="Search agents…"
              visibleRows={6}
            />
          </div>
          <label className="field">
            <span>Telephony Provider</span>
            <Select value={telephonyProvider} onChange={(e) => setTelephonyProvider(e.target.value)}>
              <option value="plivo">Plivo</option>
            </Select>
          </label>
          <label className="field">
            <span>From Number</span>
            <Select value={fromNumberPhone} onChange={(e) => setFromNumberPhone(e.target.value)}>
              {!numbers.length ? <option>No numbers available</option> : null}
              {numbers.map((number) => (
                <option key={number.id} value={number.phoneNumber}>
                  {number.phoneNumber}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Schedule start (optional)</span>
            <Input
              type="datetime-local"
              value={scheduledStartAt}
              onChange={(e) => setScheduledStartAt(e.target.value)}
            />
            <span style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
              Leave empty to launch manually after saving.
            </span>
          </label>
        </div>
        <div className="actions-inline actions-inline--split">
          <Button onClick={() => navigate("/campaigns")} disabled={createCampaign.isPending}>
            Cancel
          </Button>
          <div className="actions-inline">
            <Button onClick={handleSubmit} disabled={createCampaign.isPending || !canSubmit}>
              Create Draft
            </Button>
            <Button variant="primary" onClick={handleSubmit} disabled={createCampaign.isPending || !canSubmit}>
              {createCampaign.isPending ? "Creating..." : "Save Campaign"}
            </Button>
          </div>
        </div>
      </Card>

      {/* Help / how-it-works — shown so first-time users understand the flow,
          calling hours and retry behaviour before they launch. */}
      <Card className="form-card">
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 30,
              height: 30,
              borderRadius: 8,
              background: "var(--blue-soft, #fff3ea)",
              color: "var(--blue, #f25c05)"
            }}
          >
            <Info size={16} />
          </span>
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>How campaigns work</h3>
            <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
              A quick guide so you know what happens after you save.
            </p>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: 14,
            marginTop: 14
          }}
        >
          <HelpItem
            icon={<Upload size={16} />}
            title="1. Add your contacts"
            text="Saving opens the campaign overview. Upload a CSV with each person's name and phone number — that list is who the campaign calls."
          />
          <HelpItem
            icon={<Rocket size={16} />}
            title="2. Launch to start calling"
            text="Saving only creates a draft — no calls go out yet. Press Launch on the overview to begin. Your selected agent runs the conversation and the From Number is shown as the caller ID."
          />
          <HelpItem
            icon={<Clock size={16} />}
            title="Calling hours (9 AM – 9 PM IST)"
            text="Calls are placed only between 9:00 AM and 9:00 PM IST. If you launch outside these hours, calls wait and start automatically when the window next opens."
          />
          <HelpItem
            icon={<RotateCcw size={16} />}
            title="Automatic retries"
            text="If a call isn't answered (no answer, busy or failed), it's retried automatically — up to 3 times, about 30 minutes apart. Completed calls are never redialed."
          />
          <HelpItem
            icon={<PauseCircle size={16} />}
            title="Pause or resume anytime"
            text="You can pause a running campaign from its overview — dialing stops right away and continues when you start it again."
          />
          <HelpItem
            icon={<Star size={16} />}
            title="Automatic ratings"
            text="After each completed call the transcript is rated automatically and appears in this campaign's Ratings, so you can review how every call went."
          />
        </div>
      </Card>
    </div>
  );
}

function HelpItem({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <span
        style={{
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 30,
          height: 30,
          borderRadius: 8,
          background: "var(--slate-soft, #f1f5f9)",
          color: "var(--text-secondary)"
        }}
      >
        {icon}
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 650, color: "var(--text-primary)" }}>{title}</div>
        <p style={{ margin: "3px 0 0", fontSize: 12.5, lineHeight: 1.5, color: "var(--text-muted)" }}>{text}</p>
      </div>
    </div>
  );
}
