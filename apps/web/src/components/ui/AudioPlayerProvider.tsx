import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api";

/**
 * Global single-instance audio player. Only one recording plays at a time
 * across the whole app. Components call `play(callId, label)` — we fetch the
 * pre-signed URL, swap the audio source, and start instantly. The Floating
 * mini-player at the bottom of the screen reads from this context.
 *
 * Why a singleton: clicking play on row B while row A is playing should
 * stop A immediately (matches every music app users already know). Without
 * a singleton, each RecordingPlayer instance would have its own <audio>
 * element and you'd hear them overlap.
 */

interface AudioPlayerState {
  isOpen: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  callId: string | null;
  label: string | null;        // shown in the floating card ("Tirupathi · +91…")
  currentTime: number;
  duration: number;
}

interface AudioPlayerContextValue extends AudioPlayerState {
  play(callId: string, label?: string): Promise<void>;
  toggle(): void;
  stop(): void;
  seek(seconds: number): void;
}

const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(null);

export function useAudioPlayer(): AudioPlayerContextValue {
  const ctx = useContext(AudioPlayerContext);
  if (!ctx) throw new Error("useAudioPlayer must be used inside <AudioPlayerProvider>");
  return ctx;
}

export function AudioPlayerProvider({ children }: { children: ReactNode }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<AudioPlayerState>({
    isOpen: false,
    isPlaying: false,
    isLoading: false,
    callId: null,
    label: null,
    currentTime: 0,
    duration: 0
  });

  // Lazily create the single <audio> element on first play. Reused for
  // every subsequent recording — we just swap the `src`.
  function getAudio(): HTMLAudioElement {
    if (audioRef.current) return audioRef.current;
    const audio = new Audio();
    audio.preload = "auto";
    audio.addEventListener("loadedmetadata", () =>
      setState((s) => ({ ...s, duration: audio.duration, isLoading: false }))
    );
    audio.addEventListener("timeupdate", () =>
      setState((s) => ({ ...s, currentTime: audio.currentTime }))
    );
    audio.addEventListener("play", () => setState((s) => ({ ...s, isPlaying: true })));
    audio.addEventListener("pause", () => setState((s) => ({ ...s, isPlaying: false })));
    audio.addEventListener("ended", () => {
      setState((s) => ({ ...s, isPlaying: false, currentTime: 0 }));
      audio.currentTime = 0;
    });
    audio.addEventListener("error", () => {
      setState((s) => ({ ...s, isPlaying: false, isLoading: false }));
      console.error("[AudioPlayer] Playback error", audio.error);
    });
    audioRef.current = audio;
    return audio;
  }

  const play = useCallback(async (callId: string, label?: string) => {
    const audio = getAudio();

    // Same call already loaded → just toggle play (no refetch).
    if (state.callId === callId && audio.src) {
      audio.currentTime = 0;
      await audio.play().catch((err) => console.error("[AudioPlayer] play() failed", err));
      return;
    }

    // Different call → reset UI state and fetch presigned URL.
    setState({
      isOpen: true,
      isPlaying: false,
      isLoading: true,
      callId,
      label: label ?? null,
      currentTime: 0,
      duration: 0
    });

    try {
      const res = await api.get<{ url: string }>(`/calls/${callId}/recording-url`);
      audio.src = res.data.url;
      // Calling load() forces the new src to start fetching immediately
      // instead of waiting for the next play() to trigger network.
      audio.load();
      await audio.play();
    } catch (err) {
      console.error("[AudioPlayer] Failed to load recording:", err);
      setState((s) => ({ ...s, isLoading: false, isPlaying: false }));
    }
  }, [state.callId]);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => undefined);
    } else {
      audio.pause();
    }
  }, []);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setState({
      isOpen: false,
      isPlaying: false,
      isLoading: false,
      callId: null,
      label: null,
      currentTime: 0,
      duration: 0
    });
  }, []);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.max(0, Math.min(audio.duration || 0, seconds));
  }, []);

  // Cleanup the <audio> element on unmount (effectively never — provider
  // lives at the app root — but defensive).
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = "";
      }
    };
  }, []);

  return (
    <AudioPlayerContext.Provider value={{ ...state, play, toggle, stop, seek }}>
      {children}
    </AudioPlayerContext.Provider>
  );
}
