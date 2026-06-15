import { useState, type CSSProperties } from "react";
import { Bell, X } from "lucide-react";

// Persisted so dismissing the banner sticks across reloads (per browser).
const DISMISS_KEY = "veytrix:desktop-alerts-dismissed";

function notificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

/**
 * Pre-prompt for browser desktop notifications. Browsers only let us call
 * Notification.requestPermission() from a user gesture, so we surface a small
 * banner with an "Enable" button rather than auto-prompting on load.
 *
 * Shows ONLY while permission is still undecided ("default") and the user
 * hasn't dismissed it. Once granted/denied — or dismissed — it disappears.
 * Desktop notifications themselves are fired from useNotifications().
 */
export function DesktopAlertsBanner() {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    notificationsSupported() ? Notification.permission : "unsupported"
  );
  const [dismissed, setDismissed] = useState(
    () => typeof window !== "undefined" && localStorage.getItem(DISMISS_KEY) === "1"
  );

  // Hide once the user has decided (granted/denied), dismissed it, or the
  // browser doesn't support notifications at all.
  if (permission !== "default" || dismissed) return null;

  async function enable() {
    if (!notificationsSupported()) return;
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
    } catch {
      /* user closed the native prompt without choosing — keep the banner */
    }
  }

  function dismiss() {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* storage blocked (private mode) — dismiss for this session only */
    }
  }

  return (
    <div style={bannerStyle}>
      <Bell size={15} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1, lineHeight: 1.4 }}>
        Turn on desktop alerts to be notified the moment a batch or campaign finishes — even when
        this tab is in the background or you're in another app.
      </span>
      <button type="button" onClick={enable} style={enableBtn}>
        Enable
      </button>
      <button type="button" onClick={dismiss} aria-label="Dismiss" style={dismissBtn}>
        <X size={15} />
      </button>
    </div>
  );
}

const bannerStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "9px 16px",
  background: "#eef4ff",
  color: "#1e3a8a",
  borderBottom: "1px solid #d6e4ff",
  fontSize: 13,
  fontWeight: 500
};
const enableBtn: CSSProperties = {
  flexShrink: 0,
  border: "none",
  background: "#2563eb",
  color: "#fff",
  fontSize: 12,
  fontWeight: 700,
  padding: "6px 14px",
  borderRadius: 8,
  cursor: "pointer"
};
const dismissBtn: CSSProperties = {
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: "none",
  background: "transparent",
  color: "#1e3a8a",
  cursor: "pointer",
  padding: 2,
  opacity: 0.7
};
