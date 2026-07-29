import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Download, ExternalLink, FileText, X, Upload, Rocket, Zap, RotateCcw, PauseCircle, Star, Info } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { CsvPreview } from "@/components/ui/CsvPreview";
import { useAgents } from "@/hooks/useAgents";
import { useNumbers } from "@/hooks/useNumbers";
import { useCreateBatch, useStartBatch, useUploadBatchItems } from "@/hooks/useBatches";
import { toast } from "@/components/ui/Toast";

const BATCH_PREP_SHEET_URL =
  "https://docs.google.com/spreadsheets/d/1LqE2BFFbX0QynGE-4QntNlzgp3MxbOgx1mx76ov_x_g/edit?gid=1488838885#gid=1488838885";

export default function BatchCreatePage() {
  const navigate = useNavigate();
  const { data: agents = [] } = useAgents();
  const { data: numbers = [] } = useNumbers();
  const createBatch = useCreateBatch();
  const startBatch = useStartBatch();
  const uploadBatchItems = useUploadBatchItems();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  // No default agent — the user must explicitly pick one ("Select an agent").
  const [agentId, setAgentId] = useState("");
  const [telephonyProvider, setTelephonyProvider] = useState("plivo");
  const [fromNumberPhone, setFromNumberPhone] = useState(numbers[0]?.phoneNumber ?? "");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  // Pre-flight CSV validity (mirrors the server's column rules). When a file is
  // attached it must parse cleanly before either button is enabled.
  const [csvOk, setCsvOk] = useState(false);
  // Tracks which button the user clicked so only that button shows its
  // loading text — clicking "Create Draft" should not make "Launch Batch"
  // say "Launching..." (and vice versa).
  const [action, setAction] = useState<"draft" | "launch" | null>(null);
  // Optional scheduled start (raw datetime-local string; "" = none). When set,
  // the batch is created + items uploaded as pending, and the batchScheduler
  // auto-launches it at this instant — exactly like a scheduled campaign.
  const [scheduledStartAt, setScheduledStartAt] = useState("");

  // Default the from-number to the first available once it loads. The agent is
  // intentionally NOT defaulted — the user picks it from "Select an agent".
  useEffect(() => {
    if (!fromNumberPhone && numbers.length) setFromNumberPhone(numbers[0].phoneNumber);
  }, [numbers, fromNumberPhone]);

  const canSubmit = name.trim() && agentId && telephonyProvider && fromNumberPhone;
  const isWorking = createBatch.isPending || startBatch.isPending || uploadBatchItems.isPending;
  const isScheduled = scheduledStartAt.trim().length > 0;
  // datetime-local min = local "now" so the picker blocks past times in the UI.
  const nowLocalMin = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);

  // Validate + convert the optional schedule into an absolute ISO instant.
  function resolveScheduleIso(): { iso?: string; error?: string } {
    if (!scheduledStartAt) return {};
    const d = new Date(scheduledStartAt);
    if (Number.isNaN(d.getTime())) return { error: "Invalid schedule time." };
    if (d.getTime() <= Date.now()) return { error: "Schedule time must be in the future." };
    return { iso: d.toISOString() };
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setCsvFile(file);
    // Validity is recomputed by CsvPreview once it parses; clear it until then.
    if (!file) setCsvOk(false);
  }

  function handleClearFile(e: React.MouseEvent) {
    e.stopPropagation();
    setCsvFile(null);
    setCsvOk(false);
    if (fileInputRef.current) {
      // Reset the input so the same file can be re-selected later.
      fileInputRef.current.value = "";
    }
  }

  function handleCreateDraft() {
    if (!canSubmit) {
      toast.error("Please fill in all required fields.");
      return;
    }
    const sched = resolveScheduleIso();
    if (sched.error) {
      toast.error(sched.error);
      return;
    }

    setAction("draft");
    createBatch.mutate(
      {
        name: name.trim(),
        agentId,
        telephonyProvider,
        fromNumber: fromNumberPhone,
        ...(sched.iso ? { scheduledStartAt: sched.iso } : {})
      },
      {
        onSuccess: (batch) => {
          // If the user uploaded a CSV on this page, persist its rows as
          // pending items so the Items tab is populated when they land on
          // the detail page. Without this the CSV gets dropped on the
          // floor when "Create Draft" is clicked.
          if (csvFile) {
            uploadBatchItems.mutate(
              { batchId: batch.id, file: csvFile },
              {
                onSuccess: (result) => {
                  setAction(null);
                  toast.success(
                    sched.iso
                      ? `Scheduled — ${result.count} item(s) uploaded. Auto-starts at the set time.`
                      : `Draft created — ${result.count} item(s) uploaded.`
                  );
                  navigate(`/batches/${batch.id}/items`);
                },
                onError: (err) => {
                  setAction(null);
                  // Surface the actual API error (e.g. "CSV must contain
                  // 'name' and 'phone' columns.") so the user can fix the
                  // CSV instead of seeing a generic failure.
                  const apiMessage =
                    (err as { response?: { data?: { message?: string } } })?.response?.data
                      ?.message ?? "Unknown error.";
                  toast.error(`CSV upload failed: ${apiMessage}`);
                  navigate(`/batches/${batch.id}/overview`);
                }
              }
            );
          } else {
            setAction(null);
            toast.success(
              sched.iso
                ? "Scheduled — upload items before the start time so it can launch."
                : "Draft created."
            );
            navigate(`/batches/${batch.id}/overview`);
          }
        },
        onError: () => {
          setAction(null);
          toast.error("Failed to create batch.");
        }
      }
    );
  }

  function handleLaunch() {
    if (!canSubmit) {
      toast.error("Please fill in all required fields.");
      return;
    }
    if (!csvFile) {
      toast.error("Please upload a CSV file with name and phone columns.");
      return;
    }
    const sched = resolveScheduleIso();
    if (sched.error) {
      toast.error(sched.error);
      return;
    }

    setAction("launch");
    createBatch.mutate(
      {
        name: name.trim(),
        agentId,
        telephonyProvider,
        fromNumber: fromNumberPhone,
        ...(sched.iso ? { scheduledStartAt: sched.iso } : {})
      },
      {
        onSuccess: (batch) => {
          if (sched.iso) {
            // Scheduled: upload items as PENDING (no immediate dial) — the
            // batchScheduler auto-starts them at the chosen time.
            uploadBatchItems.mutate(
              { batchId: batch.id, file: csvFile },
              {
                onSuccess: () => {
                  setAction(null);
                  toast.success(`Batch scheduled for ${new Date(sched.iso!).toLocaleString()}.`);
                  navigate(`/batches/${batch.id}/overview`);
                },
                onError: (err) => {
                  setAction(null);
                  const apiMessage =
                    (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
                    "Unknown error.";
                  toast.error(`CSV upload failed: ${apiMessage}`);
                  navigate(`/batches/${batch.id}/overview`);
                }
              }
            );
            return;
          }
          startBatch.mutate(
            { batchId: batch.id, file: csvFile },
            {
              onSuccess: (result) => {
                setAction(null);
                toast.success(result.message);
                navigate(`/batches/${batch.id}/overview`);
              },
              onError: () => {
                setAction(null);
                toast.error("Batch created but failed to start. Go to the batch detail page to try again.");
                navigate(`/batches/${batch.id}/overview`);
              }
            }
          );
        },
        onError: () => {
          setAction(null);
          toast.error("Failed to create batch.");
        }
      }
    );
  }

  return (
    <div className="page-stack">
      <PageHeader title="Create Batch" subtitle="Configure a one-off CSV-driven screening batch" />
      <Card className="form-card">
        <div className="form-grid form-grid--2" style={{ alignItems: "start" }}>
          {/* Left column: name, provider, from-number, schedule */}
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <label className="field">
              <span>Batch Name</span>
              <Input placeholder="Batch name" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field">
              <span>Telephony Provider</span>
              <Select value={telephonyProvider} onChange={(e) => setTelephonyProvider(e.target.value)}>
                <option value="plivo">Plivo</option>
              </Select>
            </label>
            <label className="field">
              <span>From Number</span>
              <Select value={fromNumberPhone} onChange={(e) => setFromNumberPhone(e.target.value)}>
                {!numbers.length ? <option>No numbers available</option> : null}
                {numbers.map((number) => (
                  <option key={number.id} value={number.phoneNumber}>
                    {number.phoneNumber}
                  </option>
                ))}
              </Select>
            </label>
            <label className="field">
              <span>Schedule start (optional)</span>
              <Input
                type="datetime-local"
                min={nowLocalMin}
                value={scheduledStartAt}
                onChange={(e) => setScheduledStartAt(e.target.value)}
              />
            </label>
          </div>
          {/* Right column: agent + CSV upload */}
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="field">
              <span>Select Agent</span>
              <SearchableSelect
                value={agentId}
                onChange={setAgentId}
                options={agents.map((agent) => ({ value: agent.id, label: agent.name }))}
                includeAll={false}
                allLabel={agents.length ? "Select an agent" : "No agents available"}
                placeholder="Search agents…"
                visibleRows={6}
              />
            </div>
        <Card
          className="upload-card"
          style={{ cursor: "pointer", textAlign: "center", padding: "1rem 1.25rem", marginTop: 0 }}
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
              <span className="upload-card__file-size">
                {(csvFile.size / 1024).toFixed(1)} KB
              </span>
              <button
                type="button"
                className="upload-card__clear"
                aria-label="Remove file"
                title="Remove file"
                onClick={handleClearFile}
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <div className="upload-card__prompt">
              <span className="upload-card__prompt-icon">
                <Upload size={18} />
              </span>
              <span className="upload-card__prompt-title">Click to upload CSV</span>
              <span className="upload-card__prompt-sub">Expected columns: name, phone, email</span>
            </div>
          )}
        </Card>
        <div className="template-hint" style={{ marginTop: 0 }}>
          <span>New here? Use this template to format your CSV correctly.</span>
          <div className="template-hint__actions">
            <a
              href={BATCH_PREP_SHEET_URL}
              target="_blank"
              rel="noreferrer"
              className="template-hint__link"
              onClick={(e) => e.stopPropagation()}
            >
              <ExternalLink size={13} />
              <span>Open sheet to prepare</span>
            </a>
            <a
              href="/batch-template.csv"
              download="batch-template.csv"
              className="template-hint__link"
              onClick={(e) => e.stopPropagation()}
            >
              <Download size={13} />
              <span>Download CSV template</span>
            </a>
          </div>
        </div>
          </div>
        </div>
        <div className="actions-inline actions-inline--split">
          <Button onClick={() => navigate("/batches")} disabled={isWorking}>
            Cancel
          </Button>
          <div className="actions-inline">
            {/* Draft can be saved without a CSV, but an attached file must be
                valid. Launch always needs a valid CSV. */}
            <Button
              onClick={handleCreateDraft}
              disabled={isWorking || !canSubmit || (!!csvFile && !csvOk)}
            >
              {action === "draft" ? "Creating draft…" : "Create Draft"}
            </Button>
            <Button
              variant="primary"
              onClick={handleLaunch}
              disabled={isWorking || !canSubmit || !csvFile || !csvOk}
            >
              {action === "launch"
                ? isScheduled
                  ? "Scheduling…"
                  : "Launching…"
                : isScheduled
                  ? "Schedule Batch"
                  : "Launch Batch"}
            </Button>
          </div>
        </div>
      </Card>

      {/* Once a CSV is attached, this section becomes the parsed-contacts
          preview (replacing the how-it-works guide). The guide returns when no
          file is selected. */}
      {csvFile ? (
        <Card className="form-card">
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: 8,
                background: "var(--blue-soft, #fff3ea)",
                color: "var(--blue, #f25c05)"
              }}
            >
              <FileText size={16} />
            </span>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>Uploaded contacts</h3>
              <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
                Review the parsed rows below before you create or launch the batch.
              </p>
            </div>
          </div>
          <CsvPreview file={csvFile} onResult={(ok) => setCsvOk(ok)} />
        </Card>
      ) : (
        <Card className="form-card">
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 30,
                height: 30,
                borderRadius: 8,
                background: "var(--blue-soft, #fff3ea)",
                color: "var(--blue, #f25c05)"
              }}
            >
              <Info size={16} />
            </span>
            <div>
              <h3 style={{ margin: 0, fontSize: 16 }}>How batches work</h3>
              <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
                A quick guide so you know what happens after you save.
              </p>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
              gap: 14,
              marginTop: 14
            }}
          >
            <HelpItem
              icon={<Upload size={16} />}
              title="1. Upload your contacts (CSV)"
              text="A batch is a one-off list of people to call. Upload a CSV with name, phone and (optional) email columns — use the template above if you're unsure of the format."
            />
            <HelpItem
              icon={<Rocket size={16} />}
              title="2. Create Draft vs Launch Batch"
              text="Create Draft saves the list without calling, so you can review the rows on the Items page and launch later. Launch Batch needs a CSV and starts dialing right away."
            />
            <HelpItem
              icon={<Zap size={16} />}
              title="Calls start immediately"
              text="Unlike scheduled campaigns, a batch begins dialing as soon as you launch it — there's no fixed calling-hours window. The selected agent runs the call and the From Number is the caller ID."
            />
            <HelpItem
              icon={<RotateCcw size={16} />}
              title="Automatic retries"
              text="Calls that aren't answered (no answer, busy or failed) are retried automatically — up to 3 attempts, about 5 minutes apart. You can also manually retry the unreachable contacts anytime from the batch page."
            />
            <HelpItem
              icon={<PauseCircle size={16} />}
              title="Pause or resume anytime"
              text="You can pause a running batch from its page — queued calls stop — and resume it whenever you're ready."
            />
            <HelpItem
              icon={<Star size={16} />}
              title="Automatic ratings"
              text="After each completed call the transcript is rated automatically and appears in this batch's Ratings, so you can review how every call went."
            />
          </div>
        </Card>
      )}
    </div>
  );
}

function HelpItem({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <span
        style={{
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 30,
          height: 30,
          borderRadius: 8,
          background: "var(--slate-soft, #f1f5f9)",
          color: "var(--text-secondary)"
        }}
      >
        {icon}
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 650, color: "var(--text-primary)" }}>{title}</div>
        <p style={{ margin: "3px 0 0", fontSize: 12.5, lineHeight: 1.5, color: "var(--text-muted)" }}>{text}</p>
      </div>
    </div>
  );
}
