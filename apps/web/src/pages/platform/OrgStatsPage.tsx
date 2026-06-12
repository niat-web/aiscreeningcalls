import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { ArrowLeft, Building2, ChevronRight, Download, Search, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useOrgStats, type OrgStatsRow } from "@/hooks/usePlatform";

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise",
  custom: "Custom"
};

const RANGE_OPTIONS = [
  { value: "this_month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "last_6_months", label: "Last 6 months" },
  { value: "all_time", label: "All time" },
  { value: "custom", label: "Custom range" }
];
const RANGE_LABELS: Record<string, string> = Object.fromEntries(
  RANGE_OPTIONS.map((o) => [o.value, o.label])
);

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

// "1h 23m 5s" / "12m 5s" / "44s" — collapses leading zero units.
function fmtDuration(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return "0s";
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (s || parts.length === 0) parts.push(`${s}s`);
  return parts.join(" ");
}

function todayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function monthStartYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

// Usage gauge cell (lifted from PlatformPage) — used/limit with color state.
function UsageCell({ used, limit, unit }: { used: number; limit: number; unit?: string }) {
  const pct = limit > 0 ? Math.round((used / limit) * 100) : 0;
  const state = pct >= 100 ? "full" : pct >= 80 ? "near" : "ok";
  return (
    <span className="plat-cell-usage" data-state={state}>
      <strong>{used.toLocaleString("en-IN")}</strong>
      <span className="plat-cell-usage__sep">/</span>
      <span>
        {limit.toLocaleString("en-IN")}
        {unit ? ` ${unit}` : ""}
      </span>
    </span>
  );
}

export default function OrgStatsPage() {
  const navigate = useNavigate();
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();

  const [range, setRange] = useState("this_month");
  const [customStart, setCustomStart] = useState(monthStartYmd());
  const [customEnd, setCustomEnd] = useState(todayYmd());
  const [search, setSearch] = useState("");

  const isCustom = range === "custom";
  const { data: rows = [], isLoading } = useOrgStats(
    range,
    isCustom ? customStart : undefined,
    isCustom ? customEnd : undefined
  );

  // Super-admins only.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const hay = `${r.name} ${r.slug} ${r.primaryAdmin?.name ?? ""} ${r.primaryAdmin?.email ?? ""}`.toLowerCase();
      return hay.includes(q);
    });
  }, [rows, search]);

  // Platform-wide totals over the filtered rows (executive summary strip).
  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => {
        acc.amountPaid += r.revenue.amountPaid;
        acc.amountUsed += r.revenue.amountUsed;
        acc.calls += r.calls.total;
        acc.success += r.calls.success;
        acc.durationSeconds += r.calls.durationSeconds;
        return acc;
      },
      { amountPaid: 0, amountUsed: 0, calls: 0, success: 0, durationSeconds: 0 }
    );
  }, [filtered]);
  const overallCompletion = totals.calls > 0 ? Math.round((totals.success / totals.calls) * 100) : 0;

  function handleExportCsv() {
    if (filtered.length === 0) return;
    const headers = [
      "Organization",
      "Primary admin",
      "Plan",
      "Status",
      "Paid",
      "Amount Paid (INR)",
      "Amount Used (INR)",
      "Agents used",
      "Agents limit",
      "Seats used",
      "Seats limit",
      "Minutes (month)",
      "Minutes limit",
      "Concurrent limit",
      "One-way agents",
      "Two-way agents",
      "Total Calls",
      "Calls Success",
      "Calls Failed",
      "Calls Pending",
      "Total Call Duration",
      "Mins Duration",
      "Avg Call Duration",
      "Completion Rate (%)",
      "Ratings Generated",
      "Created"
    ];
    const grid: string[][] = [headers];
    for (const r of filtered) {
      grid.push([
        r.name,
        r.primaryAdmin ? `${r.primaryAdmin.name} <${r.primaryAdmin.email}>` : "",
        PLAN_LABELS[r.plan] ?? r.plan,
        r.status === "suspended" ? "Suspended" : "Active",
        r.revenuePaid ? "Paid" : "Unpaid",
        String(Math.round(r.revenue.amountPaid)),
        String(Math.round(r.revenue.amountUsed)),
        String(r.usage.agents),
        String(r.limits.maxAgents),
        String(r.usage.seats),
        String(r.limits.maxSeats),
        String(r.usage.monthMinutes),
        String(r.limits.monthlyMinuteLimit),
        String(r.limits.maxConcurrentCalls),
        String(r.agentTypes.oneWay),
        String(r.agentTypes.twoWay),
        String(r.calls.total),
        String(r.calls.success),
        String(r.calls.failed),
        String(r.calls.pending),
        fmtDuration(r.calls.durationSeconds),
        String(r.calls.billedMinutes),
        fmtDuration(r.calls.avgCallDurationSeconds),
        String(r.calls.completionRate),
        String(r.ratingsGenerated),
        new Date(r.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })
      ]);
    }
    const csv = grid
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `org-stats-${range}-${todayYmd()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="page-stack page-compact org-stats-page">
      <Link to="/platform" className="back-link">
        <ArrowLeft size={15} />
        <span>Back to Platform</span>
      </Link>

      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="Org Stats"
          subtitle={`Cross-org executive report · ${RANGE_LABELS[range]} · ${filtered.length} organization${filtered.length === 1 ? "" : "s"}`}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="plat-superadmin-tag">
            <ShieldCheck size={13} />
            <span>Super-admin</span>
          </span>
          <button
            type="button"
            className="app-button app-button--secondary"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <Download size={14} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Executive summary strip — platform totals for the selected range. */}
      <div className="ch-stats">
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Building2 size={16} /></div>
          <div><div className="ch-stat__value">{filtered.length}</div><div className="ch-stat__label">Organizations</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><Building2 size={16} /></div>
          <div><div className="ch-stat__value">{inr(totals.amountPaid)}</div><div className="ch-stat__label">Total billed (paid)</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><Building2 size={16} /></div>
          <div><div className="ch-stat__value">{inr(totals.amountUsed)}</div><div className="ch-stat__label">Spend used (range)</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Building2 size={16} /></div>
          <div><div className="ch-stat__value">{totals.calls.toLocaleString("en-IN")}</div><div className="ch-stat__label">Total calls · {overallCompletion}% done</div></div>
        </div>
      </div>

      {/* Toolbar: time-range (+ custom dates) on the left, search on the right. */}
      <div className="ch-filters" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flexShrink: 0 }}>
          <SearchableSelect
            value={range}
            onChange={setRange}
            options={RANGE_OPTIONS}
            includeAll={false}
            allLabel="Select range"
            placeholder="Search ranges…"
            visibleRows={5}
            width={180}
          />
        </div>
        {isCustom ? (
          <>
            <Input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              style={{ width: 150, flexShrink: 0 }}
              aria-label="Start date"
            />
            <Input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              style={{ width: 150, flexShrink: 0 }}
              aria-label="End date"
            />
          </>
        ) : null}
        <div style={{ position: "relative", flex: 1, minWidth: 220 }}>
          <Search size={15} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#9ca3af", pointerEvents: "none" }} />
          <Input
            placeholder="Search organizations…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 32 }}
            aria-label="Search organizations"
          />
        </div>
      </div>

      {isLoading ? <Card className="form-card">Loading organization stats…</Card> : null}

      {!isLoading && filtered.length === 0 ? (
        <Card className="form-card" style={{ textAlign: "center", padding: "40px 20px", color: "var(--text-muted)" }}>
          {rows.length === 0 ? "No organizations on the platform yet." : `No organizations match "${search}".`}
        </Card>
      ) : null}

      {!isLoading && filtered.length > 0 ? (
        <Card className="form-card plat-table-card">
          <div className="data-table data-table--org-stats">
            <div className="data-table__head">
              <span>Organization</span>
              <span>Plan</span>
              <span>Status</span>
              <span>Paid?</span>
              <span>Amount Paid</span>
              <span>Amount Used</span>
              <span>Agents</span>
              <span>Seats</span>
              <span>Minutes (month)</span>
              <span>Concurrent</span>
              <span>One-way agents</span>
              <span>Two-way agents</span>
              <span>Total Calls</span>
              <span>Success</span>
              <span>Failed</span>
              <span>Pending</span>
              <span>Total Duration</span>
              <span>Mins Duration</span>
              <span>Avg Duration</span>
              <span>Completion</span>
              <span>Ratings</span>
              <span>Created</span>
            </div>
            {filtered.map((r: OrgStatsRow) => (
              <div
                key={r.id}
                role="button"
                tabIndex={0}
                title={`Open ${r.name}`}
                className={`data-table__row data-table__row--clickable ${r.status === "suspended" ? "data-table__row--suspended" : ""}`}
                onClick={() => navigate(`/platform/organizations/${r.id}/overview`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigate(`/platform/organizations/${r.id}/overview`);
                  }
                }}
              >
                <div className="plat-org">
                  <div className="plat-org__icon"><Building2 size={15} /></div>
                  <div className="plat-org__text">
                    <span className="plat-org__name">{r.name}</span>
                    <span className="plat-org__slug" title={r.primaryAdmin?.email ?? undefined}>
                      {r.primaryAdmin ? r.primaryAdmin.name : "No primary admin"}
                    </span>
                  </div>
                  <ChevronRight size={15} className="plat-org__chev" />
                </div>
                <span><span className="plan-badge">{PLAN_LABELS[r.plan] ?? r.plan}</span></span>
                <span>
                  <StatusBadge tone={r.status === "suspended" ? "danger" : "success"}>
                    {r.status === "suspended" ? "Suspended" : "Active"}
                  </StatusBadge>
                </span>
                <span>
                  <StatusBadge tone={r.revenuePaid ? "success" : "warning"}>
                    {r.revenuePaid ? "Paid" : "Unpaid"}
                  </StatusBadge>
                </span>
                <span className="plat-cell-num">{inr(r.revenue.amountPaid)}</span>
                <span className="plat-cell-num">{inr(r.revenue.amountUsed)}</span>
                <UsageCell used={r.usage.agents} limit={r.limits.maxAgents} />
                <UsageCell used={r.usage.seats} limit={r.limits.maxSeats} />
                <UsageCell used={r.usage.monthMinutes} limit={r.limits.monthlyMinuteLimit} unit="min" />
                <span className="plat-cell-num">{r.limits.maxConcurrentCalls}</span>
                <span className="plat-cell-num">{r.agentTypes.oneWay.toLocaleString("en-IN")}</span>
                <span className="plat-cell-num">{r.agentTypes.twoWay.toLocaleString("en-IN")}</span>
                <span className="plat-cell-num">{r.calls.total.toLocaleString("en-IN")}</span>
                <span className="plat-cell-num" style={{ color: "var(--green)" }}>{r.calls.success.toLocaleString("en-IN")}</span>
                <span className="plat-cell-num" style={{ color: "var(--red)" }}>{r.calls.failed.toLocaleString("en-IN")}</span>
                <span className="plat-cell-num">{r.calls.pending.toLocaleString("en-IN")}</span>
                <span className="plat-cell-num">{fmtDuration(r.calls.durationSeconds)}</span>
                <span className="plat-cell-num">{r.calls.billedMinutes.toLocaleString("en-IN")} min</span>
                <span className="plat-cell-num">{fmtDuration(r.calls.avgCallDurationSeconds)}</span>
                <span className="plat-cell-usage" data-state={r.calls.completionRate >= 80 ? "ok" : r.calls.completionRate >= 50 ? "near" : "full"}>
                  <strong>{r.calls.completionRate}%</strong>
                </span>
                <span className="plat-cell-num">{r.ratingsGenerated.toLocaleString("en-IN")}</span>
                <span style={{ whiteSpace: "nowrap", color: "var(--text-muted)", fontSize: 12 }}>
                  {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
