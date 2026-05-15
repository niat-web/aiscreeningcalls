import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { MetricCard } from "@/components/ui/MetricCard";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useDashboard } from "@/hooks/useDashboard";
import { useAnalytics } from "@/hooks/useAnalytics";

const FUNNEL_COLORS = ["#8b5cf6", "#3b82f6", "#06b6d4", "#10b981"];

function inr(n: number) {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
}

export default function DashboardPage() {
  const { data, isLoading } = useDashboard();
  const { data: analytics } = useAnalytics();

  return (
    <div className="page-stack">
      <PageHeader title="Dashboard" subtitle="Overview of your voice screening activity" />

      {isLoading ? <Card className="form-card">Loading dashboard...</Card> : null}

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
            <div className="section-title">Cost · {analytics.cost.monthLabel}</div>
            <div className="cost-grid">
              <div className="cost-cell cost-cell--primary">
                <div className="cost-cell__value">{inr(analytics.cost.monthCost)}</div>
                <div className="cost-cell__label">Spent this month</div>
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
