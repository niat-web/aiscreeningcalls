import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, FileText, Send, Upload as UploadIcon, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { toast } from "@/components/ui/Toast";
import {
  useCreateWhatsappCampaign,
  useUploadWhatsappRecipients,
  useSendWhatsappCampaign,
  useWhatsappTemplates,
  type WhatsappTemplate
} from "@/hooks/useWhatsapp";

// Pull the {{1}}, {{2}}, ... placeholders out of a template body so we know
// how many variables the user needs to map. Plivo returns these inside
// `components[].text` — we scan all components and union the indexes.
function extractTemplateVarIndexes(template: WhatsappTemplate | undefined): number[] {
  if (!template) return [];
  const seen = new Set<number>();
  for (const c of (template.components ?? []) as Array<{ text?: string }>) {
    const body = c?.text ?? "";
    const matches = body.matchAll(/\{\{(\d+)\}\}/g);
    for (const m of matches) seen.add(Number(m[1]));
  }
  return Array.from(seen).sort((a, b) => a - b);
}

function readFirstNRows(file: File, n: number): Promise<{ headers: string[]; rows: string[][] }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      const parse = (line: string) => {
        const out: string[] = [];
        let field = "";
        let inQ = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (inQ) {
            if (ch === '"') {
              if (line[i + 1] === '"') {
                field += '"';
                i++;
              } else inQ = false;
            } else field += ch;
          } else if (ch === '"') inQ = true;
          else if (ch === ",") {
            out.push(field);
            field = "";
          } else field += ch;
        }
        out.push(field);
        return out.map((c) => c.trim());
      };
      const headers = lines.length > 0 ? parse(lines[0]).map((h) => h.toLowerCase().replace(/"/g, "")) : [];
      const rows = lines.slice(1, 1 + n).map(parse);
      resolve({ headers, rows });
    };
    reader.onerror = () => reject(new Error("Failed to read CSV file."));
    reader.readAsText(file);
  });
}

function buildPreview(
  template: WhatsappTemplate | undefined,
  variableMap: Record<string, string>,
  row: string[],
  headers: string[]
): string {
  if (!template) return "";
  const body = ((template.components ?? []) as Array<{ type?: string; text?: string }>)
    .filter((c) => (c?.type ?? "").toLowerCase() === "body")
    .map((c) => c?.text ?? "")
    .join("\n");

  return body.replace(/\{\{(\d+)\}\}/g, (_match, idx: string) => {
    const col = variableMap[idx];
    if (!col) return `{{${idx}}}`;
    const colIdx = headers.indexOf(col);
    if (colIdx === -1) return `{{${idx}}}`;
    return row[colIdx] ?? "";
  });
}

export default function WhatsappCampaignCreatePage() {
  const navigate = useNavigate();
  const { data: templates = [], isLoading: tplLoading } = useWhatsappTemplates("UTILITY");
  const createCampaign = useCreateWhatsappCampaign();
  const uploadRecipients = useUploadWhatsappRecipients();
  const sendCampaign = useSendWhatsappCampaign();

  const [name, setName] = useState("");
  const [templateName, setTemplateName] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("en");
  // Manual variable count, used when Plivo's template-list endpoint isn't
  // available (BYON / External Number accounts return 404 on /WhatsApp/Template/).
  // User types the number of {{n}} placeholders their approved template uses.
  const [variableCount, setVariableCount] = useState(2);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvSampleRows, setCsvSampleRows] = useState<string[][]>([]);
  const [variableMap, setVariableMap] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.name === templateName),
    [templates, templateName]
  );
  // If Plivo returned a template body, derive variable indexes from it.
  // Otherwise fall back to the manually-entered variableCount.
  const varIndexes = useMemo(() => {
    if (selectedTemplate) return extractTemplateVarIndexes(selectedTemplate);
    const n = Math.max(0, Math.min(10, Math.floor(variableCount)));
    return Array.from({ length: n }, (_, i) => i + 1);
  }, [selectedTemplate, variableCount]);

  // Default-map each variable to a reasonable CSV column on first load.
  useEffect(() => {
    if (varIndexes.length === 0 || csvHeaders.length === 0) return;
    setVariableMap((prev) => {
      const next = { ...prev };
      for (const i of varIndexes) {
        if (next[String(i)]) continue;
        // Index 1 usually maps to "name" if the column exists.
        if (i === 1 && csvHeaders.includes("name")) next[String(i)] = "name";
        else if (csvHeaders[i - 1]) next[String(i)] = csvHeaders[i - 1];
      }
      return next;
    });
  }, [varIndexes, csvHeaders]);

  async function handleFile(file: File) {
    setCsvFile(file);
    try {
      const parsed = await readFirstNRows(file, 3);
      setCsvHeaders(parsed.headers);
      setCsvSampleRows(parsed.rows);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handleSendNow() {
    if (!name.trim()) {
      toast.error("Give the campaign a name.");
      return;
    }
    if (!templateName) {
      toast.error("Pick a template.");
      return;
    }
    if (!csvFile) {
      toast.error("Upload a CSV.");
      return;
    }
    // Make sure every {{n}} has a mapping
    for (const i of varIndexes) {
      if (!variableMap[String(i)]) {
        toast.error(`Map a column for {{${i}}}.`);
        return;
      }
    }

    // 1) Create the campaign (draft).
    let createdId: string;
    try {
      const created = await createCampaign.mutateAsync({
        name: name.trim(),
        templateName: templateName.trim(),
        templateLanguage: selectedTemplate?.language ?? templateLanguage.trim() ?? "en",
        variableMap
      });
      createdId = created.id;
    } catch (e) {
      toast.error("Failed to create campaign: " + (e as Error).message);
      return;
    }

    // 2) Upload the CSV → server creates recipient rows.
    try {
      await uploadRecipients.mutateAsync({ campaignId: createdId, file: csvFile });
    } catch (e) {
      toast.error("Failed to upload CSV: " + (e as Error).message);
      navigate(`/whatsapp/${createdId}`);
      return;
    }

    // 3) Kick off sending.
    try {
      const send = await sendCampaign.mutateAsync(createdId);
      toast.success(send.message);
    } catch (e) {
      toast.error("Failed to start sending: " + (e as Error).message);
    }
    navigate(`/whatsapp/${createdId}`);
  }

  const isBusy = createCampaign.isPending || uploadRecipients.isPending || sendCampaign.isPending;

  return (
    <div className="page-stack page-compact">
      <button
        type="button"
        className="batch-detail__back"
        onClick={() => navigate("/whatsapp")}
      >
        <ArrowRight size={14} style={{ transform: "rotate(180deg)" }} />
        <span>Back to WhatsApp campaigns</span>
      </button>

      <PageHeader
        title="New WhatsApp Campaign"
        subtitle="Pick a template, upload a CSV, map variables, and send"
      />

      <Card className="form-card">
        <div className="form-grid form-grid--2">
          <label className="field">
            <span>Campaign name</span>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Java FullStack interview reminders"
            />
          </label>
          {templates.length > 0 ? (
            <label className="field">
              <span>Template (utility only)</span>
              <Select value={templateName} onChange={(e) => setTemplateName(e.target.value)}>
                <option value="">{tplLoading ? "Loading templates…" : "Pick a template"}</option>
                {templates.map((t) => (
                  <option key={`${t.name}-${t.language}`} value={t.name}>
                    {t.name} ({t.language})
                  </option>
                ))}
              </Select>
            </label>
          ) : (
            <label className="field">
              <span>Template name (approved on Plivo)</span>
              <Input
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="e.g. screening_call_notice"
              />
            </label>
          )}
        </div>

        {templates.length === 0 ? (
          <div className="form-grid form-grid--2" style={{ marginTop: 12 }}>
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
                value={variableCount}
                onChange={(e) => setVariableCount(Number(e.target.value) || 0)}
              />
            </label>
          </div>
        ) : null}

        {selectedTemplate ? (
          <div
            style={{
              marginTop: 14,
              padding: 14,
              background: "var(--lp-accent-soft, #eef2ff)",
              borderRadius: 10,
              fontSize: 13.5
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.06, color: "#6366f1", marginBottom: 6, textTransform: "uppercase" }}>
              Template preview
            </div>
            {((selectedTemplate.components ?? []) as Array<{ type?: string; text?: string }>)
              .filter((c) => (c?.type ?? "").toLowerCase() === "body")
              .map((c, i) => (
                <p key={i} style={{ whiteSpace: "pre-wrap", margin: 0 }}>{c.text}</p>
              ))}
          </div>
        ) : null}
      </Card>

      <Card className="form-card">
        <div className="section-title">Recipients</div>
        <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12 }}>
          Upload a CSV with at least <code>name</code> and <code>phone</code> columns.
          Extra columns can be mapped to template variables below.
        </p>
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
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
            }}
          />
          {csvFile ? (
            <div className="upload-card__file">
              <FileText size={16} className="upload-card__file-icon" />
              <span className="upload-card__file-name">{csvFile.name}</span>
              <span className="upload-card__file-size">
                {(csvFile.size / 1024).toFixed(1)} KB · {csvHeaders.length} columns
              </span>
              <button
                type="button"
                className="upload-card__clear"
                aria-label="Remove file"
                onClick={(e) => {
                  e.stopPropagation();
                  setCsvFile(null);
                  setCsvHeaders([]);
                  setCsvSampleRows([]);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <UploadIcon size={16} /> Click to upload CSV
            </span>
          )}
        </Card>
      </Card>

      {templateName && csvFile && varIndexes.length > 0 ? (
        <Card className="form-card">
          <div className="section-title">Map template variables → CSV columns</div>
          <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 14 }}>
            Each <code>&#123;&#123;n&#125;&#125;</code> in the template needs a column it'll
            read from for every recipient.
          </p>
          <div className="form-grid form-grid--2">
            {varIndexes.map((i) => (
              <label key={i} className="field">
                <span>{`{{${i}}}`}</span>
                <Select
                  value={variableMap[String(i)] ?? ""}
                  onChange={(e) =>
                    setVariableMap((prev) => ({ ...prev, [String(i)]: e.target.value }))
                  }
                >
                  <option value="">Pick a column</option>
                  {csvHeaders.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </Select>
              </label>
            ))}
          </div>

          {/* Preview the first 2 rendered messages so the user catches typos
              before any real send happens. Only available when Plivo returned
              the template body (i.e. selectedTemplate is set). */}
          {selectedTemplate && csvSampleRows.length > 0 ? (
            <div
              style={{
                marginTop: 18,
                padding: 16,
                background: "var(--lp-alt, #fafafa)",
                borderRadius: 10
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.06, color: "#6366f1", marginBottom: 10, textTransform: "uppercase" }}>
                Preview · first {Math.min(csvSampleRows.length, 2)} message(s)
              </div>
              {csvSampleRows.slice(0, 2).map((row, idx) => {
                const phoneIdx = csvHeaders.indexOf("phone");
                const phone = phoneIdx >= 0 ? row[phoneIdx] : "(no phone)";
                return (
                  <div key={idx} style={{ marginTop: idx === 0 ? 0 : 12 }}>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>
                      → {phone}
                    </div>
                    <div
                      style={{
                        fontSize: 13.5,
                        whiteSpace: "pre-wrap",
                        background: "#fff",
                        padding: 10,
                        borderRadius: 8,
                        border: "1px solid var(--card-border)"
                      }}
                    >
                      {buildPreview(selectedTemplate, variableMap, row, csvHeaders)}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="actions-inline actions-inline--split">
        <Button onClick={() => navigate("/whatsapp")} disabled={isBusy}>
          Cancel
        </Button>
        <Button variant="primary" onClick={handleSendNow} disabled={isBusy}>
          <Send size={14} />
          <span>{isBusy ? "Sending…" : "Send messages"}</span>
        </Button>
      </div>
    </div>
  );
}
