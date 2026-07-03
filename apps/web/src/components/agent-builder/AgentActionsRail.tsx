import { useState, type CSSProperties } from "react";
import {
  Trash2, Phone, Save, MessageSquare, Clock, ChevronRight, Star,
  Plus, X, Braces, FileBarChart, ExternalLink
} from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useRatings } from "@/hooks/useRatings";
import type { AgentRecord } from "@/types";

// name / phone / email are available on every call (filled from the contact's
// first-class fields). Custom variables come from the agent record.
const BUILTIN_VARIABLES = ["name", "phone", "email"];

function formatUpdatedAt(updatedAt?: string) {
  if (!updatedAt) return null;
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return updatedAt;
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (sameDay) return `Saved today at ${time}`;
  return `Saved ${date.toLocaleDateString([], { month: "short", day: "numeric" })} · ${time}`;
}

interface AgentActionsRailProps {
  agent?: AgentRecord;
  isDirty?: boolean;
  isSaving?: boolean;
  isDeleting?: boolean;
  isChatOpen?: boolean;
  onSave?: () => void;
  onDelete?: () => void;
  onSetInbound?: () => void;
  onRequestTest?: (mode: "call" | "browser", phoneNumber: string, variables?: Record<string, string>) => void;
  onInsertVariable?: (name: string) => void;
  onAddVariable?: (name: string) => void;
  onRemoveVariable?: (name: string) => void;
  onToggleChat?: () => void;
}

export function AgentActionsRail({
  agent,
  isDirty,
  isSaving,
  isDeleting,
  isChatOpen,
  onSave,
  onDelete,
  onRequestTest,
  onInsertVariable,
  onAddVariable,
  onRemoveVariable,
  onToggleChat
}: AgentActionsRailProps) {
  const [phoneNumber, setPhoneNumber] = useState("+91");
  // Per-variable values entered for a personalized TEST call (no CSV for one dial).
  const [testVars, setTestVars] = useState<Record<string, string>>({});
  // "Add variable" modal state.
  const [addOpen, setAddOpen] = useState(false);
  const [newVar, setNewVar] = useState("");
  const [addError, setAddError] = useState("");

  // Require a proper E.164 number (leading + and 10–15 digits). The old
  // `.length < 10` check counted the "+91" prefix as digits, so "+911234567"
  // (7 real digits) passed and dialed an under-length number.
  const isPhoneValid = /^\+\d{10,15}$/.test(phoneNumber.trim());
  const showPhoneError = phoneNumber.trim().length > 3 && !isPhoneValid;

  const savedLabel = formatUpdatedAt(agent?.updatedAt);
  const pillState = isDirty ? "dirty" : agent?.updatedAt ? "saved" : "never";
  const pillText = isDirty ? "Unsaved changes" : savedLabel ?? "Not saved yet";

  const customVars = agent?.variables ?? [];
  // Test inputs: the spoken built-in {name} plus every custom variable. {phone}
  // is the dialed number; {email} is rarely spoken, so they're omitted here.
  const testInputVars = ["name", ...customVars];
  // Show the personalize-test inputs only when this agent actually uses
  // variables (declared custom vars OR a {placeholder} in the welcome/prompt),
  // so plain agents keep the simple test box.
  const usesVariables =
    customVars.length > 0 ||
    /\{[^}]+\}/.test(`${agent?.welcomeMessage ?? ""} ${agent?.prompt ?? ""}`);

  function startTestCall() {
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(testVars)) {
      const val = (v ?? "").trim();
      if (val) vars[k] = val;
    }
    onRequestTest?.("call", phoneNumber.trim(), vars);
  }

  function submitNewVariable() {
    const name = newVar.trim();
    if (!name) {
      setAddError("Enter a variable name.");
      return;
    }
    // Only letters/digits/underscore/space/hyphen (must match a CSV column).
    if (!/^[A-Za-z0-9_ -]+$/.test(name)) {
      setAddError("Use only letters, numbers, spaces, _ or -.");
      return;
    }
    const lower = name.toLowerCase();
    if (BUILTIN_VARIABLES.includes(lower)) {
      setAddError(`"${lower}" is already a built-in variable.`);
      return;
    }
    if (customVars.some((v) => v.toLowerCase() === lower)) {
      setAddError("That variable already exists.");
      return;
    }
    onAddVariable?.(name);
    setNewVar("");
    setAddError("");
    setAddOpen(false);
  }

  // Recent ratings (4 most recent) for this agent. Hook is enabled only once
  // we know the agent id so we don't fire a no-op request.
  const { data: ratingsData, isLoading: ratingsLoading } = useRatings(
    agent?.id ? { agentId: agent.id, page: 1, limit: 4 } : {}
  );
  const recentRatings = agent?.id ? (ratingsData?.rows ?? []) : [];

  const chipStyle: CSSProperties = {
    fontSize: 12,
    padding: "2px 8px",
    borderRadius: 999,
    border: "1px solid var(--border, #e5e7eb)",
    background: "var(--surface-2, #f3f4f6)",
    color: "var(--text-secondary, #374151)",
    cursor: onInsertVariable ? "pointer" : "default",
    display: "inline-flex",
    alignItems: "center",
    gap: 4
  };

  return (
    <div className="ab-rail">
      {/* Test Call Section — promoted */}
      <div className="ab-rail__section ab-rail__section--primary">
        <div className="ab-rail__section-title ab-rail__section-title--primary">
          <Phone size={11} />
          <span>Test call</span>
        </div>
        <Input
          placeholder="+91XXXXXXXXXX"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(e.target.value)}
        />
        {showPhoneError ? (
          <div style={{ fontSize: 11, color: "#ef4444", marginTop: -4 }}>
            Enter a valid number, e.g. +919876543210
          </div>
        ) : null}

        {usesVariables ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 2 }}>
            <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
              Personalize this test (fills {"{variables}"}):
            </div>
            {testInputVars.map((name) => (
              <Input
                key={name}
                placeholder={`${name}`}
                value={testVars[name] ?? ""}
                onChange={(e) => setTestVars((prev) => ({ ...prev, [name]: e.target.value }))}
              />
            ))}
          </div>
        ) : null}

        <Button
          variant="primary"
          fullWidth
          onClick={startTestCall}
          disabled={!agent?.id || isSaving || !isPhoneValid}
        >
          <Phone size={14} />
          <span>Get call from agent</span>
        </Button>
        <Button
          fullWidth
          variant={isChatOpen ? "primary" : undefined}
          onClick={onToggleChat}
          disabled={!agent?.id}
        >
          <MessageSquare size={14} />
          <span>{isChatOpen ? "Close chat" : "Chat with agent"}</span>
        </Button>
      </div>

      {/* Save/Delete Section */}
      <div className="ab-rail__section ab-rail__section--save">
        <div className="ab-rail__save-row">
          <Button variant="primary" fullWidth onClick={onSave} disabled={!agent?.id || isSaving}>
            <Save size={14} />
            <span>{isSaving ? "Saving..." : "Save agent"}</span>
          </Button>
          <Button
            className="ab-rail__delete-btn"
            aria-label="Delete agent"
            title="Delete agent"
            onClick={onDelete}
            disabled={!agent?.id || isDeleting}
          >
            <Trash2 size={16} strokeWidth={2} />
          </Button>
        </div>
        <div className="ab-rail__status">
          <span className="ab-rail__pill" data-state={pillState}>
            <Clock size={11} />
            <span>{pillText}</span>
          </span>
        </div>

        {/* Public agent report — opens in a new tab. Anyone with the link can
            view this agent's config + live call table (no login). */}
        <button
          type="button"
          className="ab-rail__report-btn"
          disabled={!agent?.id}
          onClick={() => {
            if (agent?.id) window.open(`/agent-report/${agent.id}`, "_blank", "noopener");
          }}
        >
          <FileBarChart size={14} />
          <span>Reports</span>
          <ExternalLink size={13} className="ab-rail__report-ext" />
        </button>
      </div>

      {/* Variables Section — click a chip to insert {token} at the cursor in the
          welcome or prompt field; "+" adds a custom variable. */}
      <div className="ab-rail__section ab-rail__section--actions">
        <div
          className="ab-rail__section-title"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <Braces size={11} /> Variables
          </span>
          <button
            type="button"
            aria-label="Add variable"
            title="Add custom variable"
            onClick={() => { setNewVar(""); setAddError(""); setAddOpen(true); }}
            disabled={!agent?.id}
            style={{
              border: "1px solid var(--border, #e5e7eb)",
              background: "var(--surface-2, #f3f4f6)",
              borderRadius: 6,
              width: 22,
              height: 22,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              color: "var(--text-secondary, #374151)"
            }}
          >
            <Plus size={14} />
          </button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
          {BUILTIN_VARIABLES.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => onInsertVariable?.(name)}
              disabled={!agent?.id}
              style={chipStyle}
              title={`Insert {${name}}`}
            >
              {`{${name}}`}
            </button>
          ))}
          {customVars.map((name) => (
            <span key={name} style={chipStyle}>
              <button
                type="button"
                onClick={() => onInsertVariable?.(name)}
                title={`Insert {${name}}`}
                style={{ all: "unset", cursor: "pointer" }}
              >
                {`{${name}}`}
              </button>
              <button
                type="button"
                aria-label={`Remove ${name}`}
                title={`Remove ${name}`}
                onClick={() => onRemoveVariable?.(name)}
                style={{ all: "unset", cursor: "pointer", display: "inline-flex", color: "var(--text-muted)" }}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6, lineHeight: 1.5 }}>
          Use these in the welcome / prompt. Your batch CSV must have matching column headers.
        </div>
      </div>

      {/* Recent ratings for this agent — top 4 most recent. "View all" jumps to
          the ratings page with this agent's filter pre-applied via ?agentId=. */}
      {agent?.id ? (
        <div className="ab-rail__section ab-rail__ratings">
          <div className="ab-rail__section-title">
            <Star size={11} /> Recent ratings
          </div>
          {ratingsLoading ? (
            <div className="ab-rail__ratings-empty">Loading…</div>
          ) : recentRatings.length === 0 ? (
            <div className="ab-rail__ratings-empty">No rated calls yet for this agent.</div>
          ) : (
            <div className="ab-rail__ratings-table">
              <div className="ab-rail__ratings-head">
                <span>Candidate</span>
                <span>Phone</span>
                <span style={{ textAlign: "right" }}>Duration</span>
              </div>
              {recentRatings.map((row) => (
                <div key={row.id} className="ab-rail__ratings-row" title={row.candidateName || "—"}>
                  <span className="ab-rail__ratings-cell ab-rail__ratings-cell--name">
                    {row.candidateName || "—"}
                  </span>
                  <span className="ab-rail__ratings-cell">{row.phone || "—"}</span>
                  <span className="ab-rail__ratings-cell" style={{ textAlign: "right" }}>
                    {row.duration || "—"}
                  </span>
                </div>
              ))}
            </div>
          )}
          <Link
            to={`/ratings?agentId=${encodeURIComponent(agent.id)}`}
            className="ab-rail__ratings-viewall"
          >
            View all ratings
            <ChevronRight size={12} />
          </Link>
        </div>
      ) : null}

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a variable"
        subtitle="The name must match a column header in your batch CSV (e.g. role, date, time)."
        width={420}
        footer={
          <>
            <Button onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={submitNewVariable}>Add</Button>
          </>
        }
      >
        <Input
          autoFocus
          placeholder="e.g. role"
          value={newVar}
          onChange={(e) => { setNewVar(e.target.value); setAddError(""); }}
          onKeyDown={(e) => { if (e.key === "Enter") submitNewVariable(); }}
        />
        {addError ? (
          <div style={{ fontSize: 12, color: "#ef4444", marginTop: 8 }}>{addError}</div>
        ) : null}
      </Modal>
    </div>
  );
}
