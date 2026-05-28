import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Search, Bot, X, Copy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useAgents, useAgent, useCreateAgent } from "@/hooks/useAgents";
import { toast } from "@/components/ui/Toast";
import type { AgentRecord } from "@/types";

interface CloneAgentModalProps {
  open: boolean;
  onClose: () => void;
}

// Fields we drop when sending the clone payload — server assigns them anew.
//   - id / updatedAt / costPerMinute: server-managed
//   - inboundNumberId: an inbound DID can only ring ONE agent. Carrying this
//     over would either silently fail (number still points at the source) or
//     steal the source's inbound routing — both are wrong. Clone starts with
//     no inbound number; user assigns one explicitly in the Inbound tab.
//   - telephonyCredentialId: reset so the clone falls back to the org default
//     outbound number/credential (resolved at call time), matching the
//     behavior of a freshly-created agent.
const STRIP_KEYS = new Set<keyof AgentRecord>([
  "id",
  "updatedAt",
  "costPerMinute",
  "inboundNumberId",
  "telephonyCredentialId"
]);

function stripServerFields(agent: AgentRecord): Partial<AgentRecord> {
  const out: Partial<AgentRecord> = {};
  for (const key of Object.keys(agent) as (keyof AgentRecord)[]) {
    if (STRIP_KEYS.has(key)) continue;
    (out as Record<string, unknown>)[key] = agent[key];
  }
  return out;
}

export function CloneAgentModal({ open, onClose }: CloneAgentModalProps) {
  const navigate = useNavigate();
  const { data: agents = [] } = useAgents();
  const createAgent = useCreateAgent();

  const [search, setSearch] = useState("");
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");

  // Fetch the full source agent (includes every field) only when selected.
  const sourceAgentQuery = useAgent(selectedAgentId ?? undefined);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setSelectedAgentId(null);
      setNewName("");
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !createAgent.isPending) onClose();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, createAgent.isPending, onClose]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return agents;
    return agents.filter((a) => a.name.toLowerCase().includes(q));
  }, [agents, search]);

  async function handleClone() {
    if (!selectedAgentId || !newName.trim()) return;
    const source = sourceAgentQuery.data;
    if (!source) {
      toast.error("Source agent is still loading. Please wait a moment and try again.");
      return;
    }
    const payload: Partial<AgentRecord> = {
      ...stripServerFields(source),
      name: newName.trim()
    };
    try {
      const created = await createAgent.mutateAsync(payload);
      onClose();
      navigate(`/agents/${created.id}/agent`);
    } catch {
      toast.error("Failed to clone agent. Please try again.");
    }
  }

  if (!open) return null;

  const canClone =
    Boolean(selectedAgentId) &&
    newName.trim().length > 0 &&
    !createAgent.isPending &&
    sourceAgentQuery.isFetched;

  return createPortal(
    <div
      className="confirm-dialog__backdrop"
      onClick={() => {
        if (!createAgent.isPending) onClose();
      }}
    >
      <div
        className="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="clone-agent-title"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 520, width: "100%" }}
      >
        <button
          type="button"
          className="confirm-dialog__close"
          aria-label="Close"
          onClick={onClose}
          disabled={createAgent.isPending}
        >
          <X size={16} />
        </button>
        <h3 id="clone-agent-title" className="confirm-dialog__title">
          Clone an Agent
        </h3>

        {/* Search bar — full width inside the modal */}
        <div
          style={{
            marginTop: 12,
            marginBottom: 8,
            position: "relative",
            width: "100%"
          }}
        >
          <Search
            size={14}
            style={{
              position: "absolute",
              left: 12,
              top: "50%",
              transform: "translateY(-50%)",
              color: "var(--text-muted)",
              pointerEvents: "none"
            }}
          />
          <Input
            placeholder="Search agents..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoFocus
            style={{ width: "100%", paddingLeft: 34 }}
          />
        </div>

        {/* Agent list — full width inside the modal */}
        <div
          style={{
            maxHeight: 240,
            overflowY: "auto",
            border: "1px solid var(--border, rgba(0,0,0,0.08))",
            borderRadius: 10,
            padding: 4,
            width: "100%",
            boxSizing: "border-box"
          }}
        >
          {filtered.length === 0 ? (
            <div className="helper-text" style={{ padding: 12 }}>
              No agents match "{search}".
            </div>
          ) : (
            filtered.map((agent) => {
              const isSelected = agent.id === selectedAgentId;
              return (
                <button
                  type="button"
                  key={agent.id}
                  onClick={() => {
                    setSelectedAgentId(agent.id);
                    if (!newName.trim()) {
                      setNewName(`${agent.name} (Copy)`);
                    }
                  }}
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 12px",
                    borderRadius: 8,
                    background: isSelected ? "var(--blue-soft, #eef4ff)" : "transparent",
                    border: isSelected
                      ? "1px solid var(--blue, #2563eb)"
                      : "1px solid transparent",
                    cursor: "pointer",
                    textAlign: "left",
                    marginBottom: 4
                  }}
                >
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      background: "var(--slate-soft, #f1f5f9)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0
                    }}
                  >
                    <Bot size={14} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600 }}>{agent.name}</div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      {agent.telephonyProvider} · {agent.llmProvider}/{agent.llmModel}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* New name input — only shown after an agent is picked */}
        {selectedAgentId ? (
          <div style={{ marginTop: 14, width: "100%" }}>
            <label
              style={{
                display: "block",
                fontSize: 13,
                fontWeight: 600,
                marginBottom: 6
              }}
            >
              New agent name
            </label>
            <Input
              placeholder="Enter a name for the cloned agent"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ width: "100%" }}
            />
          </div>
        ) : null}

        <div className="confirm-dialog__actions" style={{ marginTop: 16 }}>
          <Button onClick={onClose} disabled={createAgent.isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleClone}
            disabled={!canClone}
          >
            <Copy size={13} />
            <span>{createAgent.isPending ? "Cloning…" : "Clone Selected"}</span>
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
