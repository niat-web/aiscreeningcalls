import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";

interface RecordingPlayerProps {
  url: string | null | undefined;
  // Compact mode (used inside table rows): just a play/pause icon button,
  // no extra chrome. Default `false` shows a small inline player with time.
  compact?: boolean;
}

/**
 * Tiny audio player for call recordings. Streams the file from S3 lazily —
 * we only attach the `<audio>` source on first play so a Call History page
 * with 50 rows doesn't hammer S3 with 50 simultaneous range requests.
 *
 * The play/pause icon stays in sync with the underlying media element so
 * users who scrub via OS controls (Mac Touch Bar, Android notif) see the
 * right state.
 */
export function RecordingPlayer({ url, compact = false }: RecordingPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(0);

  // Pause + reset whenever the URL changes (e.g. user opens a different
  // call row's player after starting this one).
  useEffect(() => {
    setIsPlaying(false);
    setLoaded(false);
    setCurrentTime(0);
    setDuration(null);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [url]);

  if (!url) {
    return (
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>—</span>
    );
  }

  function handleToggle() {
    if (!audioRef.current) {
      // Lazy-mount the <audio> on first play
      const audio = new Audio(url!);
      audioRef.current = audio;
      audio.addEventListener("loadedmetadata", () => {
        setDuration(audio.duration);
        setLoaded(true);
      });
      audio.addEventListener("timeupdate", () => setCurrentTime(audio.currentTime));
      audio.addEventListener("ended", () => {
        setIsPlaying(false);
        setCurrentTime(0);
        audio.currentTime = 0;
      });
      audio.addEventListener("pause", () => setIsPlaying(false));
      audio.addEventListener("play", () => setIsPlaying(true));
    }
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      void audioRef.current.play().catch(() => {
        // Autoplay denied or 403 — keep button visible so user can retry.
        setIsPlaying(false);
      });
    }
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleToggle}
        title={isPlaying ? "Pause recording" : "Play recording"}
        aria-label={isPlaying ? "Pause recording" : "Play recording"}
        style={{
          width: 28,
          height: 28,
          borderRadius: 999,
          border: "1px solid var(--border-subtle, #e2e8f0)",
          background: isPlaying ? "#0ea5e9" : "#f8fafc",
          color: isPlaying ? "white" : "#0f172a",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          padding: 0
        }}
      >
        {isPlaying ? <Pause size={13} /> : <Play size={13} />}
      </button>
    );
  }

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 10px",
        background: "#f8fafc",
        border: "1px solid var(--border-subtle, #e2e8f0)",
        borderRadius: 999,
        fontSize: 12
      }}
    >
      <button
        type="button"
        onClick={handleToggle}
        title={isPlaying ? "Pause" : "Play"}
        aria-label={isPlaying ? "Pause" : "Play"}
        style={{
          width: 24,
          height: 24,
          borderRadius: 999,
          border: "none",
          background: isPlaying ? "#0ea5e9" : "#0f172a",
          color: "white",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          cursor: "pointer",
          padding: 0
        }}
      >
        {isPlaying ? <Pause size={12} /> : <Play size={12} />}
      </button>
      <span style={{ color: "var(--text-muted)", minWidth: 64 }}>
        {loaded && duration != null
          ? `${formatSeconds(currentTime)} / ${formatSeconds(duration)}`
          : "Recording"}
      </span>
    </div>
  );
}

function formatSeconds(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}
