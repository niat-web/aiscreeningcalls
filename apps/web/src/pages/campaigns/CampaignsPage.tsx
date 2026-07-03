import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Plus,
  Users,
  CheckCircle,
  XCircle,
  Clock,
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
  useCampaigns,
  useDeleteCampaign,
  usePauseCampaign,
  useResumeCampaign,
  useStartCampaign
} from "@/hooks/useCampaigns";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/Toast";
import type { CampaignRecord, UserRole } from "@/types";

function statusKey(status: string): "draft" | "active" | "paused" | "completed" {
  const s = (status || "").toLowerCase();
  if (s === "running" || s === "active") return "active";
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

// Admin-only CRUD for campaigns. Manager / recruiter / viewer = read-only.
function isAdmin(role: UserRole): boolean {
  return role === "admin";
}

// Start / pause / resume mirror campaigns.routes.ts (and the detail page):
// admin / manager / recruiter can run them; viewer is read-only.
function canManage(role: UserRole): boolean {
  return role === "admin" || role === "manager" || role === "recruiter";
}
function canLaunch(role: UserRole, status: string): boolean {
  if (!canManage(role)) return false;
  const k = statusKey(status);
  return k === "draft" || k === "paused";
}
function canPause(role: UserRole, status: string): boolean {
  return canManage(role) && statusKey(status) === "active";
}
function canResume(role: UserRole, status: string): boolean {
  return canManage(role) && statusKey(status) === "paused";
}

function apiMessage(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback
  );
}

export default function CampaignsPage() {
  const role = useAuthStore((s) => s.role);

  // URL-synced pagination + filter state (same pattern as Call History /
  // Batches).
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

  const { data, isLoading } = useCampaigns({
    page,
    limit: pageSize,
    search: searchQuery || undefined,
    status: statusFilter || undefined
  });
  const campaigns = data?.rows ?? [];
  const total = data?.total ?? 0;

  const startCampaign = useStartCampaign();
  const pauseCampaign = usePauseCampaign();
  const resumeCampaign = useResumeCampaign();
  const deleteCampaign = useDeleteCampaign();

  const [pendingDelete, setPendingDelete] = useState<CampaignRecord | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  // Quick "filter to one campaign" selector (searchable, scrollable).
  const [campaignFilter, setCampaignFilter] = useState("");
  const navigate = useNavigate();

  const campaignOptions = campaigns.map((c) => ({ value: c.id, label: c.name }));
  const visibleCampaigns = campaignFilter
    ? campaigns.filter((c) => c.id === campaignFilter)
    : campaigns;

  // Stat aggregates: org-wide numbers from the server when available;
  // otherwise sum the visible page (older API responses) and keep the
  // "(page)" label so the cards aren't misread as org-wide.
  const orgStats = data?.stats;
  const totalStudents =
    orgStats?.totalStudents ?? campaigns.reduce((s, c) => s + c.totalStudents, 0);
  const completedStudents =
    orgStats?.successCount ??
    orgStats?.completedStudents ??
    campaigns.reduce((s, c) => s + c.completedStudents, 0);
  const failedStudents =
    orgStats?.failedCount ??
    orgStats?.failedStudents ??
    campaigns.reduce((s, c) => s + c.failedStudents, 0);
  const pageSuffix = orgStats ? "" : " (page)";

  function handleLaunch(campaignId: string) {
    startCampaign.mutate(campaignId, {
      onSuccess: (r) => toast.success(r.message),
      onError: (err) =>
        toast.error(apiMessage(err, "Failed to start campaign. Upload pending students first."))
    });
  }

  function handlePause(campaignId: string) {
    pauseCampaign.mutate(campaignId, {
      onError: () => toast.error("Failed to pause campaign.")
    });
  }

  function handleResume(campaignId: string) {
    resumeCampaign.mutate(campaignId, {
      onError: (err) => toast.error(apiMessage(err, "Failed to resume campaign."))
    });
  }

  function openDeleteFor(campaign: CampaignRecord) {
    setPendingDelete(campaign);
    setDeleteConfirmText("");
  }

  function handleConfirmDelete() {
    if (!pendingDelete) return;
    if (deleteConfirmText.trim() !== pendingDelete.name) return;
    deleteCampaign.mutate(pendingDelete.id, {
      onSuccess: () => {
        setPendingDelete(null);
        setDeleteConfirmText("");
      },
      onError: () => {
        setPendingDelete(null);
        setDeleteConfirmText("");
        toast.error("Failed to delete campaign.");
      }
    });
  }

  const deleteCountText = pendingDelete
    ? `${pendingDelete.totalStudents} student${pendingDelete.totalStudents === 1 ? "" : "s"}`
    : "";

  return (
    <div className="page-stack page-compact">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title="Campaigns" subtitle="Manage reusable recruitment outreach campaigns" />
        {isAdmin(role) ? (
          <Link to="/campaigns/new">
            <Button variant="primary"><Plus size={14} /> New Campaign</Button>
          </Link>
        ) : null}
      </div>

      <div className="ch-stats">
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Users size={16} /></div>
          <div><div className="ch-stat__value">{total.toLocaleString()}</div><div className="ch-stat__label">Campaigns</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><CheckCircle size={16} /></div>
          <div><div className="ch-stat__value">{completedStudents}</div><div className="ch-stat__label">{`Completed${pageSuffix}`}</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--red"><XCircle size={16} /></div>
          <div><div className="ch-stat__value">{failedStudents}</div><div className="ch-stat__label">{`Failed${pageSuffix}`}</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><Clock size={16} /></div>
          <div><div className="ch-stat__value">{totalStudents}</div><div className="ch-stat__label">{`Students${pageSuffix}`}</div></div>
        </div>
      </div>

      <div className="ch-filters" style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <ListSearch
            value={searchInput}
            onChange={setSearchInput}
            placeholder="Search campaigns by name or from-number..."
          />
        </div>
        <div style={{ flexShrink: 0 }}>
          <SearchableSelect
            value={campaignFilter}
            onChange={setCampaignFilter}
            options={campaignOptions}
            allLabel="All campaigns"
            placeholder="Search campaigns…"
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
          <option value="running">Running</option>
          <option value="paused">Paused</option>
          <option value="completed">Completed</option>
        </Select>
      </div>

      {isLoading ? <BrandLoader variant="inline" label="Loading campaigns" /> : null}
      {!isLoading && visibleCampaigns.length === 0 ? (
        <EmptyState
          title={searchQuery || statusFilter || campaignFilter ? "No campaigns match" : "No campaigns yet"}
          description={
            searchQuery || statusFilter
              ? "Try a different search or status filter."
              : "Create a campaign to launch outreach with agents."
          }
        />
      ) : null}

      {!isLoading && visibleCampaigns.length > 0 ? (
        <Card className="form-card table-card">
          <div className="data-table data-table--campaigns">
            <div className="data-table__head">
              <span>Campaign</span>
              <span>Status</span>
              <span>Progress</span>
              <span>Total</span>
              <span>Completed</span>
              <span>Failed</span>
              <span>Pending</span>
              <span>Created</span>
              <span style={{ textAlign: "right" }}>Actions</span>
            </div>
            {visibleCampaigns.map((campaign) => {
              const key = statusKey(campaign.status);
              const processed = campaign.completedStudents + campaign.failedStudents;
              const pct = campaign.totalStudents > 0
                ? Math.round((processed / campaign.totalStudents) * 100)
                : 0;
              const canEditCampaign = isAdmin(role) && key !== "active";
              const canDeleteCampaign = isAdmin(role) && key !== "active";

              const menuItems = [
                {
                  label: "View",
                  icon: <Eye size={13} />,
                  onSelect: () => navigate(`/campaigns/${campaign.id}/overview`)
                },
                ...(canLaunch(role, campaign.status) && key === "draft"
                  ? [
                      {
                        label: "Launch",
                        icon: <Rocket size={13} />,
                        onSelect: () => handleLaunch(campaign.id),
                        disabled: startCampaign.isPending
                      }
                    ]
                  : []),
                ...(canPause(role, campaign.status)
                  ? [
                      {
                        label: "Pause",
                        icon: <Pause size={13} />,
                        onSelect: () => handlePause(campaign.id),
                        disabled: pauseCampaign.isPending
                      }
                    ]
                  : []),
                ...(canResume(role, campaign.status)
                  ? [
                      {
                        label: "Resume",
                        icon: <Play size={13} />,
                        onSelect: () => handleResume(campaign.id),
                        disabled: resumeCampaign.isPending
                      }
                    ]
                  : []),
                ...(canEditCampaign
                  ? [
                      {
                        label: "Edit",
                        icon: <Pencil size={13} />,
                        onSelect: () =>
                          navigate(`/campaigns/${campaign.id}/overview?edit=1`)
                      }
                    ]
                  : []),
                ...(canDeleteCampaign
                  ? [
                      {
                        label: "Delete",
                        icon: <Trash2 size={13} />,
                        danger: true,
                        onSelect: () => openDeleteFor(campaign)
                      }
                    ]
                  : [])
              ];

              return (
                <div
                  key={campaign.id}
                  className="data-table__row data-table__row--clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(`/campaigns/${campaign.id}/overview`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigate(`/campaigns/${campaign.id}/overview`);
                    }
                  }}
                >
                  <div className="batch-row__name">
                    <strong>{campaign.name}</strong>
                    <span>
                      {campaign.agentName} · {campaign.telephonyProvider} · {campaign.fromNumber}
                    </span>
                  </div>

                  <span>
                    <StatusBadge tone={statusTone(campaign.status)}>{campaign.status}</StatusBadge>
                    {campaign.scheduledStartAt ? (
                      <span className="campaign-scheduled-chip" title={`Scheduled to start ${formatAbsoluteDateTime(campaign.scheduledStartAt)}`}>
                        <Clock size={11} />
                        Scheduled · {formatAbsoluteDateTime(campaign.scheduledStartAt)}
                      </span>
                    ) : null}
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
                      {processed} / {campaign.totalStudents} · {pct}%
                    </span>
                  </div>

                  <span className="batch-row__metric">{campaign.totalStudents}</span>
                  <span className="batch-row__metric batch-row__metric--success">
                    {campaign.completedStudents}
                  </span>
                  <span className="batch-row__metric batch-row__metric--failed">
                    {campaign.failedStudents}
                  </span>
                  <span className="batch-row__metric batch-row__metric--pending">
                    {campaign.pendingStudents}
                  </span>

                  <span className="batch-row__date" title={campaign.createdAt}>
                    {formatAbsoluteDateTime(campaign.createdAt)}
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

      {/* Only render the pagination strip when there's more than one page
          worth of campaigns — keeps the page clean for small lists. */}
      {!isLoading && total > pageSize ? (
        <Card style={{ padding: 0 }}>
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            visibleCount={campaigns.length}
            onPageChange={(next) => updateParams({ page: next })}
            onPageSizeChange={(next) => updateParams({ limit: next, page: 1 })}
            compact
          />
        </Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        tone="danger"
        title={`Delete "${pendingDelete?.name || "this campaign"}"?`}
        description={
          pendingDelete
            ? `This will permanently delete the campaign and its ${deleteCountText}. Calls already placed remain in Call History. This cannot be undone.\n\nType the campaign name "${pendingDelete.name}" below to confirm.`
            : ""
        }
        confirmLabel="Delete campaign"
        cancelLabel="Cancel"
        isLoading={deleteCampaign.isPending}
        confirmDisabled={!pendingDelete || deleteConfirmText.trim() !== pendingDelete.name}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setPendingDelete(null);
          setDeleteConfirmText("");
        }}
      >
        <input
          type="text"
          autoFocus
          placeholder="Type campaign name to confirm"
          value={deleteConfirmText}
          onChange={(e) => setDeleteConfirmText(e.target.value)}
          style={{
            width: "100%",
            marginTop: 8,
            padding: "8px 10px",
            borderRadius: 8,
            border: "1px solid var(--border, rgba(0,0,0,0.12))",
            fontSize: 14
          }}
        />
      </ConfirmDialog>
    </div>
  );
}
