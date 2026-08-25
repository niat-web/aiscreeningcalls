import { useEffect, useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { PhoneCall, PhoneOff, Star, Clock, TrendingUp } from "lucide-react";
import { api } from "@/lib/api";
import { BrandLoader } from "@/components/ui/BrandLoader";

interface Slice { key: string; label: string; count: number }

interface AgentStats {
  agentName: string;
  range: string;
  totals: {
    total: number;
    answered: number;
    unanswered: number;
    answerRate: number;
    totalMinutes: number;
    avgDurationSeconds: number;
  };
  status: Slice[];
  ratings: {
    rated: number; pending: number; skipped: number; failed: number;
    avgOverall: number | null; coverage: number;
  };
  duration: Slice[];
  trend: Array<{ date: string; total: number; answered: number }>;
}

const RANGES: Array<{ key: string; label: string }> = [
  { key: "today", label: "Today" },
  { key: "week", label: "Last 7 days" },
  { key: "month", label: "Last 30 days" },
  { key: "all", label: "All time" }
];

// Status colours mirror the chips in the Ratings table so the same outcome
// reads the same way on both tabs.
const STATUS_COLOR: Record<string, string> = {
  completed: "#16a34a",
  "silence-timeout": "#d97706",
  busy: "#dc2626",
  "no-answer": "#d97706",
  failed: "#dc2626",
  queued: "#6366f1",
  paused: "#64748b"
};

function fmtDur(seconds: number): string {
  if (!seconds) return "0s";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function AgentStatsPanel({ agentId }: { agentId: string }) {
  const navigate = useNavigate();
  const [range, setRange] = useState("all");
  const [data, setData] = useState<AgentStats | null>(null);
  // "unavailable" is kept separate from "error": a 404 means the stats endpoint
  // isn't on the server yet (frontend deployed ahead of the API), which needs a
  // deploy — not a refresh. Telling the user to retry a 404 sends them in
  // circles, so the two cases get different messages.
  const [state, setState] = useState<"loading" | "ok" | "error" | "unavailable">("loading");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setState("loading");
    api
      .get<AgentStats>(`/public/agent-reports/${agentId}/stats?range=${range}`)
      .then((res) => {
        if (!active) return;
        setData(res.data);
        setState("ok");
      })
      .catch((err: { response?: { status?: number } }) => {
        if (!active) return;
        setState(err?.response?.status === 404 ? "unavailable" : "error");
      });
    return () => { active = false; };
  }, [agentId, range, reloadKey]);

  // Every tile links into the Ratings table pre-filtered, so a number on this
  // page is always one click from the rows behind it.
  const drill = (kind: "duration" | "status", value: string) =>
    navigate(`/agent-report/${agentId}/ratings/${kind}/${value}`);

  if (state === "loading") {
    return <div style={wrapStyle}><BrandLoader variant="inline" label="Loading stats" /></div>;
  }
  if (state === "unavailable") {
    return (
      <div style={wrapStyle}>
        <div style={cardStyle}>
          <h2 style={{ fontSize: 18, margin: "0 0 6px" }}>Stats aren&rsquo;t available yet</h2>
          <p style={{ color: "#64748b", margin: "0 0 4px" }}>
            This page needs a server update that hasn&rsquo;t been released yet. The
            Agent and Ratings tabs work normally in the meantime.
          </p>
          <p style={{ color: "#94a3b8", margin: 0, fontSize: 12.5 }}>
            Refreshing won&rsquo;t help — the stats endpoint returns 404.
          </p>
        </div>
      </div>
    );
  }
  if (state === "error" || !data) {
    return (
      <div style={wrapStyle}>
        <div style={cardStyle}>
          <h2 style={{ fontSize: 18, margin: "0 0 6px" }}>Couldn&rsquo;t load stats</h2>
          <p style={{ color: "#64748b", margin: "0 0 12px" }}>
            Something went wrong fetching the numbers.
          </p>
          <button type="button" onClick={() => setReloadKey((k) => k + 1)} style={retryBtnStyle}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const t = data.totals;
  const maxTrend = Math.max(1, ...data.trend.map((d) => d.total));
  const maxStatus = Math.max(1, ...data.status.map((s) => s.count));
  const maxDur = Math.max(1, ...data.duration.map((d) => d.count));

  return (
    <div style={wrapStyle}>
      {/* Range picker */}
      <div style={rangeRowStyle}>
        {RANGES.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => setRange(r.key)}
            style={range === r.key ? rangeBtnOnStyle : rangeBtnStyle}
          >
            {r.label}
          </button>
        ))}
      </div>

      {/* Headline tiles */}
      <div style={tileGridStyle}>
        <Tile icon={<PhoneCall size={16} />} label="Total calls" value={t.total.toLocaleString("en-IN")} tone="#2563eb" />
        <Tile icon={<PhoneCall size={16} />} label="Answered" value={t.answered.toLocaleString("en-IN")} sub={`${t.answerRate}% answer rate`} tone="#16a34a" />
        <Tile icon={<PhoneOff size={16} />} label="Not answered" value={t.unanswered.toLocaleString("en-IN")} tone="#dc2626" />
        <Tile icon={<Star size={16} />} label="Ratings generated" value={data.ratings.rated.toLocaleString("en-IN")} sub={`${data.ratings.coverage}% of answered`} tone="#f25c05" />
        <Tile icon={<Star size={16} />} label="Avg score" value={data.ratings.avgOverall != null ? `${data.ratings.avgOverall}/5` : "—"} tone="#7c3aed" />
        <Tile icon={<Clock size={16} />} label="Talk time" value={`${t.totalMinutes.toLocaleString("en-IN")} min`} sub={`avg ${fmtDur(t.avgDurationSeconds)}`} tone="#0891b2" />
      </div>

      <div style={twoColStyle}>
        {/* Call outcomes — clickable */}
        <div style={cardStyle}>
          <h2 style={sectionTitle}>Call outcomes</h2>
          <p style={hintStyle}>Click any row to see those calls.</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
            {data.status.map((s) => (
              <button key={s.key} type="button" onClick={() => drill("status", s.key)} style={barRowStyle}>
                <span style={barLabelStyle}>{s.label}</span>
                <span style={barTrackStyle}>
                  <span style={{ ...barFillStyle, width: `${(s.count / maxStatus) * 100}%`, background: STATUS_COLOR[s.key] ?? "#94a3b8" }} />
                </span>
                <span style={barValueStyle}>{s.count.toLocaleString("en-IN")}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Call length — clickable */}
        <div style={cardStyle}>
          <h2 style={sectionTitle}>Call length</h2>
          <p style={hintStyle}>Answered calls only. Click a band to see those calls.</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
            {data.duration.map((d) => (
              <button key={d.key} type="button" onClick={() => drill("duration", d.key)} style={barRowStyle}>
                <span style={barLabelStyle}>{d.label}</span>
                <span style={barTrackStyle}>
                  <span style={{ ...barFillStyle, width: `${(d.count / maxDur) * 100}%`, background: "#f25c05" }} />
                </span>
                <span style={barValueStyle}>{d.count.toLocaleString("en-IN")}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Rating pipeline */}
      <div style={cardStyle}>
        <h2 style={sectionTitle}>Rating pipeline</h2>
        <div style={{ display: "flex", gap: 28, flexWrap: "wrap", marginTop: 10 }}>
          <Stat label="Rated" value={data.ratings.rated} color="#16a34a" />
          <Stat label="Awaiting rating" value={data.ratings.pending} color="#d97706" />
          <Stat label="Skipped" value={data.ratings.skipped} color="#64748b" />
          <Stat label="Failed" value={data.ratings.failed} color="#dc2626" />
        </div>
      </div>

      {/* Daily trend */}
      <div style={cardStyle}>
        <h2 style={sectionTitle}>
          <TrendingUp size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
          Daily volume
        </h2>
        {data.trend.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 13, margin: "10px 0 0" }}>No calls in this period.</p>
        ) : (
          <div style={chartStyle}>
            {data.trend.map((d) => (
              <div key={d.date} style={chartColStyle} title={`${d.date} — ${d.total} calls, ${d.answered} answered`}>
                <div style={chartBarWrapStyle}>
                  <div style={{ ...chartBarTotalStyle, height: `${(d.total / maxTrend) * 100}%` }}>
                    <div style={{ ...chartBarAnsweredStyle, height: d.total ? `${(d.answered / d.total) * 100}%` : "0%" }} />
                  </div>
                </div>
                <span style={chartLabelStyle}>{d.date.slice(8)}</span>
              </div>
            ))}
          </div>
        )}
        <div style={{ display: "flex", gap: 16, marginTop: 10, fontSize: 12, color: "#64748b" }}>
          <span><span style={{ ...swatchStyle, background: "#16a34a" }} /> Answered</span>
          <span><span style={{ ...swatchStyle, background: "#dbeafe" }} /> Total dialled</span>
        </div>
      </div>
    </div>
  );
}

function Tile({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: string; sub?: string; tone: string }) {
  return (
    <div style={tileStyle}>
      <div style={{ ...tileIconStyle, background: `${tone}18`, color: tone }}>{icon}</div>
      <div style={{ minWidth: 0 }}>
        <div style={tileValueStyle}>{value}</div>
        <div style={tileLabelStyle}>{label}</div>
        {sub ? <div style={tileSubStyle}>{sub}</div> : null}
      </div>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div>
      <div style={{ fontSize: 22, fontWeight: 800, color }}>{value.toLocaleString("en-IN")}</div>
      <div style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>{label}</div>
    </div>
  );
}

/* ── styles ── */
// No overflow/height here on purpose. Setting `overflowY: auto` made this an
// inner scroll container inside the page's flex column, so it collapsed to the
// viewport instead of growing with its content and the page could not scroll at
// all. Letting it size naturally lets the normal page scroll take over.
const wrapStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 14, paddingBottom: 24 };
const cardStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 14, padding: 20, boxShadow: "0 1px 2px rgba(0,0,0,0.04)" };
const sectionTitle: CSSProperties = { fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "#64748b", margin: 0 };
const hintStyle: CSSProperties = { fontSize: 12, color: "#94a3b8", margin: "6px 0 0" };
const retryBtnStyle: CSSProperties = { border: "1px solid #f9c9ac", borderRadius: 9, background: "#fff4ed", color: "#f25c05", fontSize: 13, fontWeight: 700, padding: "8px 16px", cursor: "pointer" };
const rangeRowStyle: CSSProperties ={ display: "flex", gap: 8, flexWrap: "wrap" };
const rangeBtnStyle: CSSProperties = { border: "1px solid #e6eaf0", borderRadius: 9, background: "#fff", color: "#475569", fontSize: 13, fontWeight: 600, padding: "7px 14px", cursor: "pointer" };
const rangeBtnOnStyle: CSSProperties = { ...rangeBtnStyle, background: "#fff4ed", color: "#f25c05", borderColor: "#f9c9ac" };
const tileGridStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 };
const tileStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 14, padding: "16px 18px", display: "flex", alignItems: "center", gap: 13, boxShadow: "0 1px 2px rgba(0,0,0,0.04)" };
const tileIconStyle: CSSProperties = { width: 36, height: 36, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
const tileValueStyle: CSSProperties = { fontSize: 22, fontWeight: 800, color: "#0f172a", lineHeight: 1.15 };
const tileLabelStyle: CSSProperties = { fontSize: 12.5, color: "#64748b", fontWeight: 600, marginTop: 1 };
const tileSubStyle: CSSProperties = { fontSize: 11.5, color: "#94a3b8", marginTop: 2 };
const twoColStyle: CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14 };
const barRowStyle: CSSProperties = { display: "grid", gridTemplateColumns: "120px 1fr 64px", alignItems: "center", gap: 12, border: "none", background: "none", padding: "4px 0", cursor: "pointer", textAlign: "left", width: "100%" };
const barLabelStyle: CSSProperties = { fontSize: 13, color: "#334155", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const barTrackStyle: CSSProperties = { height: 10, borderRadius: 999, background: "#f1f5f9", overflow: "hidden", display: "block" };
const barFillStyle: CSSProperties = { display: "block", height: "100%", borderRadius: 999, transition: "width 200ms ease" };
const barValueStyle: CSSProperties = { fontSize: 13, fontWeight: 700, color: "#0f172a", textAlign: "right" };
const chartStyle: CSSProperties = { display: "flex", alignItems: "flex-end", gap: 4, height: 160, marginTop: 14, overflowX: "auto" };
const chartColStyle: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "center", gap: 5, minWidth: 22, flex: 1 };
const chartBarWrapStyle: CSSProperties = { height: 130, width: "100%", display: "flex", alignItems: "flex-end" };
const chartBarTotalStyle: CSSProperties = { width: "100%", background: "#dbeafe", borderRadius: "4px 4px 0 0", display: "flex", alignItems: "flex-end", minHeight: 2 };
const chartBarAnsweredStyle: CSSProperties = { width: "100%", background: "#16a34a", borderRadius: "4px 4px 0 0" };
const chartLabelStyle: CSSProperties = { fontSize: 10, color: "#94a3b8", fontWeight: 600 };
const swatchStyle: CSSProperties = { display: "inline-block", width: 10, height: 10, borderRadius: 3, marginRight: 5, verticalAlign: "-1px" };
