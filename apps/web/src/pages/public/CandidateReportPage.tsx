import { useEffect, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { Star } from "lucide-react";
import { api } from "@/lib/api";
import { BarsLogo } from "@/components/brand/BarsLogo";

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

function Stars({ value }: { value: number | null }) {
  if (value == null) return <span style={{ color: "#94a3b8" }}>Not rated</span>;
  const rounded = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={18} fill={i <= rounded ? "#f59e0b" : "none"} color={i <= rounded ? "#f59e0b" : "#cbd5e1"} strokeWidth={1.5} />
      ))}
      <span style={{ fontSize: 14, color: "#475569", marginLeft: 6, fontWeight: 600 }}>{value.toFixed(1)}/5</span>
    </span>
  );
}

export default function CandidateReportPage() {
  const { callId } = useParams();
  const [report, setReport] = useState<CandidateReport | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "notfound" | "error">("loading");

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

  return (
    <div style={pageStyle}>
      <div style={containerStyle}>
        <header style={headerStyle}>
          <BarsLogo size="sm" hideLeftBars />
          <span style={{ fontSize: 13, color: "#64748b", fontWeight: 600 }}>Candidate Report</span>
        </header>

        {status === "loading" ? (
          <div style={cardStyle}><p style={{ color: "#64748b" }}>Loading report…</p></div>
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
          <div className="report-layout">
            {/* LEFT: the report */}
            <div className="report-left">
              {/* Summary header card */}
              <div style={cardStyle}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
                  <div>
                    <h1 style={{ fontSize: 22, margin: "0 0 4px" }}>{report.candidateName}</h1>
                    <div style={{ color: "#64748b", fontSize: 13 }}>{report.phone}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, color: "#94a3b8", marginBottom: 4 }}>Overall</div>
                    <Stars value={report.overallRating} />
                  </div>
                </div>
                <div style={metaGrid}>
                  <Meta label="Agent" value={report.agentName} />
                  <Meta label="Date" value={report.startedAtIso ? fmtDateTime(report.startedAtIso) : report.startedAt} />
                  <Meta label="Duration" value={report.duration} />
                  <Meta label="Outcome" value={report.endReason || report.callStatus} />
                </div>
              </div>

              {/* Assessment */}
              {headers.length > 0 ? (
                <div style={cardStyle}>
                  <h2 style={sectionTitle}>Assessment</h2>
                  {headers.map((h) => {
                    const c = report.cells?.[h];
                    return (
                      <div key={h} style={{ padding: "10px 0", borderBottom: "1px solid #eef2f7" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                          <strong style={{ fontSize: 14 }}>{h}</strong>
                          <span style={{ fontSize: 14, color: "#0f172a", fontWeight: 600 }}>{c?.value || "—"}</span>
                        </div>
                        {c?.reason ? <div style={{ fontSize: 13, color: "#64748b", marginTop: 4 }}>{c.reason}</div> : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {/* AI summary */}
              {report.summary ? (
                <div style={cardStyle}>
                  <h2 style={sectionTitle}>Summary</h2>
                  <p style={{ fontSize: 14, lineHeight: 1.6, color: "#334155", margin: 0 }}>{report.summary}</p>
                </div>
              ) : null}

              {report.remarks ? (
                <div style={cardStyle}>
                  <h2 style={sectionTitle}>Remarks</h2>
                  <p style={{ fontSize: 14, lineHeight: 1.6, color: "#334155", margin: 0 }}>{report.remarks}</p>
                </div>
              ) : null}

              <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 12, padding: "8px 0 24px" }}>
                Generated by Veytrix AI
              </div>
            </div>

            {/* RIGHT: transcript — sticky, scrolls inside its own panel */}
            <aside className="report-transcript">
              <div style={{ ...cardStyle, display: "flex", flexDirection: "column", maxHeight: "calc(100vh - 120px)" }}>
                <h2 style={sectionTitle}>
                  Transcript{report.transcript.length > 0 ? ` (${report.transcript.length} turns)` : ""}
                </h2>
                <div className="report-transcript__body">
                  {report.transcript.length === 0 ? (
                    <p style={{ color: "#94a3b8", fontSize: 14, margin: 0 }}>No transcript available for this call.</p>
                  ) : (
                    report.transcript.map((t, i) => (
                      <div key={i} style={{ fontSize: 14, lineHeight: 1.5, marginBottom: 10 }}>
                        <strong style={{ color: t.speaker === "Agent" ? "#3168f4" : "#16a34a" }}>{t.speaker}:</strong>{" "}
                        <span style={{ color: "#334155" }}>{t.text}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, color: "#94a3b8" }}>{label}</div>
      <div style={{ fontSize: 14, color: "#0f172a", fontWeight: 500, marginTop: 2 }}>{value}</div>
    </div>
  );
}

const pageStyle: CSSProperties = {
  // The global stylesheet sets `body { overflow: hidden }` because the in-app
  // shell manages its own scroll regions. This PUBLIC page lives outside that
  // shell, so it must be its OWN scroll container — otherwise anything past one
  // viewport (e.g. the Remarks card on long reports) is clipped and unreachable
  // (it only appeared when zooming out). Fixed height + overflow-y fixes that.
  height: "100vh",
  overflowY: "auto",
  background: "#f5f7fb",
  // Balanced vertical padding. Because the page is a fixed-height scroll
  // container, it shows a scrollbar ONLY when the report is taller than the
  // viewport — short reports fit with no dead/empty scroll space, long reports
  // scroll naturally with a clean 28px gap above and below.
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
const headerStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  marginBottom: 2
};
const cardStyle: CSSProperties = {
  background: "#ffffff",
  border: "1px solid #e6eaf0",
  borderRadius: 14,
  padding: 20,
  boxShadow: "0 1px 2px rgba(0,0,0,0.04)"
};
const metaGrid: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
  gap: 14,
  marginTop: 16,
  paddingTop: 16,
  borderTop: "1px solid #eef2f7"
};
const sectionTitle: CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: 0.4,
  color: "#64748b",
  margin: "0 0 8px"
};
