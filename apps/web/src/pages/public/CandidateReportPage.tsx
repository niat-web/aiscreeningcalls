import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import {
  Star,
  Search,
  Lightbulb,
  ClipboardList,
  ShieldAlert,
  Target,
  Award,
  Gauge,
  Activity,
  TrendingUp,
  MessageSquare,
  type LucideIcon
} from "lucide-react";
import { api } from "@/lib/api";
import { BarsLogo } from "@/components/brand/BarsLogo";
import { BrandLoader } from "@/components/ui/BrandLoader";

interface ReportCell {
  value?: string;
  reason?: string;
  kind?: string;
}

interface CandidateReport {
  callId: string;
  candidateName: string;
  phone: string;
  agentName: string;
  source?: string;
  startedAt: string;
  startedAtIso?: string;
  duration: string;
  callStatus: string;
  endReason?: string | null;
  ratingStatus: string;
  overallRating: number | null;
  columnHeaders: string[];
  cells: Record<string, ReportCell> | null;
  remarks: string | null;
  summary: string;
  transcript: Array<{ speaker: string; text: string }>;
}

/** Real, absolute date + time for the report (e.g. "15 Jun 2026, 2:57 AM")
 *  instead of a relative "1h ago" string. */
function fmtDateTime(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}

// Red → amber → green by score, used for the overall number and rating bars.
function scoreColor(n: number): { bar: string; text: string } {
  if (n >= 4) return { bar: "#16a34a", text: "#15803d" };
  if (n >= 3) return { bar: "#f59e0b", text: "#b45309" };
  return { bar: "#ef4444", text: "#b91c1c" };
}

// Each assessment dimension gets a distinct icon + soft accent so the grid reads
// like the reference report (rotated by position, since columns are dynamic).
const CARD_ICONS: LucideIcon[] = [
  Lightbulb,
  ClipboardList,
  ShieldAlert,
  Target,
  Award,
  Gauge,
  Activity,
  TrendingUp,
  MessageSquare
];
const CARD_ACCENTS: Array<{ soft: string; fg: string }> = [
  { soft: "#fef3c7", fg: "#b45309" },
  { soft: "#dcfce7", fg: "#15803d" },
  { soft: "#fee2e2", fg: "#b91c1c" },
  { soft: "#e0e7ff", fg: "#4338ca" },
  { soft: "#fce7f3", fg: "#be185d" },
  { soft: "#cffafe", fg: "#0e7490" },
  { soft: "#ede9fe", fg: "#6d28d9" }
];

function Stars({ value }: { value: number | null }) {
  if (value == null) return <span style={{ color: "#94a3b8", fontSize: 13 }}>Not rated</span>;
  const rounded = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={14} fill={i <= rounded ? "#f59e0b" : "none"} color={i <= rounded ? "#f59e0b" : "#cbd5e1"} strokeWidth={1.5} />
      ))}
    </span>
  );
}

// Heuristic chip color for label/text cells (mirrors the in-app ratings table).
function chipColor(v: string): { bg: string; color: string } {
  if (/hot|positive|confirmed|ready to close|likely|yes|strong/i.test(v)) return { bg: "#dcfce7", color: "#065f46" };
  if (/cold|negative|cancelled|not interested|unlikely|no response|^no\b|none/i.test(v)) return { bg: "#fee2e2", color: "#991b1b" };
  if (/warm|neutral|follow-up|reschedul|unsure|some|later|this month/i.test(v)) return { bg: "#fef3c7", color: "#92400e" };
  return { bg: "#eef2f7", color: "#475569" };
}

/** One assessment dimension as a compact two-row card:
 *  Row 1 = icon · name · value visual (bar / pill) · score (e.g. 3/5) on the right.
 *  Row 2 = the AI reason. */
function DimensionCard({ index, header, cell }: { index: number; header: string; cell?: ReportCell }) {
  const Icon = CARD_ICONS[index % CARD_ICONS.length];
  const accent = CARD_ACCENTS[index % CARD_ACCENTS.length];
  const kind = cell?.kind;
  const value = (cell?.value ?? "").trim();
  const reason = (cell?.reason ?? "").trim();
  const naLike = !value || value === "N/A" || value === "Unknown" || value === "Unclear";

  const numericRating = !naLike && kind === "rating" && Number.isFinite(Number(value));
  // Compact values (rating bar + score, yes/no, not-assessed) stay inline on
  // row 1. A long label/text answer would overflow / get clipped there, so it
  // drops to its OWN wrapping row instead.
  const inlineValue = naLike || numericRating || kind === "boolean";

  let middle: React.ReactNode = <div style={{ flex: 1 }} />;
  let right: React.ReactNode = null;
  if (naLike) {
    middle = <div style={{ flex: 1, height: 8, borderRadius: 999, background: "#eef2f7", minWidth: 60 }} />;
    right = <span style={{ fontSize: 13, fontWeight: 600, color: "#94a3b8", whiteSpace: "nowrap" }}>Not assessed</span>;
  } else if (numericRating) {
    const n = Math.max(0, Math.min(5, Number(value)));
    const c = scoreColor(n);
    middle = (
      <div style={{ flex: 1, height: 8, borderRadius: 999, background: "#eef2f7", overflow: "hidden", minWidth: 60 }}>
        <div style={{ height: "100%", width: `${(n / 5) * 100}%`, background: c.bar, borderRadius: 999 }} />
      </div>
    );
    right = (
      <span style={{ whiteSpace: "nowrap" }}>
        <span style={{ fontSize: 18, fontWeight: 800, color: c.text }}>{value}</span>
        <span style={{ fontSize: 13, fontWeight: 600, color: "#94a3b8" }}>/5</span>
      </span>
    );
  } else if (kind === "boolean") {
    const yes = /^y/i.test(value);
    right = (
      <span style={{ ...pillStyle, background: yes ? "#dcfce7" : "#fee2e2", color: yes ? "#065f46" : "#991b1b", fontSize: 13 }}>
        {value}
      </span>
    );
  }

  const labelColors = chipColor(value);

  return (
    <div style={dimCardStyle}>
      {/* Row 1: icon · name · (inline value: rating bar + score / yes-no) */}
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 9,
            background: accent.soft,
            color: accent.fg,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0
          }}
        >
          <Icon size={17} />
        </div>
        <span style={{ fontSize: 14, fontWeight: 700, color: "#0f172a", flexShrink: inlineValue ? 0 : 1, minWidth: 0 }}>
          {header}
        </span>
        {inlineValue ? (
          <>
            {middle}
            <span style={{ flexShrink: 0, textAlign: "right" }}>{right}</span>
          </>
        ) : null}
      </div>

      {/* Long label / text answer wraps on its own row — never clipped. */}
      {!inlineValue ? (
        <div
          style={{
            marginTop: 10,
            alignSelf: "flex-start",
            maxWidth: "100%",
            padding: "6px 12px",
            borderRadius: 10,
            background: labelColors.bg,
            color: labelColors.color,
            fontSize: 13,
            fontWeight: 600,
            lineHeight: 1.45,
            whiteSpace: "normal",
            wordBreak: "break-word",
            textTransform: "capitalize"
          }}
        >
          {value}
        </div>
      ) : null}

      {/* Reason */}
      {reason ? (
        <div style={{ fontSize: 12.5, lineHeight: 1.5, color: "#64748b", marginTop: 10 }}>{reason}</div>
      ) : null}
    </div>
  );
}

export default function CandidateReportPage() {
  const { callId } = useParams();
  const [report, setReport] = useState<CandidateReport | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "notfound" | "error">("loading");
  // Client-side transcript filter (matches the search box in the reference UI).
  const [transcriptQuery, setTranscriptQuery] = useState("");

  useEffect(() => {
    let active = true;
    setStatus("loading");
    api
      .get<CandidateReport>(`/public/reports/${callId}`)
      .then((res) => {
        if (!active) return;
        setReport(res.data);
        setStatus("ok");
      })
      .catch((err: { response?: { status?: number } }) => {
        if (!active) return;
        setStatus(err?.response?.status === 404 ? "notfound" : "error");
      });
    return () => {
      active = false;
    };
  }, [callId]);

  const headers =
    report?.columnHeaders && report.columnHeaders.length > 0
      ? report.columnHeaders
      : report?.cells
        ? Object.keys(report.cells)
        : [];

  const filteredTranscript = useMemo(() => {
    if (!report) return [];
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return report.transcript;
    return report.transcript.filter((t) => t.text.toLowerCase().includes(q));
  }, [report, transcriptQuery]);

  const overall = report?.overallRating ?? null;
  const overallC = overall != null ? scoreColor(overall) : { text: "#475569" };
  const initials = (report?.candidateName ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "•";

  return (
    <div style={pageStyle}>
      <div style={containerStyle}>
        {status === "loading" ? (
          <BrandLoader variant="inline" label="Loading report" />
        ) : status === "notfound" ? (
          <div style={cardStyle}>
            <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Report not found</h1>
            <p style={{ color: "#64748b", margin: 0 }}>This report link is invalid or the call no longer exists.</p>
          </div>
        ) : status === "error" || !report ? (
          <div style={cardStyle}>
            <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Couldn't load report</h1>
            <p style={{ color: "#64748b", margin: 0 }}>Please refresh and try again.</p>
          </div>
        ) : (
          <>
            {/* ── Top bar: brand + title (left) · candidate + overall score (right) ── */}
            <header style={topbarStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <BarsLogo size="sm" hideLeftBars />
                <span style={{ fontSize: 18, fontWeight: 800, color: "#0f172a" }}>{report.agentName}</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={avatarStyle}>{initials}</div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>{report.candidateName}</div>
                    <div style={{ fontSize: 12.5, color: "#64748b" }}>{report.phone}</div>
                  </div>
                </div>
                <div style={{ width: 1, height: 34, background: "#e6eaf0" }} />
                <div style={{ textAlign: "right" }}>
                  <div style={overallLabelStyle}>Overall Score</div>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 4, justifyContent: "flex-end" }}>
                    <span style={{ fontSize: 28, fontWeight: 800, color: overallC.text, lineHeight: 1 }}>
                      {overall != null ? overall.toFixed(1) : "—"}
                    </span>
                    <span style={{ fontSize: 15, fontWeight: 600, color: "#94a3b8" }}>/5</span>
                  </div>
                </div>
              </div>
            </header>

            {/* Compact meta strip — keeps Agent / Date / Duration / Outcome visible. */}
            <div style={metaStripStyle}>
              <MetaChip label="Agent" value={report.agentName} />
              <MetaChip label="Date" value={report.startedAtIso ? fmtDateTime(report.startedAtIso) : report.startedAt} />
              <MetaChip label="Duration" value={report.duration} />
              <MetaChip label="Outcome" value={report.endReason || report.callStatus} />
            </div>

            <div className="report-layout">
              {/* LEFT: assessment cards + remarks */}
              <div className="report-left">
                {headers.length > 0 ? (
                  <div style={cardGridStyle}>
                    {headers.map((h, i) => (
                      <DimensionCard key={h} index={i} header={h} cell={report.cells?.[h]} />
                    ))}
                  </div>
                ) : (
                  <div style={cardStyle}>
                    <p style={{ color: "#64748b", margin: 0 }}>No assessment was generated for this call.</p>
                  </div>
                )}

                {report.summary ? (
                  <div style={{ ...cardStyle, marginTop: 14 }}>
                    <h2 style={sectionTitle}>Summary</h2>
                    <p style={{ fontSize: 14, lineHeight: 1.6, color: "#334155", margin: 0 }}>{report.summary}</p>
                  </div>
                ) : null}

                {report.remarks ? (
                  <div style={{ ...cardStyle, marginTop: 14 }}>
                    <h2 style={sectionTitle}>Remarks</h2>
                    <p style={{ fontSize: 14, lineHeight: 1.6, color: "#334155", margin: 0 }}>{report.remarks}</p>
                  </div>
                ) : null}

                <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 12, padding: "14px 0 24px" }}>
                  Generated by Veytrix AI
                </div>
              </div>

              {/* RIGHT: transcript — sticky, with search, scrolls inside its own panel */}
              <aside className="report-transcript">
                <div style={{ ...cardStyle, display: "flex", flexDirection: "column", maxHeight: "calc(100vh - 150px)" }}>
                  <h2 style={sectionTitle}>
                    Transcript{report.transcript.length > 0 ? ` (${report.transcript.length} turns)` : ""}
                  </h2>
                  {report.transcript.length > 0 ? (
                    <div style={searchWrapStyle}>
                      <Search size={14} style={{ color: "#94a3b8", flexShrink: 0 }} />
                      <input
                        value={transcriptQuery}
                        onChange={(e) => setTranscriptQuery(e.target.value)}
                        placeholder="Search"
                        style={searchInputStyle}
                      />
                    </div>
                  ) : null}
                  <div className="report-transcript__body">
                    {report.transcript.length === 0 ? (
                      <p style={{ color: "#94a3b8", fontSize: 14, margin: 0 }}>No transcript available for this call.</p>
                    ) : filteredTranscript.length === 0 ? (
                      <p style={{ color: "#94a3b8", fontSize: 14, margin: 0 }}>No turns match “{transcriptQuery}”.</p>
                    ) : (
                      filteredTranscript.map((t, i) => (
                        <div key={i} style={{ fontSize: 14, lineHeight: 1.5, marginBottom: 10 }}>
                          <strong style={{ color: t.speaker === "Agent" ? "#f25c05" : "#16a34a" }}>{t.speaker}:</strong>{" "}
                          <span style={{ color: "#334155" }}>{t.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </aside>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function MetaChip({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 6, whiteSpace: "nowrap" }}>
      <span style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, color: "#94a3b8", fontWeight: 600 }}>{label}</span>
      <span style={{ fontSize: 13, color: "#0f172a", fontWeight: 500 }}>{value}</span>
    </div>
  );
}

const pageStyle: CSSProperties = {
  // The global stylesheet sets `body { overflow: hidden }` because the in-app
  // shell manages its own scroll regions. This PUBLIC page lives outside that
  // shell, so it must be its OWN scroll container — otherwise anything past one
  // viewport (e.g. the Remarks card on long reports) is clipped and unreachable.
  height: "100vh",
  overflowY: "auto",
  background: "#f5f7fb",
  padding: "28px 16px",
  colorScheme: "light"
};
const containerStyle: CSSProperties = {
  maxWidth: 1280,
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: 14
};
const topbarStyle: CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e6eaf0",
  borderRadius: 14,
  padding: "14px 20px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 16,
  flexWrap: "wrap",
  boxShadow: "0 1px 2px rgba(0,0,0,0.04)"
};
const avatarStyle: CSSProperties = {
  width: 38,
  height: 38,
  borderRadius: "50%",
  background: "#eef2ff",
  color: "#4338ca",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 13,
  fontWeight: 700,
  flexShrink: 0
};
const overallLabelStyle: CSSProperties = {
  fontSize: 11,
  textTransform: "uppercase",
  letterSpacing: 0.4,
  color: "#94a3b8",
  fontWeight: 600,
  marginBottom: 2
};
const metaStripStyle: CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e6eaf0",
  borderRadius: 12,
  padding: "10px 16px",
  display: "flex",
  gap: 22,
  flexWrap: "wrap",
  boxShadow: "0 1px 2px rgba(0,0,0,0.04)"
};
const cardStyle: CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e6eaf0",
  borderRadius: 14,
  padding: 20,
  boxShadow: "0 1px 2px rgba(0,0,0,0.04)"
};
const cardGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr",
  gap: 12
};
const dimCardStyle: CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e6eaf0",
  borderRadius: 14,
  padding: 14,
  boxShadow: "0 1px 2px rgba(0,0,0,0.04)",
  display: "flex",
  flexDirection: "column"
};
const pillStyle: CSSProperties = {
  display: "inline-block",
  padding: "3px 12px",
  borderRadius: 999,
  fontWeight: 700,
  textTransform: "capitalize"
};
const searchWrapStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  border: "1px solid #e6eaf0",
  borderRadius: 10,
  padding: "8px 12px",
  marginBottom: 12
};
const searchInputStyle: CSSProperties = {
  border: "none",
  outline: "none",
  background: "transparent",
  fontSize: 13,
  color: "#0f172a",
  width: "100%"
};
const sectionTitle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: 0.4,
  color: "#64748b",
  margin: "0 0 8px"
};
