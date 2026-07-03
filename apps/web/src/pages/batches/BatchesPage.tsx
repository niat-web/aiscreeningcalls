import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Plus,
  Package,
  CheckCircle,
  XCircle,
  Loader,
  Eye,
  Rocket,
  Pause,
  Play,
  Pencil,
  Trash2
} from "lucide-react";
import { RowActionMenu } from "@/components/ui/RowActionMenu";
import { formatAbsoluteDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { BrandLoader } from "@/components/ui/BrandLoader";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSearch } from "@/components/ui/ListSearch";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  useBatches,
  useDeleteBatch,
  usePauseBatch,
  useResumeBatch
} from "@/hooks/useBatches";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/Toast";
import type { BatchRecord, UserRole } from "@/types";

function statusKey(status: string): "draft" | "active" | "paused" | "completed" {
  const s = status.toLowerCase();
  if (s === "active" || s === "running") return "active";
  if (s === "paused") return "paused";
  if (s === "completed") return "completed";
  return "draft";
}

function statusTone(status: string): "success" | "info" | "warning" | "neutral" {
  switch (statusKey(status)) {
    case "active": return "info";
    case "completed": return "success";
    case "paused": return "warning";
    default: return "neutral";
  }
}

// ─── Role-based permissions for batch CRUD ────────────────────────────
// Mirrors backend requireRoles + status guards in batches.routes.ts:
// - admin / manager: full CRUD + start/pause/resume
// - recruiter: create / edit / start/pause/resume, but NO delete
// - viewer: read-only

function canEdit(role: UserRole, status: string): boolean {
  if (role === "viewer") return false;
  return statusKey(status) !== "active";
}

function canDelete(role: UserRole, status: string): boolean {
  if (role !== "admin" && role !== "manager") return false;
  return statusKey(status) !== "active";
}

function canLaunch(role: UserRole, status: string): boolean {
  if (role === "viewer") return false;
  const k = statusKey(status);
  return k === "draft" || k === "paused";
}

function canPause(role: UserRole, status: string): boolean {
  if (role === "viewer") return false;
  return statusKey(status) === "active";
}

function canResume(role: UserRole, status: string): boolean {
  if (role === "viewer") return false;
  return statusKey(status) === "paused";
}

export default function BatchesPage() {
  const role = useAuthStore((s) => s.role);
  // URL-synced pagination + filter state.
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const pageSize = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") ?? "50", 10)));
  const searchQuery = searchParams.get("search") ?? "";
  const statusFilter = searchParams.get("status") ?? "";

  function updateParams(next: Record<string, string | number | null>): void {
    const sp = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(next)) {
      if (v == null || v === "" || v === 0) sp.delete(k);
      else sp.set(k, String(v));
    }
    setSearchParams(sp, { replace: true });
  }

  // Debounced search input — see CallHistoryPage for the same pattern.
  const [searchInput, setSearchInput] = useState(searchQuery);
  useEffect(() => {
    setSearchInput(searchQuery);
  }, [searchQuery]);
  useEffect(() => {
    const id = setTimeout(() => {
      if (searchInput !== searchQuery) updateParams({ search: searchInput, page: 1 });
    }, 300);
    return () => clearTimeout(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const { data, isLoading } = useBatches({
    page,
    limit: pageSize,
    search: searchQuery || undefined,
    status: statusFilter || undefined
  });
  const batches = data?.rows ?? [];
  const total = data?.total ?? 0;

  const pauseBatch = usePauseBatch();
  const resumeBatch = useResumeBatch();
  const deleteBatch = useDeleteBatch();
  const [pendingDelete, setPendingDelete] = useState<BatchRecord | null>(null);
  // Quick "filter to one batch" selector (searchable, scrollable).
  const [batchFilter, setBatchFilter] = useState("");
  const navigate = useNavigate();

  const batchOptions = batches.map((b) => ({ value: b.id, label: b.name }));
  const visibleBatches = batchFilter ? batches.filter((b) => b.id === batchFilter) : batches;

  // Stat aggregates: org-wide numbers from the server when available;
  // otherwise sum the visible page (older API responses) and keep the
  // "(page)" label so the cards aren't misread as org-wide. The total card
  // always shows the full filtered count from the server.
  const orgStats = data?.stats;
  const successCount = orgStats?.successCount ?? batches.reduce((s, b) => s + b.successCount, 0);
  const failedCount = orgStats?.failedCount ?? batches.reduce((s, b) => s + b.failedCount, 0);
  const totalItems = orgStats?.totalItems ?? batches.reduce((s, b) => s + b.totalItems, 0);
  const pageSuffix = orgStats ? "" : " (page)";

  function handlePause(batchId: string) {
    pauseBatch.mutate(batchId, {
      onError: () => toast.error("Failed to pause batch.")
    });
  }

  function handleResume(batchId: string) {
    resumeBatch.mutate(batchId, {
      onError: () => toast.error("Failed to resume batch.")
    });
  }

  function handleConfirmDelete() {
    if (!pendingDelete) return;
    deleteBatch.mutate(pendingDelete.id, {
      onSuccess: () => setPendingDelete(null),
      onError: () => {
        setPendingDelete(null);
        toast.error("Failed to delete batch.");
      }
    });
  }

  return (
    <div className="page-stack page-compact">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title="Batches" subtitle="One-off CSV-driven bulk screening batches" />
        {role !== "viewer" ? (
          <Link to="/batches/new">
            <Button variant="primary"><Plus size={14} /> Upload Batch</Button>
          </Link>
        ) : null}
      </div>

      <div className="ch-stats">
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Package size={16} /></div>
          <div><div className="ch-stat__value">{total.toLocaleString()}</div><div className="ch-stat__label">Total Batches</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><CheckCircle size={16} /></div>
          <div><div className="ch-stat__value">{successCount}</div><div className="ch-stat__label">{`Successful${pageSuffix}`}</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--red"><XCircle size={16} /></div>
          <div><div className="ch-stat__value">{failedCount}</div><div className="ch-stat__label">{`Failed${pageSuffix}`}</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><Loader size={16} /></div>
          <div><div className="ch-stat__value">{totalItems}</div><div className="ch-stat__label">{`Contacts${pageSuffix}`}</div></div>
        </div>
      </div>

      <div className="ch-filters" style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <ListSearch
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search batches by name or from-number..."
          />
        </div>
        <div style={{ flexShrink: 0 }}>
          <SearchableSelect
            value={batchFilter}
            onChange={setBatchFilter}
            options={batchOptions}
            allLabel="All batches"
            placeholder="Search batches…"
            visibleRows={6}
            width={360}
          />
        </div>
        <Select
          value={statusFilter}
          onChange={(e) => updateParams({ status: e.target.value, page: 1 })}
          style={{ width: 140, flexShrink: 0 }}
        >
          <option value="">All status</option>
          <option value="draft">Draft</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="completed">Completed</option>
        </Select>
      </div>

      {isLoading ? <BrandLoader variant="inline" label="Loading batches" /> : null}
      {!isLoading && visibleBatches.length === 0 ? (
        <EmptyState
          title={searchQuery || statusFilter || batchFilter ? "No batches match" : "No batches yet"}
          description={
            searchQuery || statusFilter || batchFilter
              ? "Try a different search query or status filter."
              : "Upload a CSV batch to start bulk screening calls."
          }
        />
      ) : null}

      {!isLoading && visibleBatches.length > 0 ? (
        <Card className="form-card table-card">
          <div className="data-table data-table--batches">
            <div className="data-table__head">
              <span>Batch</span>
              <span>Status</span>
              <span>Progress</span>
              <span>Success</span>
              <span>Failed</span>
              <span>Created</span>
              <span style={{ textAlign: "right" }}>Actions</span>
            </div>
            {visibleBatches.map((batch) => {
              const key = statusKey(batch.status);
              const pct = batch.totalItems > 0
                ? Math.round((batch.processedItems / batch.totalItems) * 100)
                : 0;

              const menuItems = [
                {
                  label: "View",
                  icon: <Eye size={13} />,
                  onSelect: () => navigate(`/batches/${batch.id}/overview`)
                },
                ...(canLaunch(role, batch.status) && key === "draft"
                  ? [
                      {
                        label: "Launch",
                        icon: <Rocket size={13} />,
                        onSelect: () => navigate(`/batches/${batch.id}/overview`)
                      }
                    ]
                  : []),
                ...(canPause(role, batch.status)
                  ? [
                      {
                        label: "Pause",
                        icon: <Pause size={13} />,
                        onSelect: () => handlePause(batch.id),
                        disabled: pauseBatch.isPending
                      }
                    ]
                  : []),
                ...(canResume(role, batch.status)
                  ? [
                      {
                        label: "Resume",
                        icon: <Play size={13} />,
                        onSelect: () => handleResume(batch.id),
                        disabled: resumeBatch.isPending
                      }
                    ]
                  : []),
                ...(canEdit(role, batch.status)
                  ? [
                      {
                        label: "Edit",
                        icon: <Pencil size={13} />,
                        onSelect: () =>
                          navigate(`/batches/${batch.id}/overview?edit=1`)
                      }
                    ]
                  : []),
                ...(canDelete(role, batch.status)
                  ? [
                      {
                        label: "Delete",
                        icon: <Trash2 size={13} />,
                        danger: true,
                        onSelect: () => setPendingDelete(batch)
                      }
                    ]
                  : [])
              ];

              return (
                <div
                  key={batch.id}
                  className="data-table__row data-table__row--clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/batches/${batch.id}/overview`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigate(`/batches/${batch.id}/overview`);
                    }
                  }}
                >
                  <div className="batch-row__name">
                    <strong>{batch.name}</strong>
                    <span>{batch.agentName} · {batch.telephonyProvider}</span>
                  </div>

                  <span>
                    <StatusBadge tone={statusTone(batch.status)}>{batch.status}</StatusBadge>
                  </span>

                  <div className="batch-row__progress-cell">
                    <div className="batch-row__progress-track">
                      <div
                        className={`batch-row__progress-fill batch-row__progress-fill--${key}`}
                        style={{ width: `${pct}%` }}
                        aria-hidden="true"
                      />
                    </div>
                    <span className="batch-row__progress-label">
                      {batch.processedItems} / {batch.totalItems} · {pct}%
                    </span>
                  </div>

                  <span className="batch-row__metric batch-row__metric--success">
                    {batch.successCount}
                  </span>

                  <span className="batch-row__metric batch-row__metric--failed">
                    {batch.failedCount}
                  </span>

                  <span className="batch-row__date" title={batch.createdAt}>
                    {formatAbsoluteDateTime(batch.createdAt)}
                  </span>

                  <div
                    className="batch-row__actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <RowActionMenu items={menuItems} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Only render the pagination strip when there's actually more than
          one page worth of batches — keeps the page clean for small lists. */}
      {!isLoading && total > pageSize ? (
        <Card style={{ padding: 0 }}>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            visibleCount={batches.length}
            onPageChange={(next) => updateParams({ page: next })}
            onPageSizeChange={(next) => updateParams({ limit: next, page: 1 })}
            compact
          />
        </Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        tone="danger"
        title={`Delete ${pendingDelete?.name || "this batch"}?`}
        description="This will remove the batch and its uploaded items. Calls already placed remain in Call History. This cannot be undone."
        confirmLabel="Delete batch"
        cancelLabel="Cancel"
        isLoading={deleteBatch.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
