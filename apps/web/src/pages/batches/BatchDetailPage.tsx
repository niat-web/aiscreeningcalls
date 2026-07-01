import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Download, FileText, Pause, Pencil, Play, RefreshCw, Rocket, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { EmbeddedRatingsTable } from "@/components/ratings/EmbeddedRatingsTable";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { QueryState } from "@/components/ui/QueryState";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  useBatch,
  useBatchItems,
  useDeleteBatch,
  usePauseBatch,
  useResumeBatch,
  useRetryBatch,
  useStartBatch,
  useUpdateBatch,
  useUploadBatchItems
} from "@/hooks/useBatches";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/Toast";
import type { BatchRecord, CallRecord, UserRole } from "@/types";

interface BatchDetailPageProps {
  tab: "overview" | "items";
}

function batchApiMessage(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback
  );
}

function statusKey(status?: string): "draft" | "active" | "paused" | "completed" {
  const s = (status ?? "").toLowerCase();
  if (s === "active" || s === "running") return "active";
  if (s === "paused") return "paused";
  if (s === "completed") return "completed";
  return "draft";
}

function canEdit(role: UserRole, status?: string) {
  if (role === "viewer") return false;
  return statusKey(status) !== "active";
}
function canDelete(role: UserRole, status?: string) {
  if (role !== "admin" && role !== "manager") return false;
  return statusKey(status) !== "active";
}
function canLaunch(role: UserRole, status?: string) {
  if (role === "viewer") return false;
  const k = statusKey(status);
  return k === "draft" || k === "paused";
}
function canPause(role: UserRole, status?: string) {
  if (role === "viewer") return false;
  return statusKey(status) === "active";
}
function canResume(role: UserRole, status?: string) {
  if (role === "viewer") return false;
  return statusKey(status) === "paused";
}

function statusBadgeTone(status: CallRecord["status"]): "success" | "danger" | "warning" | "info" | "neutral" {
  switch (status) {
    case "Completed": return "success";
    case "Failed": return "danger";
    case "Running": return "info";
    case "No Answer": return "warning";
    case "Pending": return "neutral";
    case "Queued": return "info";
    default: return "neutral";
  }
}

// A call that hasn't actually connected yet must never show talk-time. A
// re-queued retry can still carry the previous attempt's duration in the DB,
// which would render as a misleading "Queued · 0m 7s". Blank the duration for
// any non-terminal status so the row reads "—" until it really connects.
function displayDuration(item: CallRecord): string {
  if (item.status === "Queued" || item.status === "Pending") return "—";
  return item.duration || "—";
}

// Parse the "Nm Ms" duration string the API returns (formatDuration in
// viewModels.ts produces strings like "0m 44s" / "12m 5s"). Returns 0 for
// anything unparseable so dashes and nulls don't poison the sum.
function parseDurationSeconds(s: string | null | undefined): number {
  if (!s) return 0;
  const m = /(\d+)\s*m\s*(\d+)\s*s/.exec(s);
  if (!m) return 0;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}

// Format a total seconds count as "Hh Mm Ss" — collapses leading zero units
// so short batches read as "12m 5s" and long ones as "1h 23m 5s".
function formatTotalDuration(totalSeconds: number): string {
  if (totalSeconds <= 0) return "0s";
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

// CSV cell escape — wraps in quotes if the value contains commas, quotes, or
// newlines; doubles up any embedded quotes per RFC 4180.
function csvCell(value: unknown): string {
  if (value == null) return "";
  const s = String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// Trigger a browser download of the given CSV text under the given filename.
function downloadCsv(filename: string, csv: string): void {
  // Prepend BOM so Excel opens UTF-8 names correctly (Hindi/Tamil etc.).
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function batchBadgeTone(status?: string): "success" | "info" | "warning" | "neutral" {
  switch (statusKey(status)) {
    case "active": return "info";
    case "completed": return "success";
    case "paused": return "warning";
    default: return "neutral";
  }
}

export default function BatchDetailPage({ tab }: BatchDetailPageProps) {
  const navigate = useNavigate();
  const { batchId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = useAuthStore((s) => s.role);
  const { data: batch, isLoading, isError, refetch } = useBatch(batchId, {
    // Live header stats: poll every 5s while the batch is actively dialing;
    // stop once it's draft/paused/completed.
    refetchInterval: (query) => (statusKey(query.state.data?.status) === "active" ? 5000 : false)
  });
  const { data: items = [], isLoading: itemsLoading } = useBatchItems(
    batchId,
    statusKey(batch?.status) === "active"
  );
  const startBatch = useStartBatch();
  const uploadBatchItems = useUploadBatchItems();
  const updateBatch = useUpdateBatch();
  const deleteBatch = useDeleteBatch();
  const pauseBatch = usePauseBatch();
  const resumeBatch = useResumeBatch();
  const retryBatch = useRetryBatch();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  // Items already saved in the DB for this batch (regardless of status).
  // We use this count to know whether the user has uploaded anything yet
  // — controls the Launch Batch button enablement.
  const pendingItemsCount = useMemo(
    () => items.filter((i) => i.status === "Pending").length,
    [items]
  );

  // How many calls didn't reach the candidate (failed / no answer / etc).
  // Used to enable + label the Retry button. The CallRecord status comes
  // through as the presented title-cased string ("No Answer"/"Failed"/etc).
  const retryableCount = useMemo(
    () =>
      items.filter((i) => ["Failed", "No Answer", "Busy", "Timeout"].includes(i.status)).length,
    [items]
  );

  // Cumulative call airtime across the WHOLE batch. Prefer the server-computed
  // total (summed over every call, regardless of batch size) — the client-side
  // sum below only sees the /items list, which is capped at 500 rows ordered by
  // startedAt, so a large batch's completed calls fall outside the window and
  // the total reads 0s. Fall back to the client sum only when the server field
  // is absent (older API / create/update responses).
  const totalDurationLabel = useMemo(() => {
    if (typeof batch?.totalDurationSeconds === "number") {
      return formatTotalDuration(batch.totalDurationSeconds);
    }
    const totalSeconds = items.reduce((sum, i) => sum + parseDurationSeconds(i.duration), 0);
    return formatTotalDuration(totalSeconds);
  }, [batch?.totalDurationSeconds, items]);

  // Allow ?edit=1 from the list page to auto-open the edit dialog.
  useEffect(() => {
    if (searchParams.get("edit") === "1" && batch && canEdit(role, batch.status)) {
      setIsEditOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete("edit");
      setSearchParams(next, { replace: true });
    }
  }, [batch, role, searchParams, setSearchParams]);

  const subtitle = useMemo(() => {
    if (!batch) return "Loading batch details";
    return `${batch.agentName} · ${batch.telephonyProvider}`;
  }, [batch]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setCsvFile(file);
    // Auto-save the uploaded CSV to the DB as pending items, so the user can
    // see them in the Items tab BEFORE launching. This matches the user's
    // mental model: "uploading the file = saving it."
    if (file && batchId) {
      uploadBatchItems.mutate(
        { batchId, file },
        {
          onSuccess: (result) => {
            toast.success(result.message);
          },
          onError: (err) => {
            toast.error(batchApiMessage(err, "Failed to upload items."));
            setCsvFile(null);
            if (fileInputRef.current) fileInputRef.current.value = "";
          }
        }
      );
    }
  }

  function handleClearFile(e: React.MouseEvent) {
    e.stopPropagation();
    setCsvFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleLaunch() {
    if (!batchId) return;
    // Items have already been saved to the DB via the auto-upload in
    // handleFileChange, so we never resend the file here. /start with no
    // body enqueues all rows currently marked "pending".
    if (pendingItemsCount === 0) {
      toast.error(
        uploadBatchItems.isPending
          ? "Items are still uploading, please wait."
          : "Please upload a CSV file first."
      );
      return;
    }
    startBatch.mutate(
      { batchId },
      {
        onSuccess: (result) => {
          toast.success(result.message);
          setCsvFile(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
        },
        onError: (err) => toast.error(batchApiMessage(err, "Failed to launch batch."))
      }
    );
  }

  function handlePause() {
    if (!batchId) return;
    pauseBatch.mutate(batchId, {
      onError: () => toast.error("Failed to pause batch.")
    });
  }

  function handleResume() {
    if (!batchId) return;
    resumeBatch.mutate(batchId, {
      onError: (err) => toast.error(batchApiMessage(err, "Failed to resume batch."))
    });
  }

  function handleRetry() {
    if (!batchId) return;
    retryBatch.mutate(batchId, {
      onSuccess: (result) => toast.success(result.message),
      onError: (err) => toast.error(batchApiMessage(err, "Failed to retry batch."))
    });
  }

  function handleConfirmDelete() {
    if (!batchId) return;
    deleteBatch.mutate(batchId, {
      onSuccess: () => {
        setIsDeleteOpen(false);
        navigate("/batches", { replace: true });
      },
      onError: () => {
        setIsDeleteOpen(false);
        toast.error("Failed to delete batch.");
      }
    });
  }

  if (isLoading) {
    return (
      <div className="page-stack page-compact">
        <PageHeader title="Batch" subtitle="Loading batch details" />
        <Card className="form-card">Loading batch...</Card>
      </div>
    );
  }

  // Fetch failure ≠ "not found" — show a retry card instead of the misleading
  // not-found state. (If a background poll fails while stale data is still
  // cached, we keep rendering the page from that data.)
  if (isError && !batch) {
    return (
      <div className="page-stack page-compact">
        <PageHeader title="Batch" subtitle="Batch details" />
        <QueryState isLoading={false} isError onRetry={() => refetch()}>
          {null}
        </QueryState>
      </div>
    );
  }

  if (!batch) {
    return (
      <div className="page-stack page-compact">
        <PageHeader title="Batch" subtitle="Batch details" />
        <EmptyState title="Batch not found" description="This batch record is not available in the database." />
      </div>
    );
  }

  const k = statusKey(batch.status);

  return (
    <div className="page-stack page-compact">
      <button
        type="button"
        className="batch-detail__back"
        onClick={() => navigate("/batches")}
      >
        <ArrowLeft size={14} />
        <span>Back to batches</span>
      </button>
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title={batch.name} subtitle={subtitle} />
        <div className="batch-detail__actions">
          <StatusBadge tone={batchBadgeTone(batch.status)}>{batch.status}</StatusBadge>

          {canPause(role, batch.status) ? (
            <Button onClick={handlePause} disabled={pauseBatch.isPending}>
              <Pause size={13} />
              <span>Pause</span>
            </Button>
          ) : null}

          {canResume(role, batch.status) ? (
            <Button variant="primary" onClick={handleResume} disabled={resumeBatch.isPending}>
              <Play size={13} />
              <span>Resume</span>
            </Button>
          ) : null}

          {/* Retry — re-dials failed / no-answer / busy / timeout calls.
              Hidden when there's nothing to retry. Repeatable — clicking
              twice fires two retry passes. Any non-viewer role can use it. */}
          {role !== "viewer" && retryableCount > 0 ? (
            <Button onClick={handleRetry} disabled={retryBatch.isPending} title="Retry unreachable candidates">
              <RefreshCw size={13} className={retryBatch.isPending ? "spin" : ""} />
              <span>
                {retryBatch.isPending ? "Retrying…" : `Retry (${retryableCount})`}
              </span>
            </Button>
          ) : null}

          {canEdit(role, batch.status) ? (
            <Button onClick={() => setIsEditOpen(true)} title="Edit batch">
              <Pencil size={13} />
              <span>Edit</span>
            </Button>
          ) : null}

          {canDelete(role, batch.status) ? (
            <Button
              className="batch-detail__delete-btn"
              onClick={() => setIsDeleteOpen(true)}
              title="Delete batch"
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="subnav-tabs">
        <NavLink
          to={`/batches/${batch.id}/overview`}
          className={({ isActive }) => (isActive ? "subnav-tabs__item subnav-tabs__item--active" : "subnav-tabs__item")}
        >
          Overview
        </NavLink>
        <NavLink
          to={`/batches/${batch.id}/items`}
          className={({ isActive }) => (isActive ? "subnav-tabs__item subnav-tabs__item--active" : "subnav-tabs__item")}
        >
          Items
        </NavLink>
      </div>

      {tab === "overview" ? (
        <Card className="form-card">
          <div className="stats-inline">
            <span>Total {batch.totalItems}</span>
            <span>Processed {batch.processedItems}</span>
            <span>Success {batch.successCount}</span>
            <span>Failed {batch.failedCount}</span>
            <span>Duration <strong>{totalDurationLabel}</strong></span>
          </div>

          {canLaunch(role, batch.status) ? (
            <div className="batch-launch">
              <div>
                <h3 className="batch-launch__title">
                  {k === "paused" ? "Resume with a new CSV?" : "Ready to launch this batch?"}
                </h3>
                <p className="batch-launch__sub">
                  Upload a CSV with <code>name</code> and <code>phone</code> columns.
                  {" "}Rows are saved as <strong>Pending</strong> in the Items tab.
                  Click Launch Batch when you're ready to start dialing.
                </p>
              </div>

              <Card
                className="upload-card"
                style={{ cursor: "pointer", textAlign: "center", padding: "1.5rem" }}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv"
                  style={{ display: "none" }}
                  onChange={handleFileChange}
                />
                {csvFile ? (
                  <div className="upload-card__file">
                    <FileText size={16} className="upload-card__file-icon" />
                    <span className="upload-card__file-name">{csvFile.name}</span>
                    <span className="upload-card__file-size">{(csvFile.size / 1024).toFixed(1)} KB</span>
                    <button
                      type="button"
                      className="upload-card__clear"
                      aria-label="Remove file"
                      onClick={handleClearFile}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  "Click to upload CSV. Expected columns: name, phone, email."
                )}
              </Card>

              <div className="template-hint">
                <span>New here? Use this template to format your CSV correctly.</span>
                <a
                  href="/batch-template.csv"
                  download="batch-template.csv"
                  className="template-hint__link"
                >
                  <Download size={13} />
                  <span>Download CSV template</span>
                </a>
              </div>

              <div className="actions-inline actions-inline--end">
                <Button
                  variant="primary"
                  onClick={handleLaunch}
                  disabled={
                    pendingItemsCount === 0 ||
                    startBatch.isPending ||
                    uploadBatchItems.isPending
                  }
                >
                  <Rocket size={14} />
                  <span>
                    {startBatch.isPending
                      ? "Launching..."
                      : uploadBatchItems.isPending
                        ? "Uploading..."
                        : pendingItemsCount > 0
                          ? `Launch Batch (${pendingItemsCount} pending)`
                          : "Launch Batch"}
                  </span>
                </Button>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Ratings for this batch — same dynamic-column table as /ratings,
          pre-filtered to this batch's calls. */}
      {tab === "overview" && batchId ? (
        <EmbeddedRatingsTable batchId={batchId} contextLabel={batch.name} />
      ) : null}

      {tab === "items" ? (
        <Card className="form-card" style={{ padding: 0, overflow: "hidden" }}>
          {!itemsLoading && items.length > 0 ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "12px 16px",
                borderBottom: "1px solid var(--border-subtle, #e2e8f0)"
              }}
            >
              <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                {items.length} item{items.length === 1 ? "" : "s"}
              </span>
              <Button
                onClick={() => {
                  const headers = ["Name", "Phone", "Email", "Status", "Duration", "Started", "Call ID"];
                  const rows = items.map((item) => [
                    csvCell(item.studentName),
                    csvCell(item.phone),
                    csvCell(item.email || ""),
                    csvCell(item.status),
                    csvCell(item.duration || ""),
                    csvCell(item.startedAt),
                    csvCell(item.id)
                  ].join(","));
                  const csv = [headers.join(","), ...rows].join("\r\n");
                  const safeName = (batch.name || "batch").replace(/[^a-z0-9_\-]+/gi, "_");
                  const stamp = new Date().toISOString().slice(0, 10);
                  downloadCsv(`${safeName}_items_${stamp}.csv`, csv);
                }}
                style={{ display: "flex", alignItems: "center", gap: 6 }}
                title="Download items as CSV"
              >
                <Download size={13} />
                <span>Export CSV</span>
              </Button>
            </div>
          ) : null}
          {itemsLoading ? (
            <div style={{ padding: 18 }}>
              <div className="skeleton-stack">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="skeleton-row" style={{ paddingBlock: 6 }}>
                    <Skeleton width={130} height={12} />
                    <Skeleton width={110} height={12} />
                    <Skeleton width={70} height={16} radius={999} />
                    <Skeleton width={50} height={12} />
                    <Skeleton width={90} height={12} />
                  </div>
                ))}
              </div>
            </div>
          ) : items.length === 0 ? (
            <div style={{ padding: 18 }}>
              <EmptyState
                compact
                title={k === "draft" ? "No items yet" : "No batch items"}
                description={
                  k === "draft"
                    ? "Upload a CSV from the Overview tab — rows appear here as 'Pending' immediately. Click Launch Batch when ready to start dialing."
                    : "Items will appear here once the batch is launched."
                }
              />
            </div>
          ) : (
            <div className="batch-items">
              <div className="batch-items__head">
                <span>Name</span>
                <span>Phone</span>
                <span>Email</span>
                <span>Status</span>
                <span>Duration</span>
                <span>Started</span>
                <span>Call ID</span>
              </div>
              {items.map((item) => (
                <div key={item.id} className="batch-items__row">
                  <span className="batch-items__name">{item.studentName}</span>
                  <span className="batch-items__phone">{item.phone}</span>
                  <span className="batch-items__email" title={item.email ?? ""}>{item.email || "—"}</span>
                  <span>
                    <StatusBadge tone={statusBadgeTone(item.status)}>{item.status}</StatusBadge>
                  </span>
                  <span className="batch-items__duration">{displayDuration(item)}</span>
                  <span className="batch-items__started">{item.startedAt}</span>
                  <span className="batch-items__id">{item.id.slice(0, 8)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : null}

      <EditBatchModal
        open={isEditOpen}
        batch={batch}
        isSaving={updateBatch.isPending}
        onCancel={() => setIsEditOpen(false)}
        onSave={(payload) => {
          if (!batchId) return;
          updateBatch.mutate(
            { batchId, payload },
            {
              onSuccess: () => setIsEditOpen(false),
              onError: () => toast.error("Failed to update batch.")
            }
          );
        }}
      />

      <ConfirmDialog
        open={isDeleteOpen}
        tone="danger"
        title={`Delete ${batch.name}?`}
        description="This will remove the batch and its uploaded items. Calls already placed remain in Call History. This cannot be undone."
        confirmLabel="Delete batch"
        cancelLabel="Cancel"
        isLoading={deleteBatch.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setIsDeleteOpen(false)}
      />
    </div>
  );
}

// ─── Edit dialog (small, focused, portal-rendered) ────────────────────

interface EditBatchModalProps {
  open: boolean;
  batch: BatchRecord;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (payload: { name?: string; telephonyProvider?: string; fromNumber?: string }) => void;
}

function EditBatchModal({ open, batch, isSaving, onCancel, onSave }: EditBatchModalProps) {
  const [name, setName] = useState(batch.name);
  const [telephonyProvider, setTelephonyProvider] = useState<string>(batch.telephonyProvider);
  const [fromNumber, setFromNumber] = useState(batch.fromNumber);

  useEffect(() => {
    if (open) {
      setName(batch.name);
      setTelephonyProvider(batch.telephonyProvider);
      setFromNumber(batch.fromNumber);
    }
  }, [open, batch]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !isSaving) onCancel();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, isSaving, onCancel]);

  if (!open) return null;

  const canSave = name.trim() && fromNumber.trim() && telephonyProvider.trim();

  return createPortal(
    <div
      className="confirm-dialog__backdrop"
      onClick={() => {
        if (!isSaving) onCancel();
      }}
    >
      <div
        className="confirm-dialog batch-edit-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-edit-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="confirm-dialog__close"
          aria-label="Close"
          onClick={onCancel}
          disabled={isSaving}
        >
          <X size={16} />
        </button>

        <h3 id="batch-edit-title" className="confirm-dialog__title batch-edit-dialog__title">
          Edit batch
        </h3>
        <p className="confirm-dialog__description batch-edit-dialog__sub">
          Update the batch details. Only available while the batch isn't actively dialing.
        </p>

        <div className="batch-edit-dialog__form">
          <label className="field">
            <span>Batch name</span>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Telephony provider</span>
            <Select value={telephonyProvider} onChange={(e) => setTelephonyProvider(e.target.value.toLowerCase())}>
              <option value="plivo">Plivo</option>
            </Select>
          </label>
          <label className="field">
            <span>From number</span>
            <Input value={fromNumber} onChange={(e) => setFromNumber(e.target.value)} />
          </label>
        </div>

        <div className="confirm-dialog__actions">
          <Button onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onSave({ name, telephonyProvider, fromNumber })} disabled={!canSave || isSaving}>
            {isSaving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
