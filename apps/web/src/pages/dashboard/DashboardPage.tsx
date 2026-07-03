import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  Plus,
  Sun,
  Moon,
  BookOpen,
  ChevronsUpDown,
  Settings,
  LogOut,
  ArrowUpRight,
  ArrowDownRight,
  Megaphone,
  Layers,
  Star,
  AudioLines,
  ChevronRight,
  Building2,
  PhoneOff,
  BarChart3,
  Inbox,
  TrendingDown,
} from "lucide-react";
import { MinutesAlert } from "@/components/ui/MinutesAlert";
import { QueryState } from "@/components/ui/QueryState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useDashboard } from "@/hooks/useDashboard";
import { useAnalytics } from "@/hooks/useAnalytics";
import { useWallet } from "@/hooks/useWallet";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformOrganizations } from "@/hooks/usePlatform";
import { useThemeStore } from "@/stores/themeStore";
import { useAuthStore } from "@/stores/authStore";
import { api } from "@/lib/api";

// ── Constants ──────────────────────────────────────────────────────────────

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

// ── Helpers ────────────────────────────────────────────────────────────────

function inr(n: number) {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Top utility bar — Add Funds · notifications · profile. PRESERVED EXACTLY: this
// is the header section and must not be modified, restyled, or repositioned.
// ─────────────────────────────────────────────────────────────────────────────
function DashTopbar({ userName, userEmail, isAdmin }: { userName: string; userEmail: string; isAdmin: boolean }) {
  const navigate = useNavigate();
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggle);
  const initial = (userName || "U").trim().charAt(0).toUpperCase() || "U";

  // Profile dropdown (Settings · Documentation · Theme · Log out).
  const clearSession = useAuthStore((s) => s.clearSession);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileWrapRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!profileWrapRef.current?.contains(e.target as Node)) setProfileOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  async function handleLogout() {
    try {
      await api.post("/auth/logout");
    } catch {
      // ignore transport errors — clear the session locally regardless
    }
    clearSession();
    navigate("/login", { replace: true });
  }

  return (
    <div className="dashx-topbar">
      <button type="button" className="dashx-fundsbtn" onClick={() => navigate("/add-more-funds")}>
        <Plus size={15} /> Add Funds
      </button>
      <button
        type="button"
        className="dashx-iconbtn"
        aria-label="Notifications"
        onClick={() => (isAdmin ? navigate("/platform/responses") : undefined)}
      >
        <Bell size={17} />
        <span className="dashx-iconbtn__dot" aria-hidden="true" />
      </button>
      <div className="help-menu-wrap" ref={profileWrapRef}>
        <button
          type="button"
          className="dashx-account"
          aria-label="Account"
          onClick={() => setProfileOpen((v) => !v)}
        >
          <span className="dashx-account__tile">{initial}</span>
          <span className="dashx-account__email">{userEmail || userName}</span>
          <ChevronsUpDown size={14} className="dashx-account__chevron" />
        </button>
        {profileOpen ? (
          <div className="help-menu help-menu--account" role="menu">
            <button
              type="button"
              onClick={() => {
                setProfileOpen(false);
                navigate("/settings/workspace");
              }}
            >
              <span className="help-menu__ico help-menu__ico--slate"><Settings size={14} /></span>
              Settings
            </button>
            <a href="/documentation" target="_blank" rel="noreferrer" onClick={() => setProfileOpen(false)}>
              <span className="help-menu__ico help-menu__ico--blue"><BookOpen size={14} /></span>
              Documentation
            </a>
            {/* Theme toggle lives in the profile menu, between Documentation and Log out. */}
            <button type="button" onClick={toggleTheme}>
              <span className="help-menu__ico help-menu__ico--amber">
                {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
              </span>
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </button>
            <button
              type="button"
              className="help-menu__danger"
              onClick={() => {
                setProfileOpen(false);
                void handleLogout();
              }}
            >
              <span className="help-menu__ico help-menu__ico--red"><LogOut size={14} /></span>
              Log out
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Redesigned dashboard primitives — flat, sectioned, no floating cards.
// ─────────────────────────────────────────────────────────────────────────────

// Structured panel: a flat bordered surface with a divider header. Not a
// shadowed/rounded floating card — just a calm content zone.
function Panel({
  title,
  sub,
  action,
  flush,
  children,
}: {
  title: string;
  sub?: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="dboard-panel">
      <header className="dboard-panel__head">
        <h2 className="dboard-panel__title">{title}</h2>
        {sub ? <span className="dboard-panel__sub">{sub}</span> : null}
        {action ? <div className="dboard-panel__action">{action}</div> : null}
      </header>
      <div className={`dboard-panel__body${flush ? " dboard-panel__body--flush" : ""}`}>{children}</div>
    </section>
  );
}

function DEmpty({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="dboard-empty">
      <span className="dboard-empty__icon">{icon}</span>
      <div className="dboard-empty__title">{title}</div>
      <p className="dboard-empty__text">{text}</p>
    </div>
  );
}

// KPI trend pill — green/red for percentages, neutral label otherwise.
function StatTrend({ change }: { change?: string }) {
  if (!change) return null;
  if (!change.includes("%")) {
    return <span className="dboard-stat__trend dboard-stat__trend--label">{change}</span>;
  }
  const down = change.trim().startsWith("-");
  return (
    <span className={`dboard-stat__trend dboard-stat__trend--${down ? "down" : "up"}`}>
      {down ? <ArrowDownRight size={13} /> : <ArrowUpRight size={13} />}
      {change}
    </span>
  );
}

// ── Platform overview (super-admin only) ───────────────────────────────────

function PlatformOverview() {
  const navigate = useNavigate();
  const { data: orgs = [], isLoading } = usePlatformOrganizations();

  return (
    <Panel title="Organizations" sub={orgs.length ? `${orgs.length} total` : undefined} flush>
      {isLoading ? (
        <div className="dboard-pad dboard-cell-muted">Loading organizations…</div>
      ) : orgs.length === 0 ? (
        <DEmpty
          icon={<Building2 size={18} />}
          title="No organizations"
          text="Organizations appear here as workspaces are created."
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
                  onClick={() => navigate(`/platform/organizations/${org.id}/overview`)}
                >
                  <td>
                    <span className="orgd-orgcell">
                      <Building2 size={14} />
                      <strong>{org.name}</strong>
                    </span>
                  </td>
                  <td>
                    <span className="plan-badge">{PLAN_LABELS[org.plan] ?? org.plan}</span>
                  </td>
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
    </Panel>
  );
}

function DashSkeleton() {
  return (
    <div className="dboard">
      <div className="dboard-skel" style={{ height: 92 }} />
      <div className="dboard-skel" style={{ height: 44 }} />
      <div className="dboard-workspace">
        <div className="dboard-col">
          <div className="dboard-skel" style={{ height: 248 }} />
          <div className="dboard-skel" style={{ height: 320 }} />
        </div>
        <div className="dboard-col">
          <div className="dboard-skel" style={{ height: 196 }} />
          <div className="dboard-skel" style={{ height: 184 }} />
          <div className="dboard-skel" style={{ height: 184 }} />
        </div>
      </div>
    </div>
  );
}

// ── Main dashboard page ────────────────────────────────────────────────────

export default function DashboardPage() {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useDashboard();
  const { data: currentUser } = useCurrentUser();
  const { data: wallet } = useWallet();

  const now = new Date();
  const [costMonth, setCostMonth] = useState(now.getMonth());
  const [costYear, setCostYear] = useState(now.getFullYear());
  const [chartRange, setChartRange] = useState<"7d" | "30d">("7d");
  const { data: analytics } = useAnalytics(costMonth, costYear);

  // Real call-volume series for the selected range (falls back to the 7-day
  // series if the 30-day data isn't present, e.g. an older cached response).
  const chartSeries =
    chartRange === "30d" ? data?.callVolume30 ?? data?.callVolume ?? [] : data?.callVolume ?? [];
  const chartTotal = chartSeries.reduce((sum, p) => sum + p.value, 0);
  const chartMax = Math.max(...chartSeries.map((e) => e.value), 1);

  // Minutes quota meter.
  const minutesUsed = data?.usage.monthMinutes ?? 0;
  const minutesLimit = data?.limits.monthlyMinuteLimit ?? 0;
  const minutesPct = minutesLimit > 0 ? Math.min(100, Math.round((minutesUsed / minutesLimit) * 100)) : 0;
  const minutesTone = minutesPct >= 100 ? "over" : minutesPct >= 80 ? "warn" : "";

  return (
    <div className="dashx">
      {/* ── Header (PRESERVED EXACTLY) ──────────────────────────────────── */}
      <header className="dashx__header">
        <div className="dashx__heading">
          <h1>Dashboard Insights</h1>
          <p>Here's what's happening across your voice screening today.</p>
        </div>
        <DashTopbar userName={currentUser?.name || ""} userEmail={currentUser?.email || ""} isAdmin={Boolean(currentUser?.isPlatformAdmin)} />
      </header>

      <QueryState
        isLoading={isLoading && !data}
        isError={isError && !data}
        onRetry={() => refetch()}
        loading={<DashSkeleton />}
      >
        {data ? (
          <div className="dboard">
            <MinutesAlert
              monthMinutes={data.usage.monthMinutes}
              monthlyMinuteLimit={data.limits.monthlyMinuteLimit}
              plan={data.plan}
            />

            {/* ── Operational snapshot strip (inline metrics, no cards) ──── */}
            <div className="dboard-stats">
              {(data.stats ?? []).slice(0, 4).map((stat) => (
                <div key={stat.label} className="dboard-stat">
                  <span className="dboard-stat__label">{stat.label}</span>
                  <div className="dboard-stat__row">
                    <span className="dboard-stat__value">{stat.value}</span>
                    <StatTrend change={stat.change} />
                  </div>
                </div>
              ))}
            </div>

            {/* ── Quick actions toolbar ──────────────────────────────────── */}
            <div className="dboard-quickbar">
              <span className="dboard-quickbar__label">Quick actions</span>
              <button type="button" className="dboard-quick" onClick={() => navigate("/campaigns")}>
                <Megaphone size={15} /> New campaign
              </button>
              <button type="button" className="dboard-quick" onClick={() => navigate("/batches")}>
                <Layers size={15} /> Upload batch
              </button>
              <button type="button" className="dboard-quick" onClick={() => navigate("/ratings")}>
                <Star size={15} /> Ratings
              </button>
              <button type="button" className="dboard-quick" onClick={() => navigate("/recordings")}>
                <AudioLines size={15} /> Recordings
              </button>
              {wallet?.ratePerMin != null ? (
                <span
                  className="dboard-quickbar__rate"
                  title="Billed per answered call-minute — you only pay for connected talk time"
                >
                  Pay only for what you use — <strong>₹{wallet.ratePerMin}</strong>
                  <span className="dboard-quickbar__rate-unit">/ minute</span>
                </span>
              ) : null}
            </div>

            {currentUser?.isPlatformAdmin ? <PlatformOverview /> : null}

            {/* ── Split workspace: primary work area + operations rail ───── */}
            <div className="dboard-workspace">
              {/* PRIMARY ───────────────────────────────────────────────── */}
              <div className="dboard-col">
                <Panel
                  title="Call activity"
                  action={
                    <div className="dboard-seg">
                      <button
                        type="button"
                        className={`dboard-seg__btn${chartRange === "7d" ? " dboard-seg__btn--active" : ""}`}
                        onClick={() => setChartRange("7d")}
                      >
                        7 days
                      </button>
                      <button
                        type="button"
                        className={`dboard-seg__btn${chartRange === "30d" ? " dboard-seg__btn--active" : ""}`}
                        onClick={() => setChartRange("30d")}
                      >
                        30 days
                      </button>
                    </div>
                  }
                >
                  {chartSeries.length && chartTotal > 0 ? (
                    <div className="dboard-chart">
                      <div className="dboard-chart__top">
                        <span className="dboard-chart__total">{chartTotal.toLocaleString("en-IN")}</span>
                        <span className="dboard-chart__cap">
                          calls · {chartRange === "30d" ? "last 30 days" : "last 7 days"}
                        </span>
                      </div>
                      <div className={`dboard-chart__bars${chartRange === "30d" ? " dboard-chart__bars--dense" : ""}`}>
                        {chartSeries.map((point, i) => {
                          const peak = point.value === chartMax && chartMax > 0;
                          return (
                            <div className="dboard-chart__col" key={`${point.day}-${i}`}>
                              <div
                                className={`dboard-chart__bar${peak ? " dboard-chart__bar--peak" : ""}`}
                                style={{ height: `${Math.max(3, (point.value / chartMax) * 100)}%` }}
                                title={`${point.day}: ${point.value} call${point.value === 1 ? "" : "s"}`}
                              />
                            </div>
                          );
                        })}
                      </div>
                      <div className="dboard-chart__labels">
                        {chartSeries.map((point, i) => (
                          <span key={`${point.day}-${i}`}>
                            {chartRange === "30d" ? (i % 5 === 0 ? point.day : "") : point.day}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <DEmpty
                      icon={<BarChart3 size={18} />}
                      title="No call activity yet"
                      text="Call volume appears here once calls start flowing through the platform."
                    />
                  )}
                </Panel>

                <Panel
                  title="Recent calls"
                  sub={data.recentCalls?.length ? `${data.recentCalls.length} latest` : undefined}
                  action={
                    data.recentCalls?.length ? (
                      <button type="button" className="dboard-link" onClick={() => navigate("/calls")}>
                        View all
                      </button>
                    ) : null
                  }
                  flush
                >
                  {data.recentCalls?.length ? (
                    <div className="dboard-table">
                      <div className="dboard-thead">
                        <span>Candidate</span>
                        <span className="dboard-hide-narrow">Campaign</span>
                        <span className="dboard-hide-narrow">Duration</span>
                        <span>Status</span>
                        <span>Time</span>
                      </div>
                      {data.recentCalls.map((call) => (
                        <div key={call.id} className="dboard-trow">
                          <span className="dboard-cand">
                            <span className="dboard-avatar">
                              {(call.studentName || "?").trim().charAt(0).toUpperCase()}
                            </span>
                            <span className="dboard-cell-strong">{call.studentName}</span>
                          </span>
                          <span className="dboard-cell-muted dboard-hide-narrow">{call.campaignName}</span>
                          <span className="dboard-cell-num dboard-hide-narrow">{call.duration}</span>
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
                          <span className="dboard-cell-muted">{call.startedAt}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <DEmpty
                      icon={<PhoneOff size={18} />}
                      title="No call logs yet"
                      text="Recent calls appear here after your first screening calls."
                    />
                  )}
                </Panel>
              </div>

              {/* OPERATIONS RAIL ───────────────────────────────────────── */}
              <div className="dboard-col">
                <Panel title="Operational snapshot" sub="This month">
                  <div className="dboard-meter">
                    <div className="dboard-meter__top">
                      <span className="dboard-meter__label">Minutes used</span>
                      <span className="dboard-meter__val">
                        <b>{minutesUsed.toLocaleString("en-IN")}</b> / {minutesLimit.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div className="dboard-track">
                      <div
                        className={`dboard-track__fill${minutesTone ? ` dboard-track__fill--${minutesTone}` : ""}`}
                        style={{ width: `${Math.max(minutesPct, minutesUsed > 0 ? 2 : 0)}%` }}
                      />
                    </div>
                  </div>
                  <div className="dboard-rows">
                    <div className="dboard-statline">
                      <span className="dboard-statline__k">Agents</span>
                      <span className="dboard-statline__v">
                        {data.usage.agents} / {data.limits.maxAgents}
                      </span>
                    </div>
                    <div className="dboard-statline">
                      <span className="dboard-statline__k">Seats</span>
                      <span className="dboard-statline__v">
                        {data.usage.seats} / {data.limits.maxSeats}
                      </span>
                    </div>
                    <div className="dboard-statline">
                      <span className="dboard-statline__k">Concurrent calls</span>
                      <span className="dboard-statline__v">{data.limits.maxConcurrentCalls}</span>
                    </div>
                    <div className="dboard-statline">
                      <span className="dboard-statline__k">Plan</span>
                      <span className="plan-badge">{PLAN_LABELS[data.plan] ?? data.plan}</span>
                    </div>
                  </div>
                </Panel>

                {analytics ? (
                  <Panel
                    title="Cost overview"
                    action={
                      <>
                        <select
                          aria-label="Month"
                          className="dboard-select"
                          value={costMonth}
                          onChange={(e) => setCostMonth(Number(e.target.value))}
                        >
                          {MONTH_NAMES.map((name, i) => (
                            <option key={name} value={i}>{name}</option>
                          ))}
                        </select>
                        <select
                          aria-label="Year"
                          className="dboard-select"
                          value={costYear}
                          onChange={(e) => setCostYear(Number(e.target.value))}
                        >
                          {YEAR_OPTIONS.map((y) => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                        </select>
                      </>
                    }
                  >
                    <div className="dboard-cost__hero">
                      <span className="dboard-cost__big">{inr(analytics.cost.monthCost)}</span>
                      <span className="dboard-cost__sub">spent · {analytics.cost.monthLabel}</span>
                    </div>
                    <div className="dboard-cost__grid">
                      <div className="dboard-cost__cell">
                        <div className="dboard-cost__cell-k">Avg / call</div>
                        <div className="dboard-cost__cell-v">{inr(analytics.cost.costPerCall)}</div>
                      </div>
                      <div className="dboard-cost__cell">
                        <div className="dboard-cost__cell-k">Minutes</div>
                        <div className="dboard-cost__cell-v">
                          {analytics.cost.monthMinutes.toLocaleString("en-IN")}
                        </div>
                      </div>
                    </div>
                    <div className="dboard-chips">
                      <span className="dboard-chip dboard-chip--ok">{analytics.outcomes.completed} completed</span>
                      <span className="dboard-chip dboard-chip--no">{analytics.outcomes.noAnswer} no answer</span>
                      <span className="dboard-chip dboard-chip--fail">{analytics.outcomes.failed} failed</span>
                    </div>
                  </Panel>
                ) : null}

                {analytics ? (
                  <Panel title="Screening pipeline" sub="This month">
                    {(analytics.funnel?.[0]?.count ?? 0) === 0 ? (
                      <DEmpty
                        icon={<TrendingDown size={18} />}
                        title="No calls yet"
                        text="The pipeline fills as calls move through each screening stage."
                      />
                    ) : (
                      <div className="dboard-funnel">
                        {analytics.funnel.map((step, i) => (
                          <div key={step.stage} className="dboard-funnel__row">
                            <div className="dboard-funnel__meta">
                              <span className="dboard-funnel__stage">{step.stage}</span>
                              <strong className="dboard-funnel__count">
                                {step.count.toLocaleString("en-IN")}
                              </strong>
                            </div>
                            <div className="dboard-funnel__track">
                              <div
                                className="dboard-funnel__fill"
                                style={{
                                  width: `${Math.max(step.pct, step.count > 0 ? 3 : 0)}%`,
                                  opacity: Math.max(0.4, 1 - i * 0.18),
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Panel>
                ) : null}

                <Panel
                  title="Active campaigns"
                  sub={data.activeCampaigns?.length ? `${data.activeCampaigns.length} live` : undefined}
                  action={
                    data.activeCampaigns?.length ? (
                      <button type="button" className="dboard-link" onClick={() => navigate("/campaigns")}>
                        Manage all
                      </button>
                    ) : null
                  }
                  flush
                >
                  {data.activeCampaigns?.length ? (
                    <div className="dboard-camps">
                      {data.activeCampaigns.map((campaign) => (
                        <button
                          key={campaign.id}
                          type="button"
                          className="dboard-camp"
                          onClick={() => navigate(`/campaigns/${campaign.id}/overview`)}
                        >
                          <span
                            className={`dboard-camp__dot dboard-camp__dot--${
                              campaign.status === "Running" ? "running" : "paused"
                            }`}
                          />
                          <span className="dboard-camp__info">
                            <span className="dboard-camp__name">{campaign.name}</span>
                            <span className="dboard-camp__agent">Agent · {campaign.agentName}</span>
                          </span>
                          <ChevronRight size={15} className="dboard-camp__chev" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <DEmpty
                      icon={<Inbox size={18} />}
                      title="No campaigns yet"
                      text="Create a campaign to see live activity here."
                    />
                  )}
                </Panel>
              </div>
            </div>
          </div>
        ) : null}
      </QueryState>
    </div>
  );
}
