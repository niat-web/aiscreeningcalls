import { useRef, useState } from "react";
import { Copy, Check, Share2, Cpu, CircleCheck, Circle, Pencil } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useTelephonyCredentials } from "@/hooks/useTelephonyCredentials";
import type { AgentRecord } from "@/types";

interface AgentSummaryCardProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
  onCopyId: () => void;
  onShare: () => void;
}

export function AgentSummaryCard({ agent, onAgentChange, onCopyId, onShare }: AgentSummaryCardProps) {
  const [idCopied, setIdCopied] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const { data: telephonyCreds = [] } = useTelephonyCredentials(agent.telephonyProvider);
  const activeCred =
    telephonyCreds.find((c) => c.id === agent.telephonyCredentialId) ??
    telephonyCreds.find((c) => c.isDefault) ??
    null;
  const providerLabel = "Plivo";
  const telephonyChip = activeCred
    ? `${providerLabel} · ${activeCred.name} (${activeCred.phoneNumber})`
    : providerLabel;

  function handleCopyId() {
    onCopyId();
    setIdCopied(true);
    setTimeout(() => setIdCopied(false), 2000);
  }

  function handleShare() {
    onShare();
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2000);
  }

  return (
    <div className="ab-summary">
      <div className="ab-summary__top">
        {/* The name is editable. Wrap the input in an explicit "name editor"
            so the user can SEE it's a field (border on hover/focus, pencil
            hint, click-anywhere-to-edit). Without this it looks like static
            page title text. */}
        <div
          className="ab-summary__name-wrap"
          onClick={() => nameInputRef.current?.focus()}
          title="Click to rename this agent"
        >
          <input
            ref={nameInputRef}
            className="ab-summary__name"
            value={agent.name}
            placeholder="My New Agent"
            aria-label="Agent name (editable)"
            onChange={(event) => onAgentChange({ name: event.target.value })}
          />
          <Pencil size={14} className="ab-summary__name-pencil" aria-hidden="true" />
        </div>
        <div className="ab-summary__actions">
          <Button onClick={handleCopyId}>
            {idCopied ? <><Check size={14} /><span>Copied</span></> : <><Copy size={14} /><span>ID</span></>}
          </Button>
          <Button onClick={handleShare}>
            {shareCopied ? <><Check size={14} /><span>Copied</span></> : <><Share2 size={14} /><span>Share</span></>}
          </Button>
        </div>
      </div>

      <div className="ab-summary__chips">
        <div className="ab-summary__chip ab-summary__chip--provider">
          <Cpu size={13} />
          <span>{telephonyChip}</span>
        </div>
        <div className="ab-summary__chip">
          <span>{agent.llmProvider} / {agent.llmModel}</span>
        </div>
        <div className="ab-summary__chip">
          <span>STT: {agent.sttProvider}</span>
        </div>
        <div className="ab-summary__chip">
          <span>TTS: {agent.ttsProvider}</span>
        </div>
      </div>

      {(() => {
        const steps = [
          { key: "transcriber", label: "Transcriber", color: "violet", done: Boolean(agent.sttProvider && agent.sttModel) },
          { key: "llm", label: "LLM", color: "blue", done: Boolean(agent.llmProvider && agent.llmModel) },
          { key: "voice", label: "Voice", color: "cyan", done: Boolean(agent.ttsProvider && agent.ttsModel) },
          { key: "telephony", label: "Telephony", color: "amber", done: Boolean(agent.telephonyProvider && agent.telephonyCredentialId) },
          { key: "platform", label: "Platform", color: "pink", done: Boolean(agent.id && agent.updatedAt) }
        ];
        const doneCount = steps.filter((s) => s.done).length;
        const pct = Math.round((doneCount / steps.length) * 100);

        return (
          <div className="ab-progress">
            <div className="ab-progress__head">
              <span className="ab-progress__title">Setup progress</span>
              <span className="ab-progress__count" data-complete={pct === 100}>
                {doneCount} / {steps.length} ready
              </span>
            </div>
            <div className="ab-progress__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              {steps.map((step) => (
                <span
                  key={step.key}
                  className="ab-progress__segment"
                  data-color={step.color}
                  data-done={step.done}
                  title={`${step.label}: ${step.done ? "configured" : "not set"}`}
                />
              ))}
            </div>
            <div className="ab-progress__legend">
              {steps.map((step) => (
                <span key={step.key} className="ab-progress__legend-item" data-done={step.done}>
                  {step.done ? <CircleCheck size={11} /> : <Circle size={11} />}
                  <span>{step.label}</span>
                </span>
              ))}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
