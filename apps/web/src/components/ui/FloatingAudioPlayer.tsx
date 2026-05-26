import { Pause, Play, X } from "lucide-react";
import { useAudioPlayer } from "./AudioPlayerProvider";

/**
 * Always-mounted at app root. Renders nothing when no recording is active;
 * pops up at bottom-center as a small card the moment the user clicks play
 * anywhere in the app. Survives page navigation so users can listen while
 * browsing other pages.
 */
export function FloatingAudioPlayer() {
  const { isOpen, isPlaying, isLoading, label, currentTime, duration, toggle, stop } = useAudioPlayer();

  if (!isOpen) return null;

  return (
    <div
      style={{
        position: "fixed",
        bottom: 16,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        gap: 14,
        background: "#0f172a",
        color: "white",
        padding: "10px 14px",
        borderRadius: 999,
        boxShadow: "0 10px 30px rgba(0,0,0,0.25)",
        minWidth: 380,
        maxWidth: "92vw"
      }}
    >
      {/* Left: timer */}
      <div style={{ fontSize: 12, fontVariantNumeric: "tabular-nums", color: "#cbd5e1", minWidth: 80 }}>
        {fmt(currentTime)} <span style={{ opacity: 0.5 }}>/ {fmt(duration)}</span>
      </div>

      {/* Middle: voice-bars animation. Only animates while audio is playing. */}
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 3, height: 24 }}>
        {Array.from({ length: 14 }).map((_, i) => (
          <span
            key={i}
            className={isPlaying ? "voice-bar voice-bar--active" : "voice-bar"}
            style={{ animationDelay: `${i * 70}ms` }}
          />
        ))}
      </div>

      {/* Right: label + controls */}
      {label ? (
        <div style={{ fontSize: 12, color: "#e2e8f0", maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {label}
        </div>
      ) : null}

      <button
        type="button"
        onClick={toggle}
        disabled={isLoading}
        title={isPlaying ? "Pause" : "Play"}
        aria-label={isPlaying ? "Pause" : "Play"}
        style={{
          width: 32,
          height: 32,
          borderRadius: 999,
          border: "none",
          background: isPlaying ? "#0ea5e9" : "#22c55e",
          color: "white",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: isLoading ? "wait" : "pointer",
          opacity: isLoading ? 0.6 : 1,
          padding: 0
        }}
      >
        {isPlaying ? <Pause size={14} /> : <Play size={14} />}
      </button>

      <button
        type="button"
        onClick={stop}
        title="Close"
        aria-label="Close"
        style={{
          width: 28,
          height: 28,
          borderRadius: 999,
          border: "none",
          background: "rgba(255,255,255,0.12)",
          color: "white",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          padding: 0
        }}
      >
        <X size={13} />
      </button>

      <style>{`
        .voice-bar {
          display: inline-block;
          width: 3px;
          height: 6px;
          background: #475569;
          border-radius: 2px;
          transition: background 200ms;
        }
        .voice-bar--active {
          background: #0ea5e9;
          animation: voice-bar-bounce 700ms ease-in-out infinite;
        }
        @keyframes voice-bar-bounce {
          0%, 100% { height: 6px; }
          25%       { height: 18px; }
          50%       { height: 10px; }
          75%       { height: 22px; }
        }
      `}</style>
    </div>
  );
}

function fmt(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}
