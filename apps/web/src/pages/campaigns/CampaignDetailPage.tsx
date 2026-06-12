import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Clock, Download, FileText, Pause, Pencil, Play, RefreshCw, Rocket, Trash2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { EmbeddedRatingsTable } from "@/components/ratings/EmbeddedRatingsTable";
import { formatTime12h } from "@/lib/utils";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { QueryState } from "@/components/ui/QueryState";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CsvPreview } from "@/components/ui/CsvPreview";
import {
  useCampaign,
  useCampaignCalls,
  useCampaignStudents,
  useDeleteCampaign,
  useExportCampaign,
  usePauseCampaign,
  useResumeCampaign,
  useRetryCampaign,
  useStartCampaign,
  useUpdateCampaign,
  useUploadStudents
} from "@/hooks/useCampaigns";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/Toast";
import type { CampaignRecord, UserRole } from "@/types";

interface CampaignDetailPageProps {
  tab: "overview" | "calls" | "students";
}

function statusKey(status?: string): "draft" | "active" | "paused" | "completed" {
  const s = (status ?? "").toLowerCase();
  if (s === "active" || s === "running") return "active";
  if (s === "paused") return "paused";
  if (s === "completed") return "completed";
  return "draft";
}

// Campaign permissions mirror campaigns.routes.ts:
// - admin: edit / delete (when not active)
// - admin / manager / recruiter: start / pause / resume / upload / export
// - viewer: read-only
function canManage(role: UserRole) {
  return role === "admin" || role === "manager" || role === "recruiter";
}
function canEdit(role: UserRole, status?: string) {
  return role === "admin" && statusKey(status) !== "active";
}
function canDelete(role: UserRole, status?: string) {
  return role === "admin" && statusKey(status) !== "active";
}
function canStart(role: UserRole, status?: string) {
  if (!canManage(role)) return false;
  const k = statusKey(status);
  return k === "draft" || k === "paused";
}
function canPause(role: UserRole, status?: string) {
  return canManage(role) && statusKey(status) === "active";
}

function batchBadgeTone(status?: string): "success" | "info" | "warning" | "neutral" {
  switch (statusKey(status)) {
    case "active": return "info";
    case "completed": return "success";
    case "paused": return "warning";
    default: return "neutral";
  }
}

export default function CampaignDetailPage({ tab }: CampaignDetailPageProps) {
  const navigate = useNavigate();
  const { campaignId } = useParams();
  const role = useAuthStore((s) => s.role);
  const { data: campaign, isLoading, isError, refetch } = useCampaign(campaignId, {
    // Live header stats: poll every 5s while the campaign is actively
    // dialing; stop once it's draft/paused/completed.
    refetchInterval: (query) => (statusKey(query.state.data?.status) === "active" ? 5000 : false)
  });
  const { data: calls = [] } = useCampaignCalls(campaignId);
  const { data: students = [] } = useCampaignStudents(campaignId);

  const uploadStudents = useUploadStudents();
  const startCampaign = useStartCampaign();
  const pauseCampaign = usePauseCampaign();
  const resumeCampaign = useResumeCampaign();
  const retryCampaign = useRetryCampaign();
  const exportCampaign = useExportCampaign();
  const updateCampaign = useUpdateCampaign();
  const deleteCampaign = useDeleteCampaign();

  // Calls that didn't reach the candidate — eligible for manual retry.
  const retryableCount = useMemo(
    () => calls.filter((c) => ["Failed", "No Answer", "Busy", "Timeout"].includes(c.status)).length,
    [calls]
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  // Pre-flight CSV validity — the upload button stays disabled until the file
  // parses cleanly against the server's column rules.
  const [csvOk, setCsvOk] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const subtitle = useMemo(() => {
    if (!campaign) return "Loading campaign details";
    return `${campaign.agentName} · ${campaign.fromNumber}`;
  }, [campaign]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setCsvFile(e.target.files?.[0] ?? null);
  }

  function handleClearFile(e: React.MouseEvent) {
    e.stopPropagation();
    setCsvFile(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleUpload() {
    if (!campaignId || !csvFile) {
      toast.error("Please choose a CSV file first.");
      return;
    }
    uploadStudents.mutate(
      { campaignId, file: csvFile },
      {
        onSuccess: (r) => {
          toast.success(r.message);
          setCsvFile(null);
          if (fileInputRef.current) fileInputRef.current.value = "";
        },
        onError: () => toast.error("Failed to upload students. Check the CSV format.")
      }
    );
  }

  function apiMessage(err: unknown, fallback: string) {
    return (
      (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback
    );
  }

  function handleStart() {
    if (!campaignId) return;
    startCampaign.mutate(campaignId, {
      onSuccess: (r) => toast.success(r.message),
      onError: (err) =>
        toast.error(apiMessage(err, "Failed to start campaign. Upload pending students first."))
    });
  }

  function handlePause() {
    if (!campaignId) return;
    pauseCampaign.mutate(campaignId, {
      onError: () => toast.error("Failed to pause campaign.")
    });
  }

  function handleResume() {
    if (!campaignId) return;
    resumeCampaign.mutate(campaignId, {
      onError: (err) => toast.error(apiMessage(err, "Failed to resume campaign."))
    });
  }

  function handleRetry() {
    if (!campaignId) return;
    retryCampaign.mutate(campaignId, {
      onSuccess: (result) => toast.success(result.message),
      onError: (err) => toast.error(apiMessage(err, "Failed to retry campaign."))
    });
  }

  function handleExport() {
    if (!campaignId || !campaign) return;
    exportCampaign.mutate(
      { campaignId, campaignName: campaign.name },
      { onError: () => toast.error("Failed to export campaign data.") }
    );
  }

  function handleConfirmDelete() {
    if (!campaignId) return;
    deleteCampaign.mutate(campaignId, {
      onSuccess: () => {
        setIsDeleteOpen(false);
        navigate("/campaigns", { replace: true });
      },
      onError: () => {
        setIsDeleteOpen(false);
        toast.error("Failed to delete campaign.");
      }
    });
  }

  if (isLoading) {
    return (
      <div className="page-stack page-compact">
        <PageHeader title="Campaign" subtitle="Loading campaign details" />
        <Card className="form-card">Loading campaign...</Card>
      </div>
    );
  }

  // Fetch failure ≠ "not found" — show a retry card instead of the misleading
  // not-found state. (If a background poll fails while stale data is still
  // cached, we keep rendering the page from that data.)
  if (isError && !campaign) {
    return (
      <div className="page-stack page-compact">
        <PageHeader title="Campaign" subtitle="Campaign details" />
        <QueryState isLoading={false} isError onRetry={() => refetch()}>
          {null}
        </QueryState>
      </div>
    );
  }

  if (!campaign) {
    return (
      <div className="page-stack page-compact">
        <PageHeader title="Campaign" subtitle="Campaign details" />
        <EmptyState title="Campaign not found" description="This campaign record is not available in the database." />
      </div>
    );
  }

  const k = statusKey(campaign.status);
  const startLabel = k === "paused" ? "Resume calling" : "Start campaign";

  return (
    <div className="page-stack page-compact">
      <button
        type="button"
        className="batch-detail__back"
        onClick={() => navigate("/campaigns")}
      >
        <ArrowLeft size={14} />
        <span>Back to campaigns</span>
      </button>
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title={campaign.name} subtitle={subtitle} />
        <div className="batch-detail__actions">
          <StatusBadge tone={batchBadgeTone(campaign.status)}>{campaign.status}</StatusBadge>
          {campaign.scheduledStartAt ? (
            <span
              className="campaign-scheduled-chip"
              title={`Scheduled to start ${new Date(campaign.scheduledStartAt).toLocaleString()}`}
            >
              <Clock size={11} />
              Scheduled · {new Date(campaign.scheduledStartAt).toLocaleString()}
            </span>
          ) : null}

          {canStart(role, campaign.status) ? (
            <Button
              variant="primary"
              onClick={k === "paused" ? handleResume : handleStart}
              disabled={startCampaign.isPending || resumeCampaign.isPending}
            >
              {k === "paused" ? <Play size={13} /> : <Rocket size={13} />}
              <span>{startLabel}</span>
            </Button>
          ) : null}

          {canPause(role, campaign.status) ? (
            <Button onClick={handlePause} disabled={pauseCampaign.isPending}>
              <Pause size={13} />
              <span>Pause</span>
            </Button>
          ) : null}

          {/* Retry — re-dials failed / no-answer / busy / timeout calls.
              Hidden when there's nothing to retry. Repeatable. Respects the
              campaign's calling window (delays past 9 PM IST etc). */}
          {role !== "viewer" && retryableCount > 0 ? (
            <Button onClick={handleRetry} disabled={retryCampaign.isPending} title="Retry unreachable students">
              <RefreshCw size={13} className={retryCampaign.isPending ? "spin" : ""} />
              <span>
                {retryCampaign.isPending ? "Retrying…" : `Retry (${retryableCount})`}
              </span>
            </Button>
          ) : null}

          {canManage(role) ? (
            <Button onClick={handleExport} disabled={exportCampaign.isPending} title="Export results as CSV">
              <Download size={13} />
              <span>Export</span>
            </Button>
          ) : null}

          {canEdit(role, campaign.status) ? (
            <Button onClick={() => setIsEditOpen(true)} title="Edit campaign">
              <Pencil size={13} />
              <span>Edit</span>
            </Button>
          ) : null}

          {canDelete(role, campaign.status) ? (
            <Button
              className="batch-detail__delete-btn"
              onClick={() => setIsDeleteOpen(true)}
              title="Delete campaign"
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </Button>
          ) : null}
        </div>
      </div>

      <div className="subnav-tabs">
        <NavLink to={`/campaigns/${campaign.id}/overview`} className={({ isActive }) => (isActive ? "subnav-tabs__item subnav-tabs__item--active" : "subnav-tabs__item")}>
          Overview
        </NavLink>
        <NavLink to={`/campaigns/${campaign.id}/calls`} className={({ isActive }) => (isActive ? "subnav-tabs__item subnav-tabs__item--active" : "subnav-tabs__item")}>
          Calls
        </NavLink>
        <NavLink to={`/campaigns/${campaign.id}/students`} className={({ isActive }) => (isActive ? "subnav-tabs__item subnav-tabs__item--active" : "subnav-tabs__item")}>
          Students
        </NavLink>
      </div>

      {tab === "overview" ? (
        <Card className="form-card">
          <div className="list-row">
            <div>
              <strong>Provider</strong>
              <p>{campaign.telephonyProvider}</p>
            </div>
            <StatusBadge tone={batchBadgeTone(campaign.status)}>{campaign.status}</StatusBadge>
          </div>
          <div className="stats-inline">
            <span>Total {campaign.totalStudents}</span>
            <span>Completed {campaign.completedStudents}</span>
            <span>Failed {campaign.failedStudents}</span>
            <span>Pending {campaign.pendingStudents}</span>
          </div>
          <p style={{ marginTop: 12, fontSize: 13, color: "var(--text-muted)" }}>
            <strong style={{ color: "var(--text-secondary)" }}>Calling window:</strong>{" "}
            {formatTime12h(campaign.callWindowStart)}&nbsp;&ndash;&nbsp;{formatTime12h(campaign.callWindowEnd)} ({campaign.timezone}).
            Calls started outside this window are held until it next opens.
          </p>
          {k === "draft" && campaign.totalStudents === 0 ? (
            <p style={{ marginTop: 12, fontSize: 13, color: "var(--text-muted)" }}>
              This campaign has no students yet. Go to the <strong>Students</strong> tab to upload a CSV, then start the campaign.
            </p>
          ) : null}
        </Card>
      ) : null}

      {/* Ratings for this campaign — same dynamic-column table as /ratings,
          pre-filtered to this campaign's calls. */}
      {tab === "overview" && campaignId ? (
        <EmbeddedRatingsTable campaignId={campaignId} contextLabel={campaign.name} />
      ) : null}

      {tab === "calls" ? (
        <Card className="form-card">
          {calls.length ? (
            <div className="data-table">
              <div className="data-table__head">
                <span>Student</span>
                <span>Status</span>
                <span>Duration</span>
                <span>Started</span>
              </div>
              {calls.map((call) => (
                <div key={call.id} className="data-table__row">
                  <span>{call.studentName}</span>
                  <span>{call.status}</span>
                  <span>{call.duration}</span>
                  <span>{call.startedAt}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState compact title="No calls yet" description="Calls linked to this campaign will appear here once it starts." />
          )}
        </Card>
      ) : null}

      {tab === "students" ? (
        <Card className="form-card">
          {canManage(role) && k !== "completed" ? (
            <div className="batch-launch" style={{ marginTop: 0, paddingTop: 0, borderTop: "none" }}>
              <div>
                <h3 className="batch-launch__title">Upload students</h3>
                <p className="batch-launch__sub">
                  CSV with <code>name</code> and <code>phone</code> columns (<code>email</code> optional).
                  Uploaded students are added as <strong>pending</strong> and called when the campaign starts.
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
                  "Click to choose a CSV. Expected columns: name, phone, email."
                )}
              </Card>

              {/* Pre-flight preview: parsed rows in a scrollable table + validity. */}
              <CsvPreview file={csvFile} onResult={(ok) => setCsvOk(ok)} />

              <div className="template-hint">
                <span>Need the format? Use the sample CSV template.</span>
                <a href="/batch-template.csv" download="students-template.csv" className="template-hint__link">
                  <Download size={13} />
                  <span>Download CSV template</span>
                </a>
              </div>

              <div className="actions-inline actions-inline--end">
                <Button
                  variant="primary"
                  onClick={handleUpload}
                  disabled={!csvFile || !csvOk || uploadStudents.isPending}
                >
                  <Upload size={14} />
                  <span>{uploadStudents.isPending ? "Uploading..." : "Upload students"}</span>
                </Button>
              </div>
            </div>
          ) : null}

          {students.length ? (
            <div className="data-table" style={{ marginTop: canManage(role) && k !== "completed" ? 18 : 0 }}>
              <div className="data-table__head">
                <span>Name</span>
                <span>Phone</span>
                <span>Status</span>
                <span>Last Call</span>
              </div>
              {students.map((student) => (
                <div key={student.id} className="data-table__row">
                  <span>{student.name}</span>
                  <span>{student.phone}</span>
                  <span>{student.status}</span>
                  <span>{student.lastCalledAt}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              title="No students yet"
              description="Upload a CSV above to add candidates to this campaign."
            />
          )}
        </Card>
      ) : null}

      <EditCampaignModal
        open={isEditOpen}
        campaign={campaign}
        isSaving={updateCampaign.isPending}
        onCancel={() => setIsEditOpen(false)}
        onSave={(payload) => {
          if (!campaignId) return;
          updateCampaign.mutate(
            { campaignId, payload },
            {
              onSuccess: () => setIsEditOpen(false),
              onError: () => toast.error("Failed to update campaign.")
            }
          );
        }}
      />

      <ConfirmDialog
        open={isDeleteOpen}
        tone="danger"
        title={`Delete ${campaign.name}?`}
        description="This removes the campaign and its student list. Calls already placed remain in Call History. This cannot be undone."
        confirmLabel="Delete campaign"
        cancelLabel="Cancel"
        isLoading={deleteCampaign.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setIsDeleteOpen(false)}
      />
    </div>
  );
}

// ─── Edit dialog ──────────────────────────────────────────────────────

interface EditCampaignModalProps {
  open: boolean;
  campaign: CampaignRecord;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (payload: {
    name?: string;
    telephonyProvider?: string;
    fromNumber?: string;
    callWindowStart?: string;
    callWindowEnd?: string;
    timezone?: string;
  }) => void;
}

const TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "America/Los_Angeles"
];

function EditCampaignModal({ open, campaign, isSaving, onCancel, onSave }: EditCampaignModalProps) {
  const [name, setName] = useState(campaign.name);
  const [telephonyProvider, setTelephonyProvider] = useState<string>(campaign.telephonyProvider);
  const [fromNumber, setFromNumber] = useState(campaign.fromNumber);
  const [callWindowStart, setCallWindowStart] = useState(campaign.callWindowStart);
  const [callWindowEnd, setCallWindowEnd] = useState(campaign.callWindowEnd);
  const [timezone, setTimezone] = useState(campaign.timezone);

  useEffect(() => {
    if (open) {
      setName(campaign.name);
      setTelephonyProvider(campaign.telephonyProvider);
      setFromNumber(campaign.fromNumber);
      setCallWindowStart(campaign.callWindowStart);
      setCallWindowEnd(campaign.callWindowEnd);
      setTimezone(campaign.timezone);
    }
  }, [open, campaign]);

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
        aria-labelledby="campaign-edit-title"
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

        <h3 id="campaign-edit-title" className="confirm-dialog__title batch-edit-dialog__title">
          Edit campaign
        </h3>
        <p className="confirm-dialog__description batch-edit-dialog__sub">
          Update campaign details. Only available while the campaign isn't actively dialing.
        </p>

        <div className="batch-edit-dialog__form">
          <label className="field">
            <span>Campaign name</span>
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
          <div className="form-grid form-grid--2">
            <label className="field">
              <span>Calling window — opens</span>
              <Input type="time" value={callWindowStart} onChange={(e) => setCallWindowStart(e.target.value)} />
            </label>
            <label className="field">
              <span>Calling window — closes</span>
              <Input type="time" value={callWindowEnd} onChange={(e) => setCallWindowEnd(e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span>Timezone</span>
            <Select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </Select>
          </label>
          <p className="batch-edit-dialog__sub" style={{ textAlign: "left", margin: 0 }}>
            Calls started outside this window are held until it next opens.
          </p>
        </div>

        <div className="confirm-dialog__actions">
          <Button onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() =>
              onSave({ name, telephonyProvider, fromNumber, callWindowStart, callWindowEnd, timezone })
            }
            disabled={!canSave || isSaving}
          >
            {isSaving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
