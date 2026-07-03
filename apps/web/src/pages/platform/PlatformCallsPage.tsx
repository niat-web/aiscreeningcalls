import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowLeft, ShieldCheck, Search, Download, FileText } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { Pagination } from "@/components/ui/Pagination";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformCalls, usePlatformAgentOptions, usePlatformOrganizations } from "@/hooks/usePlatform";

// Call status → badge tone. Backend returns raw lowercase statuses.
function statusTone(status: string): "success" | "danger" | "warning" | "info" | "neutral" {
  switch (status) {
    case "completed":
      return "success";
    case "failed":
    case "busy":
      return "danger";
    case "queued":
    case "ringing":
    case "in-progress":
      return "info";
    case "no-answer":
    case "timeout":
    case "silence-timeout":
      return "warning";
    default:
      return "neutral";
  }
}

const SOURCE_TONE: Record<string, "info" | "success" | "neutral"> = {
  campaign: "info",
  batch: "success",
  test: "neutral"
};

// A CSV report generated this session, with a live object-URL download link.
interface GeneratedReport {
  id: string;
  filename: string;
  blobUrl: string;
  rowCount: number;
  label: string;
  at: string;
}

// 95 → "1m 35s", 12 → "0m 12s"; null/0 (never connected) → "--".
function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return "--";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export default function PlatformCallsPage() {
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [agentIds, setAgentIds] = useState<string[]>([]);
  const [orgIds, setOrgIds] = useState<string[]>([]);

  const { data, isLoading } = usePlatformCalls({ page, limit: pageSize, search, status, orgIds, agentIds });
  // Options for the two filter dropdowns (searchable multi-selects).
  const { data: agentOptions = [] } = usePlatformAgentOptions();
  const { data: orgOptions = [] } = usePlatformOrganizations();

  // Guard: super-admins only.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const rows = data?.rows ?? [];

  function applySearch(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  const [exporting, setExporting] = useState(false);
  const [reporting, setReporting] = useState(false);
  // Session-only list of generated reports, each with a live download link.
  // Cleared on refresh (no server storage) — a running tally of what you've
  // pulled this visit, so you don't lose a filtered export before saving it.
  const [reports, setReports] = useState<GeneratedReport[]>([]);

  // Fetch the CSV for the CURRENT filters and return a { blobUrl, filename,
  // rowCount, label } descriptor. Shared by Export (immediate download) and
  // Report (adds a download row to the table).
  async function fetchCsvReport(): Promise<GeneratedReport | null> {
    const res = await api.get("/platform/calls/export", {
      params: {
        ...(search ? { search } : {}),
        ...(status ? { status } : {}),
        ...(orgIds.length > 0 ? { orgIds: orgIds.join(",") } : {}),
        ...(agentIds.length > 0 ? { agentIds: agentIds.join(",") } : {})
      },
      responseType: "blob"
    });
    const blob = res.data as Blob;
    const text = await blob.text();
    // Row count = lines minus the header (empty file → 0).
    const rowCount = Math.max(0, text.trim() ? text.trim().split(/\r?\n/).length - 1 : 0);
    // A short human label describing which filters were active.
    const parts: string[] = [];
    if (orgIds.length) parts.push(`${orgIds.length} org${orgIds.length > 1 ? "s" : ""}`);
    else parts.push("all orgs");
    if (agentIds.length) parts.push(`${agentIds.length} agent${agentIds.length > 1 ? "s" : ""}`);
    if (status) parts.push(status);
    if (search) parts.push(`"${search}"`);
    const stamp = new Date();
    return {
      id: `${stamp.getTime()}`,
      filename: `all-calls-${stamp.toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`,
      blobUrl: URL.createObjectURL(blob),
      rowCount,
      label: parts.join(" · "),
      at: stamp.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    };
  }

  function triggerDownload(r: GeneratedReport) {
    const a = document.createElement("a");
    a.href = r.blobUrl;
    a.download = r.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // Export = fetch + immediate download (no table row).
  async function handleExport() {
    setExporting(true);
    try {
      const r = await fetchCsvReport();
      if (r) {
        triggerDownload(r);
        // Free the object URL — export doesn't keep a link around.
        setTimeout(() => URL.revokeObjectURL(r.blobUrl), 10_000);
        toast.success("CSV exported.");
      }
    } catch {
      toast.error("Export failed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  // Report = fetch + add a persistent (session) download row to the table.
  async function handleReport() {
    setReporting(true);
    try {
      const r = await fetchCsvReport();
      if (r) {
        setReports((prev) => [r, ...prev].slice(0, 20)); // keep newest 20
        toast.success(`Report ready — ${r.rowCount.toLocaleString()} row(s).`);
      }
    } catch {
      toast.error("Report failed. Please try again.");
    } finally {
      setReporting(false);
    }
  }

  return (
    <div className="page-stack page-compact">
      <Link to="/platform" className="back-link">
        <ArrowLeft size={15} />
        <span>Back to Platform</span>
      </Link>
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="All Calls"
          subtitle="Every call across all organizations — batches, campaigns and test calls"
        />
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Button onClick={handleReport} disabled={reporting || isLoading}>
            <FileText size={14} />
            <span>{reporting ? "Generating…" : "Report"}</span>
          </Button>
          <Button onClick={handleExport} disabled={exporting || isLoading}>
            <Download size={14} />
            <span>{exporting ? "Exporting…" : "Export CSV"}</span>
          </Button>
          <span className="plat-superadmin-tag">
            <ShieldCheck size={13} />
            <span>Super-admin</span>
          </span>
        </div>
      </div>

      {reports.length > 0 ? (
        <Card className="form-card">
          <div className="plat-reports">
            <div className="plat-reports__title">Generated reports</div>
            {reports.map((r) => (
              <div key={r.id} className="plat-reports__row">
                <FileText size={15} className="plat-reports__icon" />
                <div className="plat-reports__meta">
                  <span className="plat-reports__name">{r.filename}</span>
                  <span className="plat-reports__sub">
                    {r.rowCount.toLocaleString()} rows · {r.label} · {r.at}
                  </span>
                </div>
                <button
                  type="button"
                  className="plat-reports__download"
                  onClick={() => triggerDownload(r)}
                >
                  <Download size={14} />
                  <span>Download</span>
                </button>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="form-card">
        <div className="ch-filters ch-filters--platform-calls">
          <form onSubmit={applySearch} className="search-field" style={{ flex: 1 }}>
            <Search size={15} className="search-field__icon" />
            <Input
              placeholder="Search candidate name, phone or email…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </form>
          <MultiSelect
            className="plat-calls-filter"
            values={agentIds}
            options={agentOptions.map((a) => ({ value: a.id, label: a.name, hint: a.organizationName }))}
            onChange={(next) => {
              setPage(1);
              setAgentIds(next);
            }}
            placeholder="All agents"
            ariaLabel="Filter by agents"
            emptyText="No agents"
          />
          <Select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="no-answer">No answer</option>
            <option value="busy">Busy</option>
            <option value="timeout">Timeout</option>
            <option value="in-progress">In progress</option>
            <option value="queued">Queued</option>
          </Select>
          <MultiSelect
            className="plat-calls-filter"
            values={orgIds}
            options={orgOptions.map((o) => ({ value: o.id, label: o.name }))}
            onChange={(next) => {
              setPage(1);
              setOrgIds(next);
            }}
            placeholder="All organizations"
            ariaLabel="Filter by organizations"
            emptyText="No organizations"
          />
        </div>
      </Card>

      {isLoading ? <Card className="form-card">Loading calls…</Card> : null}

      {!isLoading && rows.length === 0 ? (
        <EmptyState
          title="No calls found"
          description={search || status || agentIds.length > 0 || orgIds.length > 0 ? "No calls match the current filters." : "Calls will appear here as organizations run batches, campaigns and test calls."}
        />
      ) : null}

      {!isLoading && rows.length > 0 ? (
        <Card className="form-card plat-table-card">
          <div className="data-table data-table--platform-calls">
            <div className="data-table__head">
              <span>Organization</span>
              <span>Agent</span>
              <span>Candidate</span>
              <span>Mobile</span>
              <span>Email</span>
              <span>Source</span>
              <span>Duration</span>
              <span>Status</span>
            </div>
            {rows.map((c) => (
              <div key={c.id} className="data-table__row">
                <span className="plat-cell-strong">{c.organizationName}</span>
                <span>{c.agentName}</span>
                <span>{c.candidateName}</span>
                <span>{c.phone}</span>
                <span className="plat-cell-muted">{c.email}</span>
                <span>
                  <StatusBadge tone={SOURCE_TONE[c.sourceType] ?? "neutral"}>{c.sourceName}</StatusBadge>
                </span>
                <span>{formatDuration(c.durationSeconds)}</span>
                <span>
                  <StatusBadge tone={statusTone(c.status)}>{c.status}</StatusBadge>
                </span>
              </div>
            ))}
          </div>

          <Pagination
            page={page}
            pageSize={pageSize}
            total={data?.total}
            visibleCount={rows.length}
            pageSizeOptions={[25, 50, 100]}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next);
              setPage(1);
            }}
          />
        </Card>
      ) : null}
    </div>
  );
}
