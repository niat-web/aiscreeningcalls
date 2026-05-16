import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Plus,
  Users,
  CheckCircle,
  XCircle,
  Clock,
  Eye,
  MoreVertical,
  Pencil,
  Trash2,
  Megaphone
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useCampaigns, useDeleteCampaign } from "@/hooks/useCampaigns";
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

export default function CampaignsPage() {
  const role = useAuthStore((s) => s.role);
  const { data: campaigns = [], isLoading } = useCampaigns();
  const deleteCampaign = useDeleteCampaign();

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CampaignRecord | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");

  const totalStudents = campaigns.reduce((s, c) => s + c.totalStudents, 0);
  const completedStudents = campaigns.reduce((s, c) => s + c.completedStudents, 0);
  const failedStudents = campaigns.reduce((s, c) => s + c.failedStudents, 0);

  // Close 3-dot menu when clicking elsewhere
  const menuRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!openMenuId) return;
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [openMenuId]);

  function openDeleteFor(campaign: CampaignRecord) {
    setPendingDelete(campaign);
    setDeleteConfirmText("");
    setOpenMenuId(null);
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
    <div className="page-stack">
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
          <div><div className="ch-stat__value">{campaigns.length}</div><div className="ch-stat__label">Campaigns</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><CheckCircle size={16} /></div>
          <div><div className="ch-stat__value">{completedStudents}</div><div className="ch-stat__label">Completed Calls</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--red"><XCircle size={16} /></div>
          <div><div className="ch-stat__value">{failedStudents}</div><div className="ch-stat__label">Failed</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><Clock size={16} /></div>
          <div><div className="ch-stat__value">{totalStudents}</div><div className="ch-stat__label">Total Students</div></div>
        </div>
      </div>

      {isLoading ? <Card className="form-card">Loading campaigns...</Card> : null}
      {!isLoading && campaigns.length === 0 ? (
        <EmptyState title="No campaigns yet" description="Create a campaign to launch outreach with agents." />
      ) : null}

      <div className="batch-list">
        {campaigns.map((campaign) => {
          const key = statusKey(campaign.status);
          const processed = campaign.completedStudents + campaign.failedStudents;
          const pct = campaign.totalStudents > 0
            ? Math.round((processed / campaign.totalStudents) * 100)
            : 0;
          const canEditCampaign = isAdmin(role) && key !== "active";
          const canDeleteCampaign = isAdmin(role) && key !== "active";

          return (
            <Card key={campaign.id} className={`batch-card batch-card--${key}`}>
              <div className="batch-card__head">
                <div className={`batch-card__icon batch-card__icon--${key}`}>
                  <Megaphone size={18} />
                </div>
                <div className="batch-card__title">
                  <div className="batch-card__name">{campaign.name}</div>
                  <div className="batch-card__meta">
                    <span>{campaign.agentName}</span>
                    <span className="batch-card__meta-dot">·</span>
                    <span>{campaign.telephonyProvider}</span>
                    <span className="batch-card__meta-dot">·</span>
                    <span>{campaign.fromNumber}</span>
                  </div>
                </div>
                <StatusBadge tone={statusTone(campaign.status)}>{campaign.status}</StatusBadge>

                {(canEditCampaign || canDeleteCampaign) ? (
                  <div
                    style={{ position: "relative", marginLeft: 8 }}
                    ref={openMenuId === campaign.id ? menuRef : null}
                  >
                    <Button
                      title="More actions"
                      aria-label="More actions"
                      className="batch-card__icon-btn"
                      onClick={() => setOpenMenuId(openMenuId === campaign.id ? null : campaign.id)}
                    >
                      <MoreVertical size={14} />
                    </Button>
                    {openMenuId === campaign.id ? (
                      <div
                        role="menu"
                        style={{
                          position: "absolute",
                          top: "calc(100% + 4px)",
                          right: 0,
                          minWidth: 160,
                          background: "var(--surface, #fff)",
                          border: "1px solid var(--border, rgba(0,0,0,0.08))",
                          borderRadius: 10,
                          boxShadow: "0 8px 20px rgba(0,0,0,0.08)",
                          padding: 4,
                          zIndex: 20
                        }}
                      >
                        {canEditCampaign ? (
                          <Link
                            to={`/campaigns/${campaign.id}/overview?edit=1`}
                            onClick={() => setOpenMenuId(null)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "8px 10px",
                              borderRadius: 6,
                              fontSize: 13,
                              color: "var(--text)",
                              textDecoration: "none"
                            }}
                            role="menuitem"
                          >
                            <Pencil size={13} /> Edit
                          </Link>
                        ) : null}
                        {canDeleteCampaign ? (
                          <button
                            type="button"
                            onClick={() => openDeleteFor(campaign)}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "8px 10px",
                              borderRadius: 6,
                              fontSize: 13,
                              color: "var(--red, #dc2626)",
                              background: "transparent",
                              border: "none",
                              width: "100%",
                              textAlign: "left",
                              cursor: "pointer"
                            }}
                            role="menuitem"
                          >
                            <Trash2 size={13} /> Delete
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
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
                    <strong>{processed}</strong>
                    <span>of</span>
                    <strong>{campaign.totalStudents}</strong>
                    <span>processed · {pct}%</span>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                  <div style={{ textAlign: "center", padding: "8px 0", borderRadius: 10, background: "var(--slate-soft)" }}>
                    <div style={{ fontSize: 18, fontWeight: 700 }}>{campaign.totalStudents}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Total</div>
                  </div>
                  <div style={{ textAlign: "center", padding: "8px 0", borderRadius: 10, background: "var(--green-soft)" }}>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "var(--green)" }}>{campaign.completedStudents}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Completed</div>
                  </div>
                  <div style={{ textAlign: "center", padding: "8px 0", borderRadius: 10, background: "var(--red-soft)" }}>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "var(--red)" }}>{campaign.failedStudents}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Failed</div>
                  </div>
                  <div style={{ textAlign: "center", padding: "8px 0", borderRadius: 10, background: "var(--amber-soft)" }}>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "var(--amber)" }}>{campaign.pendingStudents}</div>
                    <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Pending</div>
                  </div>
                </div>

                <div className="batch-card__actions">
                  <Link to={`/campaigns/${campaign.id}/overview`}>
                    <Button variant="primary" title="View details">
                      <Eye size={13} />
                      <span>View Details</span>
                    </Button>
                  </Link>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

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
