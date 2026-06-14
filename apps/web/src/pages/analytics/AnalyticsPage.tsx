import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { PhoneCall, Timer, Star, Activity } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { QueryState } from "@/components/ui/QueryState";
import { Skeleton } from "@/components/ui/Skeleton";
import { Pagination } from "@/components/ui/Pagination";
import { useAgents } from "@/hooks/useAgents";
import { useAnalyticsOverview, type AnalyticsAgentRow } from "@/hooks/useAnalytics";

const RANGES = [
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "all", label: "All time", days: 0 }
];

const RATING_COLORS: Record<number, string> = { 1: "#ef4444", 2: "#f97316", 3: "#f59e0b", 4: "#65a30d", 5: "#16a34a" };

function fmtDuration(seconds: number | null): string {
  if (seconds == null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

const pctOf = (n: number, max: number) => (max <= 0 ? 0 : (n / max) * 100);

export default function AnalyticsPage() {
  const [rangeKey, setRangeKey] = useState("30d");
  const [agentId, setAgentId] = useState("");
  const { data: agents = [] } = useAgents();

  const from = useMemo(() => {
    const range = RANGES.find((r) => r.key === rangeKey);
    if (!range || range.days === 0) return undefined;
    return new Date(Date.now() - range.days * 24 * 60 * 60 * 1000).toISOString();
  }, [rangeKey]);

  const { data, isLoading, isError, refetch } = useAnalyticsOverview({
    from,
    agentId: agentId || undefined
  });

  const buckets = data?.durationBuckets;
  const maxBucket = buckets ? Math.max(buckets.le15, buckets.le30, buckets.over60, 1) : 1;

  // ── Per-agent table pagination (client-side; 20 rows/page by default) ────
  // The page never grows to fit every agent — extra rows go behind pagination.
  const perAgent = data?.perAgent ?? [];
  const [agentPage, setAgentPage] = useState(1);
  const [agentPageSize, setAgentPageSize] = useState(20);
  // Reset to the first page whenever the data set or page size changes.
  useEffect(() => {
    setAgentPage(1);
  }, [from, agentId, agentPageSize]);
  const agentTotalPages = Math.max(1, Math.ceil(perAgent.length / agentPageSize));
  const agentPageNo = Math.min(agentPage, agentTotalPages);
  const pagedAgents = perAgent.slice((agentPageNo - 1) * agentPageSize, agentPageNo * agentPageSize);

  return (
    <div className="ch-page page-compact an-page">
      <div className="ch-header">
        <PageHeader title="Analytics" subtitle="Performance across all agents, calls, and ratings" />
        <div className="ch-header__actions">
          <div style={{ width: 200 }}>
            <SearchableSelect
              value={agentId}
              onChange={setAgentId}
              allLabel="All Agents"
              placeholder="Search agents..."
              visibleRows={5}
              options={agents.map((a) => ({ value: a.id, label: a.name }))}
            />
          </div>
          <div style={{ width: 160 }}>
            <Select value={rangeKey} onChange={(e) => setRangeKey(e.target.value)}>
              {RANGES.map((r) => (
                <option key={r.key} value={r.key}>{r.label}</option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      <QueryState
        isLoading={isLoading}
        isError={isError && !data}
        onRetry={() => refetch()}
        loading={
          <>
            <div className="an-grid3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Card key={i} style={{ padding: 16 }}>
                  <Skeleton height={12} width={150} />
                  <div style={{ height: 16 }} />
                  <Skeleton height={10} />
                  <div style={{ height: 10 }} />
                  <Skeleton height={10} />
                  <div style={{ height: 10 }} />
                  <Skeleton height={10} />
                </Card>
              ))}
            </div>
            <Card style={{ padding: 16, marginTop: 14 }}>
              <Skeleton height={12} width={170} />
              <div style={{ height: 16 }} />
              <Skeleton height={140} />
            </Card>
          </>
        }
      >
        {/* ── Distribution band: engagement · outcomes · ratings ─────────── */}
        <div className="an-grid3">
          {/* Duration engagement buckets (≤15s / ≤30s / 60s+) */}
          <Card style={{ padding: 16 }}>
            <div style={panelTitle}><Timer size={14} /> Call engagement (duration)</div>
            <div style={statList}>
              <StatRow label="≤ 15s (likely dropped)" value={(buckets?.le15 ?? 0).toLocaleString("en-IN")} pct={pctOf(buckets?.le15 ?? 0, maxBucket)} color="#ef4444" />
              <StatRow label="≤ 30s" value={(buckets?.le30 ?? 0).toLocaleString("en-IN")} pct={pctOf(buckets?.le30 ?? 0, maxBucket)} color="#f59e0b" />
              <StatRow label="over 60s (real conversation)" value={(buckets?.over60 ?? 0).toLocaleString("en-IN")} pct={pctOf(buckets?.over60 ?? 0, maxBucket)} color="#16a34a" />
            </div>
            <div style={panelNote}>≤ tiers count calls up to that length; 60s+ are real conversations.</div>
          </Card>

          {/* Outcome breakdown */}
          <Card style={{ padding: 16 }}>
            <div style={panelTitle}><PhoneCall size={14} /> Call outcomes</div>
            <div style={statList}>
              {(data?.outcomes ?? []).length === 0 ? (
                <div style={emptyNote}>No calls in this range.</div>
              ) : (
                (data?.outcomes ?? []).map((o) => (
                  <StatRow
                    key={o.status}
                    label={<span style={{ textTransform: "capitalize" }}>{o.status}</span>}
                    value={`${o.count.toLocaleString("en-IN")} · ${o.pct}%`}
                    pct={o.pct}
                    color="var(--blue)"
                  />
                ))
              )}
            </div>
          </Card>

          {/* Rating distribution */}
          <Card style={{ padding: 16 }}>
            <div style={panelTitle}><Star size={14} /> Rating distribution (1–5)</div>
            <div style={statList}>
              {(() => {
                const dist = data?.ratingDistribution ?? [];
                const maxD = Math.max(...dist.map((d) => d.count), 1);
                if (dist.length === 0 || dist.every((d) => d.count === 0)) {
                  return <div style={emptyNote}>No rated calls in this range.</div>;
                }
                return dist.map((d) => (
                  <StatRow
                    key={d.bucket}
                    label={
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <Star size={12} fill={RATING_COLORS[d.bucket]} color={RATING_COLORS[d.bucket]} /> {d.bucket} star{d.bucket > 1 ? "s" : ""}
                      </span>
                    }
                    value={d.count.toLocaleString("en-IN")}
                    pct={pctOf(d.count, maxD)}
                    color={RATING_COLORS[d.bucket]}
                  />
                ));
              })()}
            </div>
          </Card>
        </div>

        {/* ── Per-agent breakdown (full-width detail table) ──────────────── */}
        <Card style={{ padding: 0, overflow: "hidden", marginTop: 14 }}>
          <div style={{ ...panelTitle, padding: 16 }}><Activity size={14} /> Per-agent breakdown</div>
          <div style={{ overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "var(--slate-soft)", textAlign: "left" }}>
                  <th style={th}>Agent</th>
                  <th style={thNum}>Total</th>
                  <th style={thNum}>Completed</th>
                  <th style={thNum}>Failed</th>
                  <th style={thNum}>No answer</th>
                  <th style={thNum}>Avg dur</th>
                  <th style={thNum}>&gt;15s</th>
                  <th style={thNum}>&gt;30s</th>
                  <th style={thNum}>&gt;60s</th>
                  <th style={thNum}>Rated</th>
                  <th style={thNum}>Avg rating</th>
                </tr>
              </thead>
              <tbody>
                {perAgent.length === 0 ? (
                  <tr><td style={td} colSpan={11}><span style={{ color: "var(--text-muted)" }}>No data in this range.</span></td></tr>
                ) : (
                  pagedAgents.map((a: AnalyticsAgentRow) => (
                    <tr key={a.agentId ?? a.agentName} style={{ borderTop: "1px solid var(--card-border)" }}>
                      <td style={td}><strong>{a.agentName}</strong></td>
                      <td style={tdNum}>{a.total}</td>
                      <td style={tdNum}>{a.completed}</td>
                      <td style={tdNum}>{a.failed}</td>
                      <td style={tdNum}>{a.noAnswer}</td>
                      <td style={tdNum}>{fmtDuration(a.avgDurationSeconds)}</td>
                      <td style={tdNum}>{a.over15}</td>
                      <td style={tdNum}>{a.over30}</td>
                      <td style={tdNum}>{a.over60}</td>
                      <td style={tdNum}>{a.rated}</td>
                      <td style={tdNum}>{a.avgRating != null ? `${a.avgRating}/5` : "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {perAgent.length > agentPageSize ? (
            <Pagination
              compact
              page={agentPageNo}
              pageSize={agentPageSize}
              total={perAgent.length}
              visibleCount={pagedAgents.length}
              pageSizeOptions={[20, 50, 100]}
              onPageChange={setAgentPage}
              onPageSizeChange={setAgentPageSize}
            />
          ) : null}
        </Card>
      </QueryState>
    </div>
  );
}

/** Compact stacked stat row: label + value on top, full-width progress bar below.
 *  Used uniformly across the three distribution panels. */
function StatRow({ label, value, pct, color }: { label: ReactNode; value: string; pct: number; color: string }) {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, fontSize: 12.5, marginBottom: 5 }}>
        <span style={{ color: "var(--text-secondary)", minWidth: 0 }}>{label}</span>
        <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600, whiteSpace: "nowrap" }}>{value}</span>
      </div>
      <span style={{ display: "block", height: 7, borderRadius: 999, background: "var(--slate-soft)", overflow: "hidden" }}>
        <span style={{ display: "block", height: "100%", width: `${Math.max(0, Math.min(100, pct))}%`, background: color, borderRadius: 999 }} />
      </span>
    </div>
  );
}

const panelTitle: CSSProperties = { display: "flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, color: "var(--text-secondary)" };
const statList: CSSProperties = { marginTop: 14, display: "flex", flexDirection: "column", gap: 12 };
const panelNote: CSSProperties = { marginTop: 12, fontSize: 11, color: "var(--text-muted)" };
const emptyNote: CSSProperties = { fontSize: 13, color: "var(--text-muted)" };
const th: CSSProperties = { padding: "10px 12px", fontWeight: 600, fontSize: 12, color: "var(--text-secondary)", whiteSpace: "nowrap" };
const thNum: CSSProperties = { ...th, textAlign: "right" };
const td: CSSProperties = { padding: "9px 12px", whiteSpace: "nowrap" };
const tdNum: CSSProperties = { ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" };
