import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toast";
import { useQuickSendWhatsapp } from "@/hooks/useWhatsapp";

interface RecipientRow {
  id: string;
  name: string;
  phone: string;
  variables: string[];
}

function makeRow(varCount: number): RecipientRow {
  return {
    id: `r${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    name: "",
    phone: "",
    variables: Array.from({ length: varCount }, () => "")
  };
}

export default function WhatsappQuickSendPage() {
  const navigate = useNavigate();
  const quickSend = useQuickSendWhatsapp();

  const [templateName, setTemplateName] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("en");
  const [variableCount, setVariableCount] = useState(2);
  const [rows, setRows] = useState<RecipientRow[]>(() => [makeRow(2)]);

  const safeVarCount = useMemo(
    () => Math.max(0, Math.min(10, Math.floor(variableCount))),
    [variableCount]
  );

  function updateRow(id: string, patch: Partial<RecipientRow>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function updateRowVar(id: string, idx: number, value: string) {
    setRows((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const next = [...r.variables];
        next[idx] = value;
        return { ...r, variables: next };
      })
    );
  }

  function addRow() {
    setRows((prev) => [...prev, makeRow(safeVarCount)]);
  }

  function removeRow(id: string) {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  }

  // Resize each row's variables array when variableCount changes, preserving
  // any values the user already typed for the surviving indexes.
  function syncVarCount(next: number) {
    const clamped = Math.max(0, Math.min(10, Math.floor(next)));
    setVariableCount(clamped);
    setRows((prev) =>
      prev.map((r) => {
        const trimmed = r.variables.slice(0, clamped);
        while (trimmed.length < clamped) trimmed.push("");
        return { ...r, variables: trimmed };
      })
    );
  }

  function isPhoneValid(p: string): boolean {
    return /^\+\d{8,15}$/.test(p.trim());
  }

  async function handleSend() {
    if (!templateName.trim()) {
      toast.error("Enter the template name (e.g. screening_call_notice).");
      return;
    }

    const cleaned = rows
      .map((r) => ({
        name: r.name.trim(),
        phone: r.phone.trim(),
        variables: r.variables.map((v) => v.trim())
      }))
      .filter((r) => r.phone.length > 0);

    if (cleaned.length === 0) {
      toast.error("Add at least one recipient with a phone number.");
      return;
    }

    const badPhone = cleaned.find((r) => !isPhoneValid(r.phone));
    if (badPhone) {
      toast.error(`Phone "${badPhone.phone}" must be in E.164 format (e.g. +919876543210).`);
      return;
    }

    try {
      const result = await quickSend.mutateAsync({
        templateName: templateName.trim(),
        templateLanguage: templateLanguage.trim() || "en",
        recipients: cleaned
      });
      toast.success(result.message);
      navigate(`/whatsapp/${result.campaignId}`);
    } catch (e) {
      toast.error("Failed to send: " + (e as Error).message);
    }
  }

  const isBusy = quickSend.isPending;

  return (
    <div className="page-stack page-compact">
      <button
        type="button"
        className="batch-detail__back"
        onClick={() => navigate("/whatsapp")}
      >
        <ArrowRight size={14} style={{ transform: "rotate(180deg)" }} />
        <span>Back to WhatsApp</span>
      </button>

      <PageHeader
        title="Quick WhatsApp Send"
        subtitle="Send an approved template to a few recipients without uploading a CSV"
      />

      <Card className="form-card">
        <div className="section-title">Template</div>
        <div className="form-grid form-grid--3" style={{ marginTop: 10 }}>
          <label className="field">
            <span>Template name (approved on Plivo)</span>
            <Input
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="e.g. screening_call_notice"
            />
          </label>
          <label className="field">
            <span>Language code</span>
            <Input
              value={templateLanguage}
              onChange={(e) => setTemplateLanguage(e.target.value)}
              placeholder="en"
            />
          </label>
          <label className="field">
            <span>Number of variables ({"{{1}}, {{2}}, …"})</span>
            <Input
              type="number"
              min={0}
              max={10}
              value={safeVarCount}
              onChange={(e) => syncVarCount(Number(e.target.value) || 0)}
            />
          </label>
        </div>
        <p style={{ fontSize: 12.5, color: "var(--text-muted)", marginTop: 10 }}>
          WhatsApp policy: outbound messages to people who haven't replied in the
          last 24h must be an approved template. Freeform text only works inside
          an active 24-hour conversation window.
        </p>
      </Card>

      <Card className="form-card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12
          }}
        >
          <div className="section-title" style={{ margin: 0 }}>
            Recipients ({rows.length})
          </div>
          <Button onClick={addRow} disabled={isBusy}>
            <Plus size={14} />
            <span>Add recipient</span>
          </Button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {rows.map((row, idx) => (
            <Card
              key={row.id}
              style={{
                padding: 14,
                background: "var(--lp-alt, #fafafa)",
                border: "1px solid var(--card-border)"
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 10
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: "#6366f1", letterSpacing: 0.06, textTransform: "uppercase" }}>
                  Recipient #{idx + 1}
                </span>
                <button
                  type="button"
                  className="upload-card__clear"
                  aria-label="Remove recipient"
                  onClick={() => removeRow(row.id)}
                  disabled={rows.length === 1}
                  style={{ opacity: rows.length === 1 ? 0.4 : 1 }}
                >
                  <Trash2 size={14} />
                </button>
              </div>

              <div className="form-grid form-grid--2">
                <label className="field">
                  <span>Name (optional)</span>
                  <Input
                    value={row.name}
                    onChange={(e) => updateRow(row.id, { name: e.target.value })}
                    placeholder="e.g. Tirupathi"
                  />
                </label>
                <label className="field">
                  <span>Phone (E.164, e.g. +919876543210)</span>
                  <Input
                    value={row.phone}
                    onChange={(e) => updateRow(row.id, { phone: e.target.value })}
                    placeholder="+91…"
                  />
                </label>
              </div>

              {safeVarCount > 0 ? (
                <div className="form-grid form-grid--2" style={{ marginTop: 10 }}>
                  {Array.from({ length: safeVarCount }, (_, i) => (
                    <label key={i} className="field">
                      <span>{`{{${i + 1}}}`}</span>
                      <Input
                        value={row.variables[i] ?? ""}
                        onChange={(e) => updateRowVar(row.id, i, e.target.value)}
                        placeholder={`value for {{${i + 1}}}`}
                      />
                    </label>
                  ))}
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      </Card>

      <div className="actions-inline actions-inline--split">
        <Button onClick={() => navigate("/whatsapp")} disabled={isBusy}>
          Cancel
        </Button>
        <Button variant="primary" onClick={handleSend} disabled={isBusy}>
          <Send size={14} />
          <span>{isBusy ? "Sending…" : `Send to ${rows.filter((r) => r.phone.trim()).length} recipient(s)`}</span>
        </Button>
      </div>
    </div>
  );
}
