import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Building2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { MetricCard } from "@/components/ui/MetricCard";
import { MinutesAlert } from "@/components/ui/MinutesAlert";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TopUtilityBar } from "@/components/layout/TopUtilityBar";
import { useDashboard } from "@/hooks/useDashboard";
import { useAnalytics } from "@/hooks/useAnalytics";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformOrganizations } from "@/hooks/usePlatform";

const FUNNEL_COLORS = ["#8b5cf6", "#3b82f6", "#06b6d4", "#10b981"];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

// Year dropdown spans the current year and the two prior years.
const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = [CURRENT_YEAR - 2, CURRENT_YEAR - 1, CURRENT_YEAR];

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise",
  custom: "Custom"
};

// Super-admin only: a per-organization overview across the whole platform.
function PlatformOverview() {
  const navigate = useNavigate();
  const { data: orgs = [], isLoading } = usePlatformOrganizations();

  return (
    <Card>
      <div className="section-title">Organizations overview</div>
      {isLoading ? (
        <div className="orgd-muted">Loading organizations…</div>
      ) : orgs.length === 0 ? (
        <EmptyState compact title="No organizations" description="Organizations appear here as workspaces are created." />
      ) : (
        <div className="orgd-table-wrap">
          <table className="orgd-table orgd-table--rows">
            <thead>
              <tr>
                <th>Organization</th>
                <th>Plan</th>
                <th>Status</th>
                <th>Agents</th>
                <th>Seats</th>
                <th>Minutes (month)</th>
              </tr>
            </thead>
            <tbody>
              {orgs.map((org) => (
                <tr
                  key={org.id}
                  className="orgd-table__clickable"
                  onClick={() => navigate(`/platform/organizations/${org.id}/overview`)}
                >
                  <td>
                    <span className="orgd-orgcell">
                      <Building2 size={14} />
                      <strong>{org.name}</strong>
                    </span>
                  </td>
                  <td><span className="plan-badge">{PLAN_LABELS[org.plan] ?? org.plan}</span></td>
                  <td>
                    <StatusBadge tone={org.status === "suspended" ? "danger" : "success"}>
                      {org.status === "suspended" ? "Suspended" : "Active"}
                    </StatusBadge>
                  </td>
                  <td>{org.usage.agents} / {org.limits.maxAgents}</td>
                  <td>{org.usage.seats} / {org.limits.maxSeats}</td>
                  <td>
                    {org.usage.monthMinutes.toLocaleString("en-IN")} /{" "}
                    {org.limits.monthlyMinuteLimit.toLocaleString("en-IN")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function inr(n: number) {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
}

export default function DashboardPage() {
  const { data, isLoading } = useDashboard();
  const { data: currentUser } = useCurrentUser();

  // Cost card period — defaults to the current month, changeable via the
  // month/year dropdowns in the card header.
  const now = new Date();
  const [costMonth, setCostMonth] = useState(now.getMonth());
  const [costYear, setCostYear] = useState(now.getFullYear());
  const { data: analytics } = useAnalytics(costMonth, costYear);

  return (
    <div className="page-stack">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title="Dashboard" subtitle="Overview of your voice screening activity" />
        <TopUtilityBar />
      </div>

      {isLoading ? <Card className="form-card">Loading dashboard...</Card> : null}

      {data ? (
        <MinutesAlert
          monthMinutes={data.usage.monthMinutes}
          monthlyMinuteLimit={data.limits.monthlyMinuteLimit}
          plan={data.plan}
        />
      ) : null}

      {currentUser?.isPlatformAdmin ? <PlatformOverview /> : null}

      <div className="metrics-grid">
        {(data?.stats ?? []).map((stat) => (
          <MetricCard key={stat.label} {...stat} />
        ))}
      </div>

      {/* ─── Screening funnel + monthly cost ──────────────────────────── */}
      {analytics ? (
        <div className="two-column-grid">
          <Card>
            <div className="section-title">Screening Funnel</div>
            {analytics.funnel[0].count === 0 ? (
              <EmptyState
                compact
                title="No calls yet"
                description="The funnel fills in as calls move from placed to connected, completed, and rated."
              />
            ) : (
              <div className="funnel">
                {analytics.funnel.map((step, i) => (
                  <div key={step.stage} className="funnel__row">
                    <div className="funnel__label">
                      <span>{step.stage}</span>
                      <span className="funnel__count">{step.count.toLocaleString("en-IN")}</span>
                    </div>
                    <div className="funnel__track">
                      <div
                        className="funnel__fill"
                        style={{
                          width: `${Math.max(step.pct, step.count > 0 ? 4 : 0)}%`,
                          background: FUNNEL_COLORS[i] ?? "#6366f1"
                        }}
                      />
                    </div>
                    <span className="funnel__pct">{step.pct}%</span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <div className="cost-header">
              <div className="section-title cost-header__title">
                Cost · {analytics.cost.monthLabel}
              </div>
              <div className="cost-period">
                <select
                  aria-label="Month"
                  className="cost-period__select"
                  value={costMonth}
                  onChange={(e) => setCostMonth(Number(e.target.value))}
                >
                  {MONTH_NAMES.map((name, i) => (
                    <option key={name} value={i}>{name}</option>
                  ))}
                </select>
                <select
                  aria-label="Year"
                  className="cost-period__select"
                  value={costYear}
                  onChange={(e) => setCostYear(Number(e.target.value))}
                >
                  {YEAR_OPTIONS.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="cost-grid">
              <div className="cost-cell cost-cell--primary">
                <div className="cost-cell__value">{inr(analytics.cost.monthCost)}</div>
                <div className="cost-cell__label">Total spent</div>
              </div>
              <div className="cost-cell">
                <div className="cost-cell__value">{inr(analytics.cost.costPerCall)}</div>
                <div className="cost-cell__label">Per call</div>
              </div>
              <div className="cost-cell">
                <div className="cost-cell__value">{analytics.cost.monthCalls.toLocaleString("en-IN")}</div>
                <div className="cost-cell__label">Calls</div>
              </div>
              <div className="cost-cell">
                <div className="cost-cell__value">{analytics.cost.monthMinutes.toLocaleString("en-IN")}</div>
                <div className="cost-cell__label">Minutes</div>
              </div>
            </div>
            <div className="cost-outcomes">
              <span><strong>{analytics.outcomes.completed}</strong> completed</span>
              <span><strong>{analytics.outcomes.noAnswer}</strong> no answer</span>
              <span><strong>{analytics.outcomes.failed}</strong> failed</span>
            </div>
          </Card>
        </div>
      ) : null}

      <div className="two-column-grid">
        <Card>
          <div className="section-title">Call Volume</div>
          {data?.callVolume?.length ? (
            <div className="chart-placeholder">
              <div className="chart-placeholder__bars">
                {data.callVolume.map((point) => {
                  const maxValue = Math.max(...data.callVolume.map((entry) => entry.value), 1);

                  return <span key={point.day} style={{ height: `${Math.max(12, (point.value / maxValue) * 100)}%` }} />;
                })}
              </div>
              <div className="chart-placeholder__labels">
                {data.callVolume.map((point) => (
                  <span key={point.day}>{point.day}</span>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState
              compact
              title="No call activity yet"
              description="Call volume will appear here once real calls start flowing through the platform."
            />
          )}
        </Card>

        <Card>
          <div className="section-title">Active Campaigns</div>
          {data?.activeCampaigns?.length ? (
            <div className="list-stack">
              {data.activeCampaigns.map((campaign) => (
                <div key={campaign.id} className="list-row">
                  <div>
                    <strong>{campaign.name}</strong>
                    <p>{campaign.agentName}</p>
                  </div>
                  <StatusBadge tone={campaign.status === "Running" ? "info" : "warning"}>{campaign.status}</StatusBadge>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState compact title="No campaigns yet" description="Create a campaign to see live activity here." />
          )}
        </Card>
      </div>

      <Card>
        <div className="section-title">Recent Calls</div>
        {data?.recentCalls?.length ? (
          <div className="data-table">
            <div className="data-table__head">
              <span>Student</span>
              <span>Campaign</span>
              <span>Agent</span>
              <span>Duration</span>
              <span>Status</span>
              <span>Time</span>
            </div>
            {data.recentCalls.map((call) => (
              <div key={call.id} className="data-table__row">
                <span>{call.studentName}</span>
                <span>{call.campaignName}</span>
                <span>{call.agentName}</span>
                <span>{call.duration}</span>
                <span>
                  <StatusBadge tone={call.status === "Completed" ? "success" : call.status === "Failed" ? "danger" : "warning"}>
                    {call.status}
                  </StatusBadge>
                </span>
                <span>{call.startedAt}</span>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState compact title="No call logs yet" description="Recent call data will appear here after your first screening calls." />
        )}
      </Card>
    </div>
  );
}
