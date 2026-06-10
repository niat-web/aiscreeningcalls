import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";
import { api } from "@/lib/api";

interface AiPromptModalProps {
  open: boolean;
  currentPrompt: string;
  onClose: () => void;
  onApply: (prompt: string) => void;
}

/**
 * In-page "AI Edit" for the agent system prompt. The user describes a change in
 * plain English; Gemini 2.5 Flash rewrites the full prompt (server endpoint
 * POST /agents/prompt-assist). The result is shown as an editable preview so the
 * user can tweak it before applying — nothing is changed until "Apply".
 */
export function AiPromptModal({ open, currentPrompt, onClose, onApply }: AiPromptModalProps) {
  const [instruction, setInstruction] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setInstruction("");
    setResult(null);
    setError(null);
    setLoading(false);
  }

  function handleClose() {
    reset();
    onClose();
  }

  async function handleGenerate() {
    if (!instruction.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.post<{ prompt: string }>("/agents/prompt-assist", {
        currentPrompt,
        instruction: instruction.trim()
      });
      setResult(res.data.prompt);
    } catch (e) {
      const msg =
        (e as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        "Couldn't edit the prompt. Please try again.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  function handleApply() {
    if (result == null) return;
    onApply(result);
    handleClose();
  }

  const footer =
    result == null ? (
      <>
        <Button onClick={handleClose}>Cancel</Button>
        <Button variant="primary" onClick={handleGenerate} disabled={!instruction.trim() || loading}>
          <Sparkles size={14} />
          <span>{loading ? "Editing with Gemini…" : "Generate with AI"}</span>
        </Button>
      </>
    ) : (
      <>
        <Button onClick={() => setResult(null)}>Back</Button>
        <Button variant="primary" onClick={handleApply}>
          Apply to prompt
        </Button>
      </>
    );

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="AI Edit — Agent Prompt"
      subtitle="Describe the change in plain English; Gemini 2.5 Flash rewrites the prompt."
      width={640}
      footer={footer}
    >
      {result == null ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <Textarea
            placeholder="e.g. Add a question about notice period, and make the overall tone a bit warmer."
            value={instruction}
            rows={4}
            onChange={(e) => setInstruction(e.target.value)}
          />
          {error ? (
            <p style={{ color: "#dc2626", fontSize: 13, margin: 0 }}>{error}</p>
          ) : (
            <p style={{ color: "var(--text-muted)", fontSize: 12, margin: 0, lineHeight: 1.5 }}>
              The AI keeps your existing prompt and applies just this change. You'll preview the
              result before it replaces anything.
            </p>
          )}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <p style={{ fontSize: 12, color: "var(--text-muted)", margin: 0 }}>
            Preview — edit anything you like, then Apply.
          </p>
          <Textarea value={result} rows={16} onChange={(e) => setResult(e.target.value)} />
        </div>
      )}
    </Modal>
  );
}
