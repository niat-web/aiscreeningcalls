import { useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Pause, Play, RefreshCw, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toast } from "@/components/ui/Toast";
import {
  useWhatsappCampaign,
  useWhatsappRecipients,
  usePauseWhatsappCampaign,
  useResumeWhatsappCampaign,
  useRetryWhatsappCampaign,
  useSendWhatsappCampaign,
  useDeleteWhatsappCampaign,
  type WhatsappRecipient
} from "@/hooks/useWhatsapp";
import { formatAbsoluteDateTime } from "@/lib/utils";

function recipientStatusTone(s: WhatsappRecipient["status"]): "success" | "danger" | "warning" | "info" | "neutral" {
  switch (s) {
    case "read":
      return "success";
    case "delivered":
      return "info";
    case "sent":
      return "info";
    case "failed":
    case "undelivered":
      return "danger";
    default:
      return "neutral";
  }
}

function statusBadgeTone(s: string): "success" | "info" | "warning" | "neutral" {
  if (s === "active") return "info";
  if (s === "completed") return "success";
  if (s === "paused") return "warning";
  return "neutral";
}

export default function WhatsappCampaignDetailPage() {
  const navigate = useNavigate();
  const { id } = useParams();
  const { data: campaign, isLoading } = useWhatsappCampaign(id);
  const { data: recipients = [] } = useWhatsappRecipients(id);

  const pause = usePauseWhatsappCampaign();
  const resume = useResumeWhatsappCampaign();
  const retry = useRetryWhatsappCampaign();
  const send = useSendWhatsappCampaign();
  const remove = useDeleteWhatsappCampaign();

  const failedCount = useMemo(
    () => recipients.filter((r) => r.status === "failed" || r.status === "undelivered").length,
    [recipients]
  );
  const queuedCount = useMemo(
    () => recipients.filter((r) => r.status === "queued").length,
    [recipients]
  );

  if (isLoading) {
    return (
      <div className="page-stack page-compact">
        <PageHeader title="Campaign" subtitle="Loading…" />
      </div>
    );
  }
  if (!campaign) {
    return (
      <div className="page-stack page-compact">
        <PageHeader title="Campaign" subtitle="WhatsApp campaign" />
        <EmptyState title="Campaign not found" description="This WhatsApp campaign is not available." />
      </div>
    );
  }

  return (
    <div className="page-stack page-compact">
      <button
        type="button"
        className="batch-detail__back"
        onClick={() => navigate("/whatsapp")}
      >
        <ArrowLeft size={14} />
        <span>Back to WhatsApp campaigns</span>
      </button>

      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title={campaign.name} subtitle={`Template: ${campaign.templateName} · From: ${campaign.fromNumber}`} />
        <div className="batch-detail__actions">
          <StatusBadge tone={statusBadgeTone(campaign.status)}>{campaign.status}</StatusBadge>
          {queuedCount > 0 && campaign.status !== "active" ? (
            <Button
              variant="primary"
              onClick={() =>
                send.mutate(campaign.id, {
                  onSuccess: (r) => toast.success(r.message),
                  onError: (e) => toast.error((e as Error).message)
                })
              }
              disabled={send.isPending}
            >
              <Send size={13} />
              <span>{send.isPending ? "Sending…" : `Send ${queuedCount} queued`}</span>
            </Button>
          ) : null}
          {campaign.status === "active" ? (
            <Button onClick={() => pause.mutate(campaign.id)} disabled={pause.isPending}>
              <Pause size={13} />
              <span>Pause</span>
            </Button>
          ) : null}
          {campaign.status === "paused" ? (
            <Button variant="primary" onClick={() => resume.mutate(campaign.id)} disabled={resume.isPending}>
              <Play size={13} />
              <span>Resume</span>
            </Button>
          ) : null}
          {failedCount > 0 ? (
            <Button
              onClick={() =>
                retry.mutate(campaign.id, {
                  onSuccess: (r) => toast.success(r.message),
                  onError: (e) => toast.error((e as Error).message)
                })
              }
              disabled={retry.isPending}
            >
              <RefreshCw size={13} className={retry.isPending ? "spin" : ""} />
              <span>{retry.isPending ? "Retrying…" : `Retry (${failedCount})`}</span>
            </Button>
          ) : null}
          {campaign.status !== "active" ? (
            <Button
              onClick={() => {
                if (!window.confirm("Delete this campaign and all recipients?")) return;
                remove.mutate(campaign.id, {
                  onSuccess: () => {
                    toast.success("Campaign deleted.");
                    navigate("/whatsapp");
                  }
                });
              }}
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </Button>
          ) : null}
        </div>
      </div>

      {/* Counters */}
      <Card className="form-card">
        <div className="stats-inline">
          <span>Total <strong>{campaign.totalRecipients}</strong></span>
          <span>Sent <strong>{campaign.sentCount}</strong></span>
          <span style={{ color: "#047857" }}>Delivered <strong>{campaign.deliveredCount}</strong></span>
          <span style={{ color: "#0369a1" }}>Read <strong>{campaign.readCount}</strong></span>
          <span style={{ color: "#b91c1c" }}>Failed <strong>{campaign.failedCount}</strong></span>
        </div>
      </Card>

      {/* Recipients */}
      {recipients.length === 0 ? (
        <Card className="form-card">No recipients yet.</Card>
      ) : (
        <Card className="form-card table-card">
          <div className="data-table data-table--whatsapp-recipients">
            <div className="data-table__head">
              <span>Name</span>
              <span>Phone</span>
              <span>Status</span>
              <span>Sent</span>
              <span>Delivered</span>
              <span>Error</span>
            </div>
            {recipients.map((r) => (
              <div key={r.id} className="data-table__row">
                <span style={{ fontWeight: 600 }}>{r.name}</span>
                <span>{r.phone}</span>
                <span>
                  <StatusBadge tone={recipientStatusTone(r.status)}>{r.status}</StatusBadge>
                </span>
                <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                  {r.sentAt ? formatAbsoluteDateTime(r.sentAt) : "—"}
                </span>
                <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                  {r.deliveredAt ? formatAbsoluteDateTime(r.deliveredAt) : "—"}
                </span>
                <span style={{ fontSize: 12, color: "#b91c1c" }} title={r.errorMessage ?? ""}>
                  {r.errorCode ?? r.errorMessage ?? "—"}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
