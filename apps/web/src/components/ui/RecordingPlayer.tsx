import { Pause, Play } from "lucide-react";
import { useAudioPlayer } from "./AudioPlayerProvider";

interface RecordingPlayerProps {
  /** The DB-stored S3 URL — used only to detect whether a recording exists. */
  url: string | null | undefined;
  /** Call ID — required to fetch a pre-signed playable URL from the server. */
  callId: string;
  /** Optional human-readable label shown in the floating player ("Candidate · +91…"). */
  label?: string;
  /** Compact icon-only button mode (for table rows). */
  compact?: boolean;
}

/**
 * Thin wrapper around the global AudioPlayer. Renders a play/pause button
 * that reflects whether THIS call is currently playing. Clicking play asks
 * the server for a pre-signed URL (private S3 bucket → unsigned URLs return
 * 403 to browsers) and starts playback in the singleton player at the bottom.
 */
export function RecordingPlayer({ url, callId, label, compact = false }: RecordingPlayerProps) {
  const { play, toggle, isPlaying, callId: activeCallId, isLoading } = useAudioPlayer();

  if (!url) {
    return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>—</span>;
  }

  const isThisCallActive = activeCallId === callId;
  const showPause = isThisCallActive && isPlaying;
  const busy = isThisCallActive && isLoading;

  function handleClick(e: React.MouseEvent) {
    e.stopPropagation();
    if (isThisCallActive) {
      toggle();
    } else {
      void play(callId, label);
    }
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        title={showPause ? "Pause recording" : "Play recording"}
        aria-label={showPause ? "Pause recording" : "Play recording"}
        style={{
          width: 28,
          height: 28,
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
        {showPause ? <Pause size={13} /> : <Play size={13} />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 12px",
        background: "#f8fafc",
        border: "1px solid var(--border-subtle, #e2e8f0)",
        borderRadius: 999,
        fontSize: 12,
        cursor: busy ? "wait" : "pointer",
        opacity: busy ? 0.6 : 1
      }}
    >
      {showPause ? <Pause size={12} /> : <Play size={12} />}
      <span>{busy ? "Loading…" : showPause ? "Playing" : "Play recording"}</span>
    </button>
  );
}
