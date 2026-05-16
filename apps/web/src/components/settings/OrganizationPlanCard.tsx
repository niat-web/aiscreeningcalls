import { Card } from "@/components/ui/Card";
import { MinutesAlert } from "@/components/ui/MinutesAlert";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useOrganization } from "@/hooks/useOrganization";

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise",
  custom: "Custom"
};

interface UsageRow {
  label: string;
  used: number;
  limit: number;
  unit?: string;
}

function UsageBar({ label, used, limit, unit }: UsageRow) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const near = pct >= 80;
  const full = pct >= 100;
  return (
    <div className="plan-usage">
      <div className="plan-usage__label">
        <span>{label}</span>
        <span className="plan-usage__count" data-state={full ? "full" : near ? "near" : "ok"}>
          {used.toLocaleString("en-IN")} / {limit.toLocaleString("en-IN")}
          {unit ? ` ${unit}` : ""}
        </span>
      </div>
      <div className="plan-usage__track">
        <div
          className="plan-usage__fill"
          data-state={full ? "full" : near ? "near" : "ok"}
          style={{ width: `${Math.max(pct, used > 0 ? 3 : 0)}%` }}
        />
      </div>
    </div>
  );
}

export function OrganizationPlanCard() {
  const { data: org, isLoading } = useOrganization();

  if (isLoading || !org) {
    return (
      <Card className="form-card">
        <div className="section-title">Plan &amp; Usage</div>
        <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Loading plan…</p>
      </Card>
    );
  }

  return (
    <Card className="form-card">
      <div className="plan-head">
        <div>
          <div className="section-title" style={{ marginBottom: 2 }}>Plan &amp; Usage</div>
          <p className="plan-head__sub">
            Quotas for the <strong>{org.name}</strong> workspace this calendar month.
          </p>
        </div>
        <div className="plan-head__badges">
          <span className="plan-badge">{PLAN_LABELS[org.plan] ?? org.plan}</span>
          <StatusBadge tone={org.status === "active" ? "success" : "danger"}>
            {org.status === "active" ? "Active" : "Suspended"}
          </StatusBadge>
        </div>
      </div>

      <div className="plan-usage-list">
        <UsageBar label="Agents" used={org.usage.agents} limit={org.limits.maxAgents} />
        <UsageBar label="Team seats" used={org.usage.seats} limit={org.limits.maxSeats} />
        <UsageBar
          label="Call minutes this month"
          used={org.usage.monthMinutes}
          limit={org.limits.monthlyMinuteLimit}
          unit="min"
        />
      </div>

      {org.limits.monthlyMinuteLimit > 0 &&
      org.usage.monthMinutes / org.limits.monthlyMinuteLimit >= 0.8 ? (
        <div style={{ marginTop: 14 }}>
          <MinutesAlert
            monthMinutes={org.usage.monthMinutes}
            monthlyMinuteLimit={org.limits.monthlyMinuteLimit}
            plan={org.plan}
          />
        </div>
      ) : null}

      <div className="plan-foot">
        <span>
          Concurrent calls: <strong>{org.limits.maxConcurrentCalls}</strong>
        </span>
        <span>
          Monthly minutes: <strong>{org.limits.monthlyMinuteLimit.toLocaleString("en-IN")}</strong>
        </span>
      </div>
    </Card>
  );
}
