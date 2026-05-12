import { useState } from "react";
import { Trash2, Phone, PhoneIncoming, Hash, List, Save, MessageSquare, Clock, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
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

  const savedLabel = formatUpdatedAt(agent?.updatedAt);
  const pillState = isDirty ? "dirty" : agent?.updatedAt ? "saved" : "never";
  const pillText = isDirty ? "Unsaved changes" : savedLabel ?? "Not saved yet";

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
        <Button
          variant="primary"
          fullWidth
          onClick={() => onRequestTest?.("call", phoneNumber)}
          disabled={!agent?.id || isSaving || phoneNumber.length < 10}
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
    </div>
  );
}
