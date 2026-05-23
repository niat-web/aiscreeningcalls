import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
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
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListSearch } from "@/components/ui/ListSearch";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { Select } from "@/components/ui/Select";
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

  // Stat aggregates are computed over the visible page only. The total card
  // shows the full filtered count from the server.
  const successCount = batches.reduce((s, b) => s + b.successCount, 0);
  const failedCount = batches.reduce((s, b) => s + b.failedCount, 0);
  const totalItems = batches.reduce((s, b) => s + b.totalItems, 0);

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
    <div className="page-stack">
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
          <div><div className="ch-stat__value">{successCount}</div><div className="ch-stat__label">Successful (page)</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--red"><XCircle size={16} /></div>
          <div><div className="ch-stat__value">{failedCount}</div><div className="ch-stat__label">Failed (page)</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><Loader size={16} /></div>
          <div><div className="ch-stat__value">{totalItems}</div><div className="ch-stat__label">Contacts (page)</div></div>
        </div>
      </div>

      <div style={{ display: "flex", gap: 12 }}>
        <ListSearch
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search batches by name or from-number..."
        />
        <Select
          value={statusFilter}
          onChange={(e) => updateParams({ status: e.target.value, page: 1 })}
        >
          <option value="">All status</option>
          <option value="draft">Draft</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="completed">Completed</option>
        </Select>
      </div>

      {isLoading ? <Card className="form-card">Loading batches...</Card> : null}
      {!isLoading && batches.length === 0 ? (
        <EmptyState
          title={searchQuery || statusFilter ? "No batches match" : "No batches yet"}
          description={
            searchQuery || statusFilter
              ? "Try a different search query or status filter."
              : "Upload a CSV batch to start bulk screening calls."
          }
        />
      ) : null}

      <div className="batch-list">
        {batches.map((batch) => {
          const key = statusKey(batch.status);
          const pct = batch.totalItems > 0
            ? Math.round((batch.processedItems / batch.totalItems) * 100)
            : 0;

          return (
            <Card key={batch.id} className={`batch-card batch-card--${key}`}>
              <div className="batch-card__head">
                <div className={`batch-card__icon batch-card__icon--${key}`}>
                  <Package size={18} />
                </div>
                <div className="batch-card__title">
                  <div className="batch-card__name">{batch.name}</div>
                  <div className="batch-card__meta">
                    <span>{batch.agentName}</span>
                    <span className="batch-card__meta-dot">·</span>
                    <span>{batch.telephonyProvider}</span>
                  </div>
                </div>
                <StatusBadge tone={statusTone(batch.status)}>{batch.status}</StatusBadge>
              </div>

              <div className="batch-card__body">
                <div className="batch-card__progress">
                  <div className="batch-card__progress-track">
                    <div
                      className={`batch-card__progress-fill batch-card__progress-fill--${key}`}
                      style={{ width: `${pct}%` }}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="batch-card__progress-label">
                    <strong>{batch.processedItems}</strong>
                    <span>of</span>
                    <strong>{batch.totalItems}</strong>
                    <span>processed · {pct}%</span>
                  </div>
                </div>

                <div className="batch-card__stats">
                  <div className="batch-card__stat">
                    <span className="batch-card__stat-num">{batch.successCount}</span>
                    <span className="batch-card__stat-dot batch-card__stat-dot--success" />
                    <span className="batch-card__stat-label">Success</span>
                  </div>
                  <div className="batch-card__stat">
                    <span className="batch-card__stat-num">{batch.failedCount}</span>
                    <span className="batch-card__stat-dot batch-card__stat-dot--failed" />
                    <span className="batch-card__stat-label">Failed</span>
                  </div>
                </div>

                <div className="batch-card__actions">
                  <Link to={`/batches/${batch.id}/overview`}>
                    <Button title="View details">
                      <Eye size={13} />
                      <span>View</span>
                    </Button>
                  </Link>

                  {canLaunch(role, batch.status) && key === "draft" ? (
                    <Link to={`/batches/${batch.id}/overview`}>
                      <Button variant="primary" title="Upload CSV and launch">
                        <Rocket size={13} />
                        <span>Launch</span>
                      </Button>
                    </Link>
                  ) : null}

                  {canPause(role, batch.status) ? (
                    <Button
                      title="Pause batch"
                      onClick={() => handlePause(batch.id)}
                      disabled={pauseBatch.isPending}
                    >
                      <Pause size={13} />
                      <span>Pause</span>
                    </Button>
                  ) : null}

                  {canResume(role, batch.status) ? (
                    <Button
                      variant="primary"
                      title="Resume batch"
                      onClick={() => handleResume(batch.id)}
                      disabled={resumeBatch.isPending}
                    >
                      <Play size={13} />
                      <span>Resume</span>
                    </Button>
                  ) : null}

                  {canEdit(role, batch.status) ? (
                    <Link to={`/batches/${batch.id}/overview?edit=1`}>
                      <Button title="Edit batch" className="batch-card__icon-btn" aria-label="Edit">
                        <Pencil size={13} />
                      </Button>
                    </Link>
                  ) : null}

                  {canDelete(role, batch.status) ? (
                    <Button
                      title="Delete batch"
                      className="batch-card__icon-btn batch-card__icon-btn--danger"
                      aria-label="Delete"
                      onClick={() => setPendingDelete(batch)}
                    >
                      <Trash2 size={13} />
                    </Button>
                  ) : null}
                </div>
              </div>
            </Card>
          );
        })}
      </div>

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
