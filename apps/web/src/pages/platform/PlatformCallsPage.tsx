import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowLeft, ShieldCheck, Search, Download, ExternalLink } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";
import { Card } from "@/components/ui/Card";
import { BrandLoader } from "@/components/ui/BrandLoader";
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

  // Download EVERY row matching the CURRENT filters (search / agents / status /
  // organizations) as CSV — not just the visible page.
  async function handleExport() {
    setExporting(true);
    try {
      const res = await api.get("/platform/calls/export", {
        params: {
          ...(search ? { search } : {}),
          ...(status ? { status } : {}),
          ...(orgIds.length > 0 ? { orgIds: orgIds.join(",") } : {}),
          ...(agentIds.length > 0 ? { agentIds: agentIds.join(",") } : {})
        },
        responseType: "blob"
      });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `all-calls-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success("CSV exported.");
    } catch {
      toast.error("Export failed. Please try again.");
    } finally {
      setExporting(false);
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

      {isLoading ? <BrandLoader variant="inline" label="Loading calls" /> : null}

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
              <span>Report</span>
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
                <span>
                  <a
                    href={`/report/${c.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="plat-report-link"
                  >
                    <ExternalLink size={13} />
                    <span>Report</span>
                  </a>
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
