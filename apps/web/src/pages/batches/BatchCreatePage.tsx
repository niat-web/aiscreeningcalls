import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Download, FileText, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { useAgents } from "@/hooks/useAgents";
import { useNumbers } from "@/hooks/useNumbers";
import { useCreateBatch, useStartBatch, useUploadBatchItems } from "@/hooks/useBatches";
import { toast } from "@/components/ui/Toast";

export default function BatchCreatePage() {
  const navigate = useNavigate();
  const { data: agents = [] } = useAgents();
  const { data: numbers = [] } = useNumbers();
  const createBatch = useCreateBatch();
  const startBatch = useStartBatch();
  const uploadBatchItems = useUploadBatchItems();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "");
  const [telephonyProvider, setTelephonyProvider] = useState("plivo");
  const [fromNumberPhone, setFromNumberPhone] = useState(numbers[0]?.phoneNumber ?? "");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  // Tracks which button the user clicked so only that button shows its
  // loading text — clicking "Create Draft" should not make "Launch Batch"
  // say "Launching..." (and vice versa).
  const [action, setAction] = useState<"draft" | "launch" | null>(null);

  if (!agentId && agents.length) setAgentId(agents[0].id);
  if (!fromNumberPhone && numbers.length) setFromNumberPhone(numbers[0].phoneNumber);

  const canSubmit = name.trim() && agentId && telephonyProvider && fromNumberPhone;
  const isWorking = createBatch.isPending || startBatch.isPending || uploadBatchItems.isPending;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setCsvFile(file);
  }

  function handleClearFile(e: React.MouseEvent) {
    e.stopPropagation();
    setCsvFile(null);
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

    setAction("draft");
    createBatch.mutate(
      { name: name.trim(), agentId, telephonyProvider, fromNumber: fromNumberPhone },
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
                  toast.success(`Draft created — ${result.count} item(s) uploaded.`);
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
            toast.success("Draft created.");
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

    setAction("launch");
    createBatch.mutate(
      { name: name.trim(), agentId, telephonyProvider, fromNumber: fromNumberPhone },
      {
        onSuccess: (batch) => {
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
        <div className="form-grid form-grid--2">
          <label className="field">
            <span>Batch Name</span>
            <Input placeholder="Batch name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Select Agent</span>
            <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              {!agents.length ? <option>No agents available</option> : null}
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </Select>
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
            "Click to upload CSV. Expected columns: name, phone, email."
          )}
        </Card>
        <div className="template-hint">
          <span>New here? Use this template to format your CSV correctly.</span>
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
        <div className="actions-inline actions-inline--split">
          <Button onClick={() => navigate("/batches")} disabled={isWorking}>
            Cancel
          </Button>
          <div className="actions-inline">
            <Button onClick={handleCreateDraft} disabled={isWorking || !canSubmit}>
              {action === "draft" ? "Creating draft…" : "Create Draft"}
            </Button>
            <Button variant="primary" onClick={handleLaunch} disabled={isWorking || !canSubmit}>
              {action === "launch" ? "Launching…" : "Launch Batch"}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
