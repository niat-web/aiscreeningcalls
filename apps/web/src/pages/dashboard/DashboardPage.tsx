import { useEffect, useRef, useState, type ReactNode } from "react";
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
  ChevronRight,
  Bell,
  Plus,
  Sun,
  Moon,
  BookOpen,
  ChevronsUpDown,
  ArrowUpRight,
  ArrowDownRight,
  PhoneOff,
  Inbox,
  Settings,
  LogOut,
} from "lucide-react";
import { MinutesAlert } from "@/components/ui/MinutesAlert";
import { QueryState } from "@/components/ui/QueryState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useDashboard } from "@/hooks/useDashboard";
import { useAnalytics } from "@/hooks/useAnalytics";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformOrganizations } from "@/hooks/usePlatform";
import { useThemeStore } from "@/stores/themeStore";
import { useAuthStore } from "@/stores/authStore";
import { api } from "@/lib/api";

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

// Icon + tint per KPI card (mirrors the reference layout). The 2nd card is
// visually "featured" with a colored ring.
const STAT_CONFIG = [
  { Icon: Phone,        iconBg: "#eff6ff", iconColor: "#3168f4", featured: false },
  { Icon: CheckCircle2, iconBg: "#fdf2f8", iconColor: "#db2777", featured: true },
  { Icon: Clock,        iconBg: "#f1f5f9", iconColor: "#64748b", featured: false },
  { Icon: Calendar,     iconBg: "#eff6ff", iconColor: "#3168f4", featured: false },
];

// ── Helpers ────────────────────────────────────────────────────────────────

function inr(n: number) {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
}

// Top utility bar — Add Funds · notifications · profile (no search / nav).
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
          <div className="help-menu" role="menu">
            <button
              type="button"
              onClick={() => {
                setProfileOpen(false);
                navigate("/settings/workspace");
              }}
            >
              <Settings size={15} /> Settings
            </button>
            <a href="/documentation" target="_blank" rel="noreferrer" onClick={() => setProfileOpen(false)}>
              <BookOpen size={15} /> Documentation
            </a>
            {/* Theme toggle lives in the profile menu, between Documentation and Log out. */}
            <button type="button" onClick={toggleTheme}>
              {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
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
              <LogOut size={15} /> Log out
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Card with a consistent header (icon · title · optional action).
function DashCard({
  title,
  icon,
  iconBg,
  iconColor,
  action,
  children,
}: {
  title: string;
  icon: ReactNode;
  iconBg: string;
  iconColor: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="dashx-card">
      <header className="dashx-card__head">
        <span className="dashx-card__icon" style={{ background: iconBg, color: iconColor }}>
          {icon}
        </span>
        <h2 className="dashx-card__title">{title}</h2>
        {action ? <div className="dashx-card__action">{action}</div> : null}
      </header>
      <div className="dashx-card__body">{children}</div>
    </section>
  );
}

function DashEmpty({ icon, title, description }: { icon: ReactNode; title: string; description: string }) {
  return (
    <div className="dashx-empty">
      <span className="dashx-empty__icon">{icon}</span>
      <div className="dashx-empty__title">{title}</div>
      <p className="dashx-empty__text">{description}</p>
    </div>
  );
}

// ── Platform overview (super-admin only) ───────────────────────────────────

function PlatformOverview() {
  const navigate = useNavigate();
  const { data: orgs = [], isLoading } = usePlatformOrganizations();

  return (
    <DashCard title="Organizations Overview" icon={<Building2 size={15} />} iconBg="#eef2ff" iconColor="#4338ca">
      {isLoading ? (
        <div className="orgd-muted">Loading organizations…</div>
      ) : orgs.length === 0 ? (
        <DashEmpty
          icon={<Building2 size={20} />}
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
    </DashCard>
  );
}

function DashSkeleton() {
  return (
    <>
      <div className="dashx-kpis">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="dashx-card dashx-card--skel" style={{ height: 104 }} />
        ))}
      </div>
      <div className="dashx-main">
        <div className="dashx-main__col">
          <div className="dashx-card dashx-card--skel" style={{ height: 260 }} />
          <div className="dashx-card dashx-card--skel" style={{ height: 260 }} />
        </div>
        <div className="dashx-main__col">
          <div className="dashx-card dashx-card--skel" style={{ height: 220 }} />
          <div className="dashx-card dashx-card--skel" style={{ height: 220 }} />
        </div>
      </div>
    </>
  );
}

// ── Main dashboard page ────────────────────────────────────────────────────

export default function DashboardPage() {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch } = useDashboard();
  const { data: currentUser } = useCurrentUser();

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

  return (
    <div className="dashx">
      {/* ── Header: greeting (left) + actions (right) on one row ─────── */}
      <header className="dashx__header">
        <div className="dashx__heading">
          <h1>Dashboard Insights</h1>
          <p>Here's what's happening across your voice screening today.</p>
        </div>
        <DashTopbar userName={currentUser?.name || ""} userEmail={currentUser?.email || ""} isAdmin={Boolean(currentUser?.isPlatformAdmin)} />
      </header>

      {/* Loading / error / content switch — shows a retry card instead of a
          silently empty dashboard when the overview fetch fails. */}
      <QueryState
        isLoading={isLoading && !data}
        isError={isError && !data}
        onRetry={() => refetch()}
        loading={<DashSkeleton />}
      >
      {data ? (
        <MinutesAlert
          monthMinutes={data.usage.monthMinutes}
          monthlyMinuteLimit={data.limits.monthlyMinuteLimit}
          plan={data.plan}
        />
      ) : null}

      {/* ── KPI stat cards ───────────────────────────────────────────── */}
      {data ? (
        <div className="dashx-kpis">
          {(data.stats ?? []).map((stat, i) => {
            const cfg = STAT_CONFIG[i] ?? STAT_CONFIG[0];
            const { Icon } = cfg;
            const change = stat.change;
            const isPct = typeof change === "string" && change.includes("%");
            const down = isPct && change.includes("-");
            return (
              <div key={stat.label} className="dashx-kpi">
                <div className="dashx-kpi__top">
                  <span className="dashx-kpi__icon" style={{ background: cfg.iconBg, color: cfg.iconColor }}>
                    <Icon size={17} />
                  </span>
                  {change ? (
                    isPct ? (
                      <span className={`dashx-kpi__trend dashx-kpi__trend--${down ? "down" : "up"}`}>
                        {down ? <ArrowDownRight size={13} /> : <ArrowUpRight size={13} />}
                        {change}
                      </span>
                    ) : (
                      <span className="dashx-kpi__trend dashx-kpi__trend--label">{change}</span>
                    )
                  ) : null}
                </div>
                <div className="dashx-kpi__meta">
                  <span className="dashx-kpi__label">{stat.label}</span>
                  <span className="dashx-kpi__value">{stat.value}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {currentUser?.isPlatformAdmin ? <PlatformOverview /> : null}

      {/* ── Two-column body ──────────────────────────────────────────── */}
      {data ? (
        <div className="dashx-main">
          {/* LEFT — Call Volume + Recent Call Log */}
          <div className="dashx-main__col">
            <DashCard
              title={chartRange === "30d" ? "Call Volume · 30 days" : "Weekly Call Volume"}
              icon={<BarChart2 size={14} />}
              iconBg="#eff6ff"
              iconColor="#3168f4"
              action={
                <div className="dashx-seg">
                  <button
                    type="button"
                    className={`dashx-seg__btn${chartRange === "7d" ? " dashx-seg__btn--active" : ""}`}
                    onClick={() => setChartRange("7d")}
                  >
                    7 Days
                  </button>
                  <button
                    type="button"
                    className={`dashx-seg__btn${chartRange === "30d" ? " dashx-seg__btn--active" : ""}`}
                    onClick={() => setChartRange("30d")}
                  >
                    30 Days
                  </button>
                </div>
              }
            >
              {chartSeries.length && chartTotal > 0 ? (
                <div className="dashx-chart">
                  <div className="dashx-chart__total">
                    {chartTotal.toLocaleString("en-IN")}
                    <small>calls · {chartRange === "30d" ? "last 30 days" : "this week"}</small>
                  </div>
                  <div
                    className={`dashx-chart__bars${chartRange === "30d" ? " dashx-chart__bars--dense" : ""}`}
                  >
                    {chartSeries.map((point, i) => {
                      const peak = point.value === chartMax && chartMax > 0;
                      return (
                        <div className="dashx-chart__col" key={`${point.day}-${i}`}>
                          {chartRange === "7d" ? (
                            <span className="dashx-chart__val">{point.value}</span>
                          ) : null}
                          <div
                            className={`dashx-chart__bar${peak ? " dashx-chart__bar--peak" : ""}`}
                            style={{ height: `${Math.max(4, (point.value / chartMax) * 88)}%` }}
                            title={`${point.day}: ${point.value} call${point.value === 1 ? "" : "s"}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="dashx-chart__labels">
                    {chartSeries.map((point, i) => (
                      <span key={`${point.day}-${i}`}>
                        {chartRange === "30d" ? (i % 5 === 0 ? point.day : "") : point.day}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <DashEmpty
                  icon={<BarChart2 size={20} />}
                  title="No call activity yet"
                  description="Call volume appears here once calls start flowing through the platform."
                />
              )}
            </DashCard>

            <DashCard
              title="Recent Call Log"
              icon={<List size={14} />}
              iconBg="#f1f5f9"
              iconColor="#475569"
              action={
                data.recentCalls?.length ? (
                  <button type="button" className="dashx-link" onClick={() => navigate("/calls")}>
                    View All
                  </button>
                ) : null
              }
            >
              {data.recentCalls?.length ? (
                <div className="dashx-rtable">
                  <div className="dashx-rtable__head">
                    <span>Student / Candidate</span>
                    <span>Campaign</span>
                    <span>Duration</span>
                    <span>Status</span>
                    <span>Time</span>
                  </div>
                  {data.recentCalls.map((call) => (
                    <div key={call.id} className="dashx-rtable__row">
                      <span className="dashx-rtable__cand">
                        <span className="dashx-rtable__avatar">
                          {(call.studentName || "?").trim().charAt(0).toUpperCase()}
                        </span>
                        <span className="dashx-rtable__name">{call.studentName}</span>
                      </span>
                      <span className="dashx-rtable__camp">{call.campaignName}</span>
                      <span className="dashx-rtable__dur">{call.duration}</span>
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
                      <span className="dashx-rtable__time">{call.startedAt}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <DashEmpty
                  icon={<PhoneOff size={20} />}
                  title="No call logs yet"
                  description="Recent calls appear here after your first screening calls."
                />
              )}
            </DashCard>
          </div>

          {/* RIGHT — Cost + Funnel + Campaigns */}
          <div className="dashx-main__col">
            {analytics ? (
              <DashCard
                title="Cost Overview"
                icon={<CreditCard size={14} />}
                iconBg="#0f172a"
                iconColor="#ffffff"
                action={
                  <>
                    <select
                      aria-label="Month"
                      className="dashx-select"
                      value={costMonth}
                      onChange={(e) => setCostMonth(Number(e.target.value))}
                    >
                      {MONTH_NAMES.map((name, i) => (
                        <option key={name} value={i}>{name}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Year"
                      className="dashx-select"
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
                <div className="dashx-cost__total">
                  <div className="dashx-cost__total-lbl">Total Spent</div>
                  <div className="dashx-cost__total-val">{inr(analytics.cost.monthCost)}</div>
                </div>
                <div className="dashx-cost__boxes">
                  <div className="dashx-cost__box">
                    <div className="dashx-cost__box-lbl">Avg. Cost/Call</div>
                    <div className="dashx-cost__box-val">{inr(analytics.cost.costPerCall)}</div>
                  </div>
                  <div className="dashx-cost__box">
                    <div className="dashx-cost__box-lbl">Total Minutes</div>
                    <div className="dashx-cost__box-val">
                      {analytics.cost.monthMinutes.toLocaleString("en-IN")}
                    </div>
                  </div>
                </div>
                <div className="dashx-cost__chips">
                  <span className="dashx-cost__chip dashx-cost__chip--ok">
                    {analytics.outcomes.completed} Completed
                  </span>
                  <span className="dashx-cost__chip dashx-cost__chip--no">
                    {analytics.outcomes.noAnswer} No Answer
                  </span>
                  <span className="dashx-cost__chip dashx-cost__chip--fail">
                    {analytics.outcomes.failed} Failed
                  </span>
                </div>
              </DashCard>
            ) : null}

            {analytics ? (
              <DashCard title="Screening Funnel" icon={<TrendingDown size={14} />} iconBg="#f5f3ff" iconColor="#8b5cf6">
                {(analytics.funnel?.[0]?.count ?? 0) === 0 ? (
                  <DashEmpty
                    icon={<TrendingDown size={20} />}
                    title="No calls yet"
                    description="The funnel fills as calls move through each stage."
                  />
                ) : (
                  <div className="dashx-funnel">
                    {analytics.funnel.map((step, i) => (
                      <div key={step.stage} className="dashx-funnel__row">
                        <div className="dashx-funnel__meta">
                          <span className="dashx-funnel__stage">{step.stage}</span>
                          <strong className="dashx-funnel__count">
                            {step.count.toLocaleString("en-IN")}
                          </strong>
                        </div>
                        <div className="dashx-funnel__track">
                          <div
                            className="dashx-funnel__fill"
                            style={{
                              width: `${Math.max(step.pct, step.count > 0 ? 3 : 0)}%`,
                              background: FUNNEL_COLORS[i] ?? "#6366f1",
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </DashCard>
            ) : null}

            <DashCard title="Active Campaigns" icon={<Zap size={14} />} iconBg="#f0fdf4" iconColor="#16a34a">
              {data.activeCampaigns?.length ? (
                <>
                  <div className="dashx-camps">
                    {data.activeCampaigns.map((campaign) => (
                      <button
                        key={campaign.id}
                        type="button"
                        className="dashx-camp"
                        onClick={() => navigate(`/campaigns/${campaign.id}/overview`)}
                      >
                        <span
                          className={`dashx-camp__dot dashx-camp__dot--${
                            campaign.status === "Running" ? "running" : "paused"
                          }`}
                        />
                        <span className="dashx-camp__info">
                          <span className="dashx-camp__name">{campaign.name}</span>
                          <span className="dashx-camp__agent">Agent: {campaign.agentName}</span>
                        </span>
                        <ChevronRight size={16} className="dashx-camp__chev" />
                      </button>
                    ))}
                  </div>
                  <button type="button" className="dashx-manageall" onClick={() => navigate("/campaigns")}>
                    Manage All
                  </button>
                </>
              ) : (
                <DashEmpty
                  icon={<Inbox size={20} />}
                  title="No campaigns yet"
                  description="Create a campaign to see live activity here."
                />
              )}
            </DashCard>
          </div>
        </div>
      ) : null}
      </QueryState>
    </div>
  );
}
