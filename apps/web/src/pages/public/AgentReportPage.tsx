import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { Search, Bot, MessageSquare, FileText, Download, ExternalLink } from "lucide-react";
import { api } from "@/lib/api";
import { BarsLogo } from "@/components/brand/BarsLogo";
import { BrandLoader } from "@/components/ui/BrandLoader";

interface AgentReportCall {
  id: string;
  candidateName: string;
  phone: string;
  email: string;
  sourceType: "campaign" | "batch" | "test";
  sourceName: string;
  status: string;
  duration: string;
  startedAtIso: string;
}

interface AgentReport {
  agentId: string;
  agentName: string;
  organizationName: string;
  agentType: string;
  conversationEngine: string;
  welcomeMessage: string;
  prompt: string;
  language: string;
  stats: { total: number; completed: number };
  calls: AgentReportCall[];
}

function fmtDateTime(iso: string): string {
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

// Status → chip colors, mirroring the in-app All Calls table.
function statusChip(status: string): { bg: string; color: string } {
  if (status === "completed") return { bg: "#dcfce7", color: "#065f46" };
  if (status === "failed" || status === "busy") return { bg: "#fee2e2", color: "#991b1b" };
  if (["no-answer", "timeout", "silence-timeout"].includes(status)) return { bg: "#fef3c7", color: "#92400e" };
  return { bg: "#e0e7ff", color: "#3730a3" };
}
const SOURCE_CHIP: Record<string, { bg: string; color: string }> = {
  batch: { bg: "#dcfce7", color: "#065f46" },
  campaign: { bg: "#e0e7ff", color: "#3730a3" },
  test: { bg: "#eef2f7", color: "#475569" }
};

export default function AgentReportPage() {
  const { agentId } = useParams();
  const [report, setReport] = useState<AgentReport | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "notfound" | "error">("loading");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let active = true;
    setStatus("loading");
    api
      .get<AgentReport>(`/public/agent-reports/${agentId}`)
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
  }, [agentId]);

  const filteredCalls = useMemo(() => {
    if (!report) return [];
    const q = query.trim().toLowerCase();
    if (!q) return report.calls;
    return report.calls.filter(
      (c) =>
        c.candidateName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
    );
  }, [report, query]);

  // Per-call report link (public candidate report), same shape the All Calls
  // table uses. Absolute so the URL in the CSV is clickable outside the app.
  const reportUrl = (callId: string) =>
    `${typeof window !== "undefined" ? window.location.origin : ""}/report/${callId}`;

  // Build a CSV from the CURRENTLY-FILTERED rows entirely in the browser (the
  // page is public and already holds all the data — no server round trip). The
  // last column is the clickable per-candidate report URL.
  function handleExport() {
    if (!report) return;
    const esc = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const headers = ["Date", "Candidate", "Mobile", "Email", "Source", "Duration", "Status", "Report URL"];
    const rows = filteredCalls.map((c) =>
      [
        fmtDateTime(c.startedAtIso),
        c.candidateName,
        c.phone,
        c.email,
        c.sourceName,
        c.duration,
        c.status,
        reportUrl(c.id)
      ]
        .map(esc)
        .join(",")
    );
    const csv = [headers.map(esc).join(","), ...rows].join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = (report.agentName || "agent").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    a.download = `${safeName}-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  return (
    <div style={pageStyle}>
      <div style={containerStyle}>
        {status === "loading" ? (
          <BrandLoader variant="inline" label="Loading agent report" />
        ) : status === "notfound" ? (
          <div style={cardStyle}>
            <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Report not found</h1>
            <p style={{ color: "#64748b", margin: 0 }}>This report link is invalid or the agent no longer exists.</p>
          </div>
        ) : status === "error" || !report ? (
          <div style={cardStyle}>
            <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Couldn&rsquo;t load report</h1>
            <p style={{ color: "#64748b", margin: 0 }}>Please refresh and try again.</p>
          </div>
        ) : (
          <>
            {/* Top bar: brand + title (left) · agent + org (right) */}
            <header style={topbarStyle}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <BarsLogo size="sm" hideLeftBars />
                <span style={{ fontSize: 18, fontWeight: 800, color: "#0f172a" }}>Agent Report</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div style={avatarStyle}><Bot size={18} /></div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#0f172a" }}>{report.agentName}</div>
                  <div style={{ fontSize: 12.5, color: "#64748b" }}>{report.organizationName}</div>
                </div>
              </div>
            </header>

            {/* Meta strip */}
            <div style={metaStripStyle}>
              <MetaChip label="Type" value={report.agentType} />
              <MetaChip label="Language" value={report.language} />
              <MetaChip label="Total calls" value={String(report.stats.total)} />
              <MetaChip label="Completed" value={String(report.stats.completed)} />
            </div>

            {/* ── SECTION 1: agent configuration ── */}
            <div style={cardStyle}>
              <h2 style={sectionTitle}><MessageSquare size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />Welcome message</h2>
              <p style={configText}>{report.welcomeMessage || "—"}</p>
            </div>

            {report.conversationEngine !== "announcement" ? (
              <div style={cardStyle}>
                <h2 style={sectionTitle}><FileText size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />Agent prompt</h2>
                <pre style={promptText}>{report.prompt || "—"}</pre>
              </div>
            ) : null}

            {/* ── SECTION 2: calls table (same shape as All Calls) ── */}
            <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "16px 20px 0", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <h2 style={{ ...sectionTitle, margin: 0 }}>Calls ({report.calls.length})</h2>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div style={searchWrapStyle}>
                    <Search size={14} style={{ color: "#94a3b8", flexShrink: 0 }} />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search candidate, phone or email…"
                      style={searchInputStyle}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleExport}
                    disabled={filteredCalls.length === 0}
                    style={{ ...exportBtnStyle, opacity: filteredCalls.length === 0 ? 0.5 : 1, cursor: filteredCalls.length === 0 ? "not-allowed" : "pointer" }}
                  >
                    <Download size={15} />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              <div style={{ overflowX: "auto", padding: "12px 20px 20px" }}>
                <div style={tableStyle}>
                  <div style={theadStyle}>
                    <span>Date</span><span>Candidate</span><span>Mobile</span><span>Email</span>
                    <span>Source</span><span>Duration</span><span>Status</span><span>Report</span>
                  </div>
                  {filteredCalls.length === 0 ? (
                    <div style={{ padding: "18px 0", color: "#94a3b8", fontSize: 14 }}>
                      {report.calls.length === 0 ? "This agent has no calls yet." : `No calls match “${query}”.`}
                    </div>
                  ) : (
                    filteredCalls.map((c) => {
                      const sc = statusChip(c.status);
                      const src = SOURCE_CHIP[c.sourceType] ?? SOURCE_CHIP.test;
                      return (
                        <div key={c.id} style={trowStyle}>
                          <span style={{ color: "#64748b" }}>{fmtDateTime(c.startedAtIso)}</span>
                          <span style={strong}>{c.candidateName}</span>
                          <span>{c.phone}</span>
                          <span style={{ color: "#94a3b8" }}>{c.email}</span>
                          <span><span style={{ ...chip, background: src.bg, color: src.color }}>{c.sourceName}</span></span>
                          <span>{c.duration}</span>
                          <span><span style={{ ...chip, background: sc.bg, color: sc.color }}>{c.status}</span></span>
                          <span>
                            <a
                              href={reportUrl(c.id)}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={reportLinkStyle}
                            >
                              <span>Report</span>
                              <ExternalLink size={12} />
                            </a>
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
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

const pageStyle: CSSProperties = { height: "100vh", overflowY: "auto", background: "#f5f7fb", padding: "28px 16px", colorScheme: "light" };
const containerStyle: CSSProperties = { maxWidth: 1280, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 };
const topbarStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 14, padding: "14px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", boxShadow: "0 1px 2px rgba(0,0,0,0.04)" };
const avatarStyle: CSSProperties = { width: 38, height: 38, borderRadius: 10, background: "#eef2ff", color: "#4338ca", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
const metaStripStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 12, padding: "10px 16px", display: "flex", gap: 22, flexWrap: "wrap", boxShadow: "0 1px 2px rgba(0,0,0,0.04)" };
const cardStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 14, padding: 20, boxShadow: "0 1px 2px rgba(0,0,0,0.04)" };
const sectionTitle: CSSProperties = { fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "#64748b", margin: "0 0 8px" };
const configText: CSSProperties = { fontSize: 14, lineHeight: 1.6, color: "#334155", margin: 0, whiteSpace: "pre-wrap" };
const promptText: CSSProperties = { fontSize: 12.5, lineHeight: 1.55, color: "#334155", margin: 0, whiteSpace: "pre-wrap", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", maxHeight: 320, overflow: "auto" };
const searchWrapStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8, border: "1px solid #e6eaf0", borderRadius: 10, padding: "7px 12px", minWidth: 260 };
const searchInputStyle: CSSProperties = { border: "none", outline: "none", background: "transparent", fontSize: 13, color: "#0f172a", width: "100%" };
const tableStyle: CSSProperties = { minWidth: 980, display: "flex", flexDirection: "column" };
const gridCols = "1fr 1.1fr 1fr 1.3fr 0.9fr 0.7fr 0.8fr 0.7fr";
const theadStyle: CSSProperties = { display: "grid", gridTemplateColumns: gridCols, gap: 12, padding: "8px 0", borderBottom: "2px solid #eef0f3", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "#94a3b8" };
const trowStyle: CSSProperties = { display: "grid", gridTemplateColumns: gridCols, gap: 12, padding: "10px 0", borderBottom: "1px solid #f2f4f7", fontSize: 13, color: "#334155", alignItems: "center" };
const strong: CSSProperties = { fontWeight: 600, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const chip: CSSProperties = { display: "inline-block", padding: "2px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600 };
const exportBtnStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid #e6eaf0", borderRadius: 10, background: "#f0f7ff", color: "#2563eb", fontSize: 13, fontWeight: 600, padding: "8px 14px", whiteSpace: "nowrap" };
const reportLinkStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 4, color: "#2563eb", fontSize: 12.5, fontWeight: 600, textDecoration: "none" };
