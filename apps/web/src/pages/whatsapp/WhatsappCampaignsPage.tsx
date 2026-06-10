import { Link, useNavigate } from "react-router-dom";
import { Plus, MessageCircle, CheckCircle2, XCircle, Send, Zap } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useWhatsappCampaigns, type WhatsappCampaign } from "@/hooks/useWhatsapp";
import { formatAbsoluteDateTime } from "@/lib/utils";

function statusTone(s: WhatsappCampaign["status"]): "success" | "info" | "warning" | "neutral" {
  switch (s) {
    case "active":
      return "info";
    case "completed":
      return "success";
    case "paused":
      return "warning";
    default:
      return "neutral";
  }
}

export default function WhatsappCampaignsPage() {
  const navigate = useNavigate();
  const { data: campaigns = [], isLoading } = useWhatsappCampaigns();

  // Top-level totals across all campaigns visible on this page.
  const totalRecipients = campaigns.reduce((s, c) => s + c.totalRecipients, 0);
  const totalSent = campaigns.reduce((s, c) => s + c.sentCount, 0);
  const totalDelivered = campaigns.reduce((s, c) => s + c.deliveredCount, 0);
  const totalFailed = campaigns.reduce((s, c) => s + c.failedCount, 0);

  return (
    <div className="page-stack page-compact">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="WhatsApp"
          subtitle="Send approved template messages to your contacts"
        />
        <div style={{ display: "flex", gap: 8 }}>
          <Link to="/whatsapp/send">
            <Button>
              <Zap size={14} />
              <span>Quick Send</span>
            </Button>
          </Link>
          <Link to="/whatsapp/new">
            <Button variant="primary">
              <Plus size={14} />
              <span>New WhatsApp Campaign</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="ch-stats" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><MessageCircle size={16} /></div>
          <div>
            <div className="ch-stat__value">{campaigns.length}</div>
            <div className="ch-stat__label">Total campaigns</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Send size={16} /></div>
          <div>
            <div className="ch-stat__value">{totalSent.toLocaleString("en-IN")}</div>
            <div className="ch-stat__label">Messages sent</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><CheckCircle2 size={16} /></div>
          <div>
            <div className="ch-stat__value">{totalDelivered.toLocaleString("en-IN")}</div>
            <div className="ch-stat__label">Delivered</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><XCircle size={16} /></div>
          <div>
            <div className="ch-stat__value">{totalFailed.toLocaleString("en-IN")}</div>
            <div className="ch-stat__label">Failed</div>
          </div>
        </div>
      </div>

      {isLoading ? <Card className="form-card">Loading campaigns…</Card> : null}

      {!isLoading && campaigns.length === 0 ? (
        <EmptyState
          title="No WhatsApp campaigns yet"
          description="Create a campaign, pick an approved template, upload a CSV — and start sending."
        >
          <div style={{ marginTop: 16 }}>
            <Link to="/whatsapp/new">
              <Button variant="primary">
                <Plus size={14} /> Create your first WhatsApp campaign
              </Button>
            </Link>
          </div>
        </EmptyState>
      ) : null}

      {!isLoading && campaigns.length > 0 ? (
        <Card className="form-card table-card">
          <div className="data-table data-table--whatsapp">
            <div className="data-table__head">
              <span>Campaign</span>
              <span>Template</span>
              <span>Status</span>
              <span style={{ textAlign: "right" }}>Sent</span>
              <span style={{ textAlign: "right" }}>Delivered</span>
              <span style={{ textAlign: "right" }}>Failed</span>
              <span>Created</span>
            </div>
            {campaigns.map((c) => (
              <div
                key={c.id}
                className="data-table__row data-table__row--clickable"
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/whatsapp/${c.id}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    navigate(`/whatsapp/${c.id}`);
                  }
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <strong>{c.name}</strong>
                  <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{c.fromNumber}</span>
                </div>
                <span style={{ fontSize: 13 }}>{c.templateName}</span>
                <span>
                  <StatusBadge tone={statusTone(c.status)}>{c.status}</StatusBadge>
                </span>
                <span style={{ textAlign: "right", fontWeight: 600 }}>
                  {c.sentCount} / {c.totalRecipients}
                </span>
                <span style={{ textAlign: "right", fontWeight: 600, color: "#047857" }}>
                  {c.deliveredCount}
                </span>
                <span style={{ textAlign: "right", fontWeight: 600, color: c.failedCount > 0 ? "#b91c1c" : "var(--text-muted)" }}>
                  {c.failedCount}
                </span>
                <span style={{ fontSize: 12.5, color: "var(--text-muted)" }} title={c.createdAt}>
                  {formatAbsoluteDateTime(c.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
