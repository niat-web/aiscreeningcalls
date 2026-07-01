import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  useApiUsage,
  API_USAGE_RANGE_OPTIONS,
  type ApiUsageRange,
  type ApiUsageKeyRow,
  type ApiUsageBucket
} from "@/hooks/useDeveloper";

const nf = (n: number) => n.toLocaleString("en-IN");

/** Round a max value up to a "nice" axis ceiling (10, 20, 50, 100, …). */
function niceCeil(n: number): number {
  if (n <= 5) return 5;
  const pow = Math.pow(10, Math.floor(Math.log10(n)));
  const frac = n / pow;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
  return nice * pow;
}

/** Human label for a "YYYY-MM-DD" (day) or "YYYY-MM" (month) bucket. */
function axisLabel(label: string, bucket: "day" | "month"): string {
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  if (bucket === "month") {
    const [, m] = label.split("-");
    return MON[Number(m) - 1] ?? label;
  }
  const [, m, d] = label.split("-");
  return `${Number(d)} ${MON[Number(m) - 1] ?? ""}`.trim();
}

export function ApiUsagePanel({ range }: { range: ApiUsageRange }) {
  const { data, isLoading, isError } = useApiUsage(range);
  // Read-only page. API rate limits are governed centrally by the super-admin
  // in Platform → Config; they are never edited here.
  const series = data?.series ?? [];
  const peak = useMemo(() => Math.max(0, ...series.map((s) => s.total)), [series]);
  const axisMax = niceCeil(peak || 1);
  const rangeLabel = API_USAGE_RANGE_OPTIONS.find((r) => r.value === range)?.label ?? "";

  return (
    <div className="apiu">
      {isLoading ? (
        <Card className="apiu__panel"><div className="apiu__muted">Loading usage…</div></Card>
      ) : isError ? (
        <Card className="apiu__panel"><div className="apiu__muted">Couldn’t load API usage. Try again.</div></Card>
      ) : (
        <>
          {/* ── Chart ──────────────────────────────────────────────────────── */}
          <Card className="apiu__panel">
            <div className="apiu__panel-head">
              <div>
                <h4 className="apiu__panel-title">Requests over time</h4>
                <span className="apiu__panel-sub">{rangeLabel}</span>
              </div>
              <div className="apiu__legend">
                <span><i className="apiu__dot apiu__dot--green" /> Success</span>
                <span><i className="apiu__dot apiu__dot--red" /> Failed</span>
                <span><i className="apiu__dot apiu__dot--amber" /> 429</span>
              </div>
            </div>

            {data!.totals.total === 0 ? (
              <EmptyState compact title="No API traffic yet" description="Requests will show here once a key is used." />
            ) : (
              <div className="apiu__chart">
                <div className="apiu__yaxis">
                  <span>{nf(axisMax)}</span>
                  <span>{nf(Math.round(axisMax / 2))}</span>
                  <span>0</span>
                </div>
                <div className="apiu__plot">
                  <div className="apiu__grid"><i /><i /><i /></div>
                  <div className="apiu__bars">
                    {series.map((b: ApiUsageBucket, i) => {
                      const h = (b.total / axisMax) * 100;
                      const seg = (n: number) => (b.total > 0 ? (n / b.total) * 100 : 0);
                      return (
                        <div className="apiu__col" key={`${b.label}-${i}`}>
                          <div className="apiu__bar-wrap">
                            <div
                              className="apiu__bar"
                              style={{ height: `${b.total > 0 ? Math.max(3, h) : 0}%` }}
                              title={`${axisLabel(b.label, data!.bucket)} • ${nf(b.total)} total · ${nf(b.success)} ok · ${nf(b.failed)} failed · ${nf(b.rateLimited)} 429`}
                            >
                              <span className="apiu__seg apiu__seg--amber" style={{ height: `${seg(b.rateLimited)}%` }} />
                              <span className="apiu__seg apiu__seg--red" style={{ height: `${seg(b.failed)}%` }} />
                              <span className="apiu__seg apiu__seg--green" style={{ height: `${seg(b.success)}%` }} />
                            </div>
                          </div>
                          <span className="apiu__xlabel">
                            {(series.length > 16 ? i % 5 === 0 : series.length > 8 ? i % 2 === 0 : true)
                              ? axisLabel(b.label, data!.bucket)
                              : ""}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </Card>

          {/* ── Per-key table ──────────────────────────────────────────────── */}
          <Card className="apiu__panel">
            <div className="apiu__panel-head">
              <div>
                <h4 className="apiu__panel-title">Per-key usage &amp; limits</h4>
                <span className="apiu__panel-sub">
                  Workspace default {nf(data!.defaults.dailyLimit)}/day · {nf(data!.defaults.monthlyLimit)}/month
                </span>
              </div>
            </div>

            {data!.keys.length === 0 ? (
              <EmptyState compact title="No API keys" description="Create a key in the Developer tab to see usage." />
            ) : (
              <div className="apiu__table-wrap">
                <table className="apiu__table">
                  <thead>
                    <tr>
                      <th>Key</th>
                      <th>Today</th>
                      <th>This month</th>
                      <th className="apiu__num">In range</th>
                      <th className="apiu__num">Success</th>
                      <th className="apiu__num">429</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data!.keys.map((k) => (
                      <KeyRow key={k.id} row={k} />
                    ))}
                  </tbody>
                </table>
                <p className="apiu__hint">Click a key to see the endpoints it called in this range.</p>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function KeyRow({ row }: { row: ApiUsageKeyRow }) {
  const [open, setOpen] = useState(false);
  const successRate = row.total > 0 ? Math.round((row.success / row.total) * 1000) / 10 : null;
  const dayPct = Math.min(100, (row.usedToday / Math.max(1, row.dailyLimit)) * 100);
  const monthPct = Math.min(100, (row.usedMonth / Math.max(1, row.monthlyLimit)) * 100);
  const endpoints = row.endpoints ?? [];
  const canExpand = endpoints.length > 0;

  return (
    <>
      <tr
        className={`${row.revoked ? "apiu__row--revoked" : ""}${canExpand ? " apiu__row--clickable" : ""}`}
        onClick={canExpand ? () => setOpen((v) => !v) : undefined}
      >
        <td>
          <div className="apiu__key-name">
            {canExpand && (
              <ChevronRight
                size={13}
                className="apiu__chev"
                style={{ transform: open ? "rotate(90deg)" : "none" }}
              />
            )}
            {row.name}
            {row.revoked && <span className="apiu__pill">revoked</span>}
          </div>
          <code className="apiu__key-prefix">{row.keyPrefix}…</code>
        </td>

        <td>
          <div className="apiu__quota">
            <span className="apiu__quota-text">{nf(row.usedToday)} <em>/ {nf(row.dailyLimit)}</em></span>
            <div className="apiu__meter"><div className={`apiu__meter-fill${dayPct >= 100 ? " apiu__meter-fill--full" : ""}`} style={{ width: `${dayPct}%` }} /></div>
            {!row.hasCustomDaily && <span className="apiu__tag">default</span>}
          </div>
        </td>

        <td>
          <div className="apiu__quota">
            <span className="apiu__quota-text">{nf(row.usedMonth)} <em>/ {nf(row.monthlyLimit)}</em></span>
            <div className="apiu__meter"><div className={`apiu__meter-fill${monthPct >= 100 ? " apiu__meter-fill--full" : ""}`} style={{ width: `${monthPct}%` }} /></div>
            {!row.hasCustomMonthly && <span className="apiu__tag">default</span>}
          </div>
        </td>

        <td className="apiu__num">{nf(row.total)}</td>
        <td className="apiu__num">{successRate == null ? "—" : `${successRate}%`}</td>
        <td className={`apiu__num${row.rateLimited > 0 ? " apiu__429" : ""}`}>{nf(row.rateLimited)}</td>
      </tr>

      {open && canExpand && (
        <tr className="apiu__endpoints-row">
          <td colSpan={6}>
            <div className="apiu__endpoints">
              <div className="apiu__endpoints-title">Endpoints called in this range</div>
              <table className="apiu__endpoints-table">
                <thead>
                  <tr>
                    <th>Endpoint</th>
                    <th className="apiu__num">Calls</th>
                    <th className="apiu__num">Success</th>
                    <th className="apiu__num">Failed</th>
                    <th className="apiu__num">429</th>
                  </tr>
                </thead>
                <tbody>
                  {endpoints.map((e) => (
                    <tr key={`${e.method} ${e.route}`}>
                      <td>
                        <span className={`apiu__method apiu__method--${e.method.toLowerCase()}`}>{e.method}</span>
                        <code className="apiu__route">{e.route}</code>
                      </td>
                      <td className="apiu__num">{nf(e.total)}</td>
                      <td className="apiu__num">{nf(e.success)}</td>
                      <td className={`apiu__num${e.failed > 0 ? " apiu__fail" : ""}`}>{nf(e.failed)}</td>
                      <td className={`apiu__num${e.rateLimited > 0 ? " apiu__429" : ""}`}>{nf(e.rateLimited)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
