import { useState } from "react";
import { Trash2, Phone, PhoneIncoming, Hash, List, Save, MessageSquare, Clock, ChevronRight, Star } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useRatings } from "@/hooks/useRatings";
import type { AgentRecord } from "@/types";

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
  onRequestTest?: (mode: "call" | "browser", phoneNumber: string) => void;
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
  onSetInbound,
  onRequestTest,
  onToggleChat
}: AgentActionsRailProps) {
  const [phoneNumber, setPhoneNumber] = useState("+91");

  // Require a proper E.164 number (leading + and 10–15 digits). The old
  // `.length < 10` check counted the "+91" prefix as digits, so "+911234567"
  // (7 real digits) passed and dialed an under-length number.
  const isPhoneValid = /^\+\d{10,15}$/.test(phoneNumber.trim());
  const showPhoneError = phoneNumber.trim().length > 3 && !isPhoneValid;

  const savedLabel = formatUpdatedAt(agent?.updatedAt);
  const pillState = isDirty ? "dirty" : agent?.updatedAt ? "saved" : "never";
  const pillText = isDirty ? "Unsaved changes" : savedLabel ?? "Not saved yet";

  // Recent ratings (5 most recent) for this agent. Hook is enabled only once
  // we know the agent id so we don't fire a no-op request.
  const { data: ratingsData, isLoading: ratingsLoading } = useRatings(
    agent?.id ? { agentId: agent.id, page: 1, limit: 5 } : {}
  );
  const recentRatings = agent?.id ? (ratingsData?.rows ?? []) : [];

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
        <Button
          variant="primary"
          fullWidth
          onClick={() => onRequestTest?.("call", phoneNumber.trim())}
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
      </div>

      {/* Actions Section — demoted to compact link list */}
      <div className="ab-rail__section ab-rail__section--actions">
        <div className="ab-rail__section-title">Shortcuts</div>
        <button
          type="button"
          className="ab-rail__action-link"
          onClick={onSetInbound}
          disabled={!agent?.id}
        >
          <PhoneIncoming size={13} />
          <span>Set inbound agent</span>
          <ChevronRight size={12} className="ab-rail__action-link-chevron" />
        </button>
        <Link to="/numbers" className="ab-rail__action-link">
          <Hash size={13} />
          <span>Phone numbers</span>
          <ChevronRight size={12} className="ab-rail__action-link-chevron" />
        </Link>
        <Link to="/calls" className="ab-rail__action-link">
          <List size={13} />
          <span>Call logs</span>
          <ChevronRight size={12} className="ab-rail__action-link-chevron" />
        </Link>
      </div>

      {/* Recent ratings for this agent — top 5 most recent. "View all" jumps to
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
    </div>
  );
}
