import { useState } from "react";
import { Copy, Download, Mic, Pause, Play, Search } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toast } from "@/components/ui/Toast";
import { useAudioPlayer } from "@/components/ui/AudioPlayerProvider";
import { useRecordings, type RecordingRow } from "@/hooks/useRecordings";

function statusTone(s: string): "success" | "danger" | "warning" | "info" | "neutral" {
  const v = s.toLowerCase();
  if (v === "completed") return "success";
  if (v === "failed") return "danger";
  if (v === "no-answer" || v === "busy" || v === "timeout") return "warning";
  if (v === "in-progress" || v === "ringing" || v === "queued") return "info";
  return "neutral";
}

export default function RecordingsPage() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [search, setSearch] = useState("");
  const { data, isLoading } = useRecordings({ page, limit, search });
  const rows: RecordingRow[] = data?.rows ?? [];
  const total = data?.total ?? 0;

  return (
    <div className="page-stack page-compact">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="Recordings"
          subtitle="All call recordings stored in your AWS S3 bucket — play, copy URL, or download."
        />
      </div>

      <Card className="form-card" style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <Search size={14} style={{ color: "var(--text-muted)" }} />
        <Input
          placeholder="Search by candidate, phone, agent, or call ID…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          style={{ flex: 1 }}
        />
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {total} recording{total === 1 ? "" : "s"}
        </span>
      </Card>

      {isLoading ? (
        <Card className="form-card">
          <div className="skeleton-stack">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton-row" style={{ paddingBlock: 8 }}>
                <Skeleton width={140} height={12} />
                <Skeleton width={120} height={12} />
                <Skeleton width={110} height={12} />
                <Skeleton width={80} height={12} />
                <Skeleton width={70} height={20} radius={999} />
              </div>
            ))}
          </div>
        </Card>
      ) : rows.length === 0 ? (
        <Card className="form-card">
          <EmptyState
            compact
            title="No recordings yet"
            description="Enable call recordings from Platform Config (super-admin) and toggle Record Calls on individual agents. New calls placed after both switches are ON will appear here."
          />
        </Card>
      ) : (
        <Card className="form-card table-card">
          <div className="data-table data-table--recordings">
            <div className="data-table__head">
              <span>Date</span>
              <span>Candidate</span>
              <span>Phone</span>
              <span>Source</span>
              <span>Agent</span>
              <span>Duration</span>
              <span>Status</span>
              <span style={{ textAlign: "right" }}>Recording</span>
            </div>
            {rows.map((row) => (
              <RecordingRowItem key={row.id} row={row} />
            ))}
          </div>
        </Card>
      )}

      {!isLoading && total > 0 ? (
        <Pagination
          page={page}
          pageSize={limit}
          total={total}
          visibleCount={rows.length}
          onPageChange={setPage}
          onPageSizeChange={(next) => {
            setLimit(next);
            setPage(1);
          }}
        />
      ) : null}
    </div>
  );
}

function RecordingRowItem({ row }: { row: RecordingRow }) {
  const { play, toggle, isPlaying, callId: activeCallId, isLoading } = useAudioPlayer();
  const isThisActive = activeCallId === row.id;
  const showPause = isThisActive && isPlaying;
  const busy = isThisActive && isLoading;

  function handlePlay() {
    if (isThisActive) {
      toggle();
    } else {
      void play(row.id, `${row.candidate} · ${row.phone}`);
    }
  }

  async function handleCopy() {
    if (!row.recordingUrl) return;
    try {
      await navigator.clipboard.writeText(row.recordingUrl);
      toast.success("Recording URL copied");
    } catch {
      toast.error("Failed to copy URL");
    }
  }

  return (
    <div className="data-table__row">
      <span style={{ fontSize: 12.5, color: "var(--text-muted)" }} title={row.startedAt ?? ""}>
        {row.date}
      </span>
      <span style={{ fontWeight: 600 }}>{row.candidate}</span>
      <span>{row.phone}</span>
      <span style={{ fontSize: 12.5, textTransform: "capitalize" }}>{row.source}</span>
      <span>{row.agent}</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>{row.duration}</span>
      <span>
        <StatusBadge tone={statusTone(row.status)}>{row.status}</StatusBadge>
      </span>
      <span style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
        <button
          type="button"
          onClick={handlePlay}
          disabled={busy}
          title={showPause ? "Pause recording" : "Play recording"}
          aria-label={showPause ? "Pause recording" : "Play recording"}
          style={{
            width: 30,
            height: 30,
            borderRadius: 999,
            border: "1px solid var(--border-subtle, #e2e8f0)",
            background: showPause ? "#0ea5e9" : "#f8fafc",
            color: showPause ? "white" : "#0f172a",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: busy ? "wait" : "pointer",
            opacity: busy ? 0.6 : 1,
            padding: 0
          }}
        >
          {showPause ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <button
          type="button"
          onClick={handleCopy}
          title="Copy recording URL"
          aria-label="Copy recording URL"
          style={{
            width: 30,
            height: 30,
            borderRadius: 999,
            border: "1px solid var(--border-subtle, #e2e8f0)",
            background: "#f8fafc",
            color: "#0f172a",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            padding: 0
          }}
        >
          <Copy size={13} />
        </button>
        {row.recordingUrl ? (
          <a
            href={row.recordingUrl}
            download
            target="_blank"
            rel="noreferrer"
            title="Download recording"
            aria-label="Download recording"
            style={{
              width: 30,
              height: 30,
              borderRadius: 999,
              border: "1px solid var(--border-subtle, #e2e8f0)",
              background: "#f8fafc",
              color: "#0f172a",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              padding: 0
            }}
          >
            <Download size={13} />
          </a>
        ) : null}
      </span>
    </div>
  );
}

// Re-export the Mic icon so vite picks up the tree-shaken bundle deterministically;
// referenced indirectly through PageHeader's icon prop in some apps. Harmless no-op
// when unused.
export const _RecordingsPageIcon = Mic;
