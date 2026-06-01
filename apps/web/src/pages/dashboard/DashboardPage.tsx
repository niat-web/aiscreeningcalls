import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  Phone,
  CheckCircle2,
  Clock,
  Calendar,
  BarChart2,
  TrendingDown,
  CreditCard,
  Zap,
  List,
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { MinutesAlert } from "@/components/ui/MinutesAlert";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TopUtilityBar } from "@/components/layout/TopUtilityBar";
import { useDashboard } from "@/hooks/useDashboard";
import { useAnalytics } from "@/hooks/useAnalytics";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformOrganizations } from "@/hooks/usePlatform";

// ── Constants ──────────────────────────────────────────────────────────────

const FUNNEL_COLORS = ["#8b5cf6", "#3b82f6", "#06b6d4", "#10b981"];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = [CURRENT_YEAR - 2, CURRENT_YEAR - 1, CURRENT_YEAR];

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise",
  custom: "Custom",
};

const STAT_CONFIG = [
  { Icon: Phone,        color: "purple", iconBg: "#f5f3ff", iconColor: "#8b5cf6" },
  { Icon: CheckCircle2, color: "blue",   iconBg: "#eff6ff", iconColor: "#3168f4" },
  { Icon: Clock,        color: "cyan",   iconBg: "#ecfeff", iconColor: "#0891b2" },
  { Icon: Calendar,     color: "green",  iconBg: "#f0fdf4", iconColor: "#16a34a" },
];

// ── Helpers ────────────────────────────────────────────────────────────────

function inr(n: number) {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
}

function SectionHead({
  icon,
  iconBg,
  iconColor,
  title,
  right,
}: {
  icon: ReactNode;
  iconBg: string;
  iconColor: string;
  title: string;
  right?: ReactNode;
}) {
  return (
    <div className="dash-head">
      <div className="dash-head__icon" style={{ background: iconBg, color: iconColor }}>
        {icon}
      </div>
      <div className="dash-head__title">{title}</div>
      {right ? <div className="dash-head__right">{right}</div> : null}
    </div>
  );
}

// ── Platform overview (super-admin only) ───────────────────────────────────

function PlatformOverview() {
  const navigate = useNavigate();
  const { data: orgs = [], isLoading } = usePlatformOrganizations();

  return (
    <Card>
      <SectionHead
        icon={<Building2 size={16} />}
        iconBg="#eef2ff"
        iconColor="#4338ca"
        title="Organizations Overview"
      />
      {isLoading ? (
        <div className="orgd-muted">Loading organizations…</div>
      ) : orgs.length === 0 ? (
        <EmptyState
          compact
          title="No organizations"
          description="Organizations appear here as workspaces are created."
        />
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
                  onClick={() =>
                    navigate(`/platform/organizations/${org.id}/overview`)
                  }
                >
                  <td>
                    <span className="orgd-orgcell">
                      <Building2 size={14} />
                      <strong>{org.name}</strong>
                    </span>
                  </td>
                  <td>
                    <span className="plan-badge">
                      {PLAN_LABELS[org.plan] ?? org.plan}
                    </span>
                  </td>
                  <td>
                    <StatusBadge
                      tone={org.status === "suspended" ? "danger" : "success"}
                    >
                      {org.status === "suspended" ? "Suspended" : "Active"}
                    </StatusBadge>
                  </td>
                  <td>
                    {org.usage.agents} / {org.limits.maxAgents}
                  </td>
                  <td>
                    {org.usage.seats} / {org.limits.maxSeats}
                  </td>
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

// ── Main dashboard page ────────────────────────────────────────────────────

export default function DashboardPage() {
  const { data, isLoading } = useDashboard();
  const { data: currentUser } = useCurrentUser();

  const now = new Date();
  const [costMonth, setCostMonth] = useState(now.getMonth());
  const [costYear, setCostYear] = useState(now.getFullYear());
  const { data: analytics } = useAnalytics(costMonth, costYear);

  return (
    <div className="page-stack">

      {/* ── Page header ──────────────────────────────────────────────── */}
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="Dashboard"
          subtitle="Overview of your voice screening activity"
        />
        <TopUtilityBar />
      </div>

      {isLoading ? <Card className="form-card">Loading dashboard…</Card> : null}

      {data ? (
        <MinutesAlert
          monthMinutes={data.usage.monthMinutes}
          monthlyMinuteLimit={data.limits.monthlyMinuteLimit}
          plan={data.plan}
        />
      ) : null}

      {currentUser?.isPlatformAdmin ? <PlatformOverview /> : null}

      {/* ── KPI row ──────────────────────────────────────────────────── */}
      <div className="metrics-grid">
        {(data?.stats ?? []).map((stat, i) => {
          const cfg = STAT_CONFIG[i] ?? STAT_CONFIG[0];
          const { Icon } = cfg;

          return (
            <div
              key={stat.label}
              className={`dash-kpi-card dash-kpi-card--${cfg.color}`}
            >
              <div className="dash-kpi-icon" style={{ background: cfg.iconBg }}>
                <Icon size={20} color={cfg.iconColor} />
              </div>
              <div className="dash-kpi-body">
                <div className="dash-kpi-value">{stat.value}</div>
                <div className="dash-kpi-label">{stat.label}</div>
                {stat.change ? (
                  <div className="dash-kpi-sub">{stat.change}</div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Main two-column layout ───────────────────────────────────── */}
      <div className="dash-cols">

        {/* LEFT — Call Volume + Recent Calls */}
        <div className="dash-col">

          {/* Call Volume chart */}
          <Card>
            <SectionHead
              icon={<BarChart2 size={16} />}
              iconBg="#eff6ff"
              iconColor="#3168f4"
              title="Call Volume"
            />
            {data?.callVolume?.length ? (
              <div className="dash-chart">
                <div className="dash-chart__bars">
                  {data.callVolume.map((point) => {
                    const maxVal = Math.max(
                      ...data.callVolume.map((e) => e.value),
                      1
                    );
                    return (
                      <div
                        key={point.day}
                        className="dash-chart__bar"
                        style={{
                          height: `${Math.max(4, (point.value / maxVal) * 100)}%`,
                        }}
                        title={`${point.day}: ${point.value}`}
                      />
                    );
                  })}
                </div>
                <div className="dash-chart__labels">
                  {data.callVolume.map((point) => (
                    <span key={point.day}>{point.day}</span>
                  ))}
                </div>
              </div>
            ) : (
              <EmptyState
                compact
                title="No call activity yet"
                description="Call volume will appear here once calls start flowing through the platform."
              />
            )}
          </Card>

          {/* Recent calls table */}
          <Card>
            <SectionHead
              icon={<List size={16} />}
              iconBg="#f8fafc"
              iconColor="#64748b"
              title="Recent Calls"
            />
            {data?.recentCalls?.length ? (
              <div>
                <div className="dash-calls-head">
                  <span>Name</span>
                  <span>Campaign</span>
                  <span>Agent</span>
                  <span>Duration</span>
                  <span>Status</span>
                  <span>Time</span>
                </div>
                {data.recentCalls.map((call) => (
                  <div key={call.id} className="dash-calls-row">
                    <span className="dash-calls-row__name">
                      {call.studentName}
                    </span>
                    <span>{call.campaignName}</span>
                    <span>{call.agentName}</span>
                    <span>{call.duration}</span>
                    <span>
                      <StatusBadge
                        tone={
                          call.status === "Completed"
                            ? "success"
                            : call.status === "Failed"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {call.status}
                      </StatusBadge>
                    </span>
                    <span className="dash-calls-row__time">
                      {call.startedAt}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                compact
                title="No call logs yet"
                description="Recent call data will appear here after your first screening calls."
              />
            )}
          </Card>

        </div>

        {/* RIGHT — Funnel + Cost + Active Campaigns */}
        <div className="dash-col">

          {analytics ? (
            <>
              {/* Screening funnel */}
              <Card>
                <SectionHead
                  icon={<TrendingDown size={16} />}
                  iconBg="#f5f3ff"
                  iconColor="#8b5cf6"
                  title="Screening Funnel"
                />
                {(analytics?.funnel?.[0]?.count ?? 0) === 0 ? (
                  <EmptyState
                    compact
                    title="No calls yet"
                    description="The funnel fills as calls move through each stage."
                  />
                ) : (
                  <div className="dash-funnel">
                    {analytics.funnel.map((step, i) => (
                      <div key={step.stage} className="dash-funnel__row">
                        <div
                          className="dash-funnel__step"
                          style={{ background: FUNNEL_COLORS[i] ?? "#6366f1" }}
                        >
                          {i + 1}
                        </div>
                        <div>
                          <div className="dash-funnel__meta">
                            <span className="dash-funnel__stage">
                              {step.stage}
                            </span>
                            <div className="dash-funnel__nums">
                              <span className="dash-funnel__count">
                                {step.count.toLocaleString("en-IN")}
                              </span>
                              <span className="dash-funnel__pct">
                                {step.pct}%
                              </span>
                            </div>
                          </div>
                          <div className="dash-funnel__track">
                            <div
                              className="dash-funnel__fill"
                              style={{
                                width: `${Math.max(
                                  step.pct,
                                  step.count > 0 ? 3 : 0
                                )}%`,
                                background: FUNNEL_COLORS[i] ?? "#6366f1",
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Cost card */}
              <Card>
                <SectionHead
                  icon={<CreditCard size={16} />}
                  iconBg="#0f172a"
                  iconColor="#fff"
                  title={`Cost · ${analytics.cost.monthLabel}`}
                  right={
                    <>
                      <select
                        aria-label="Month"
                        className="cost-period__select"
                        value={costMonth}
                        onChange={(e) => setCostMonth(Number(e.target.value))}
                      >
                        {MONTH_NAMES.map((name, i) => (
                          <option key={name} value={i}>
                            {name}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Year"
                        className="cost-period__select"
                        value={costYear}
                        onChange={(e) => setCostYear(Number(e.target.value))}
                      >
                        {YEAR_OPTIONS.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </>
                  }
                />
                <div className="dash-cost-grid">
                  <div className="dash-cost-cell dash-cost-cell--dark">
                    <div className="dash-cost-cell__val">
                      {inr(analytics.cost.monthCost)}
                    </div>
                    <div className="dash-cost-cell__lbl">Total spent</div>
                  </div>
                  <div className="dash-cost-cell">
                    <div className="dash-cost-cell__val">
                      {inr(analytics.cost.costPerCall)}
                    </div>
                    <div className="dash-cost-cell__lbl">Per call</div>
                  </div>
                  <div className="dash-cost-cell">
                    <div className="dash-cost-cell__val">
                      {analytics.cost.monthCalls.toLocaleString("en-IN")}
                    </div>
                    <div className="dash-cost-cell__lbl">Calls</div>
                  </div>
                  <div className="dash-cost-cell">
                    <div className="dash-cost-cell__val">
                      {analytics.cost.monthMinutes.toLocaleString("en-IN")}
                    </div>
                    <div className="dash-cost-cell__lbl">Minutes</div>
                  </div>
                </div>
                <div className="dash-cost-outcomes">
                  <span>
                    <strong>{analytics.outcomes.completed}</strong> completed
                  </span>
                  <span>
                    <strong>{analytics.outcomes.noAnswer}</strong> no answer
                  </span>
                  <span>
                    <strong>{analytics.outcomes.failed}</strong> failed
                  </span>
                </div>
              </Card>
            </>
          ) : null}

          {/* Active campaigns */}
          <Card>
            <SectionHead
              icon={<Zap size={16} />}
              iconBg="#f0fdf4"
              iconColor="#16a34a"
              title="Active Campaigns"
            />
            {data?.activeCampaigns?.length ? (
              <div>
                {data.activeCampaigns.map((campaign) => (
                  <div key={campaign.id} className="dash-campaign">
                    <div
                      className={`dash-campaign__dot dash-campaign__dot--${
                        campaign.status === "Running" ? "running" : "paused"
                      }`}
                    />
                    <div className="dash-campaign__info">
                      <div className="dash-campaign__name">
                        {campaign.name}
                      </div>
                      <div className="dash-campaign__agent">
                        {campaign.agentName}
                      </div>
                    </div>
                    <StatusBadge
                      tone={
                        campaign.status === "Running" ? "success" : "warning"
                      }
                    >
                      {campaign.status}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                compact
                title="No campaigns yet"
                description="Create a campaign to see live activity here."
              />
            )}
          </Card>

        </div>
      </div>
    </div>
  );
}
