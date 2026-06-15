import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { notificationClient, type NotificationEvent } from "@/lib/notifications";
import { toast } from "@/components/ui/Toast";

/**
 * Subscribes the React app to the server's real-time notification stream.
 * Mount once from the layout. Side effects:
 *   - Renders toasts for every incoming event.
 *   - Invalidates the relevant react-query caches so list pages auto-refresh
 *     in the background (e.g. Ratings list refetches on rating.created).
 *   - Fires a browser Notification when the document is hidden, so users
 *     get notified even when the tab isn't focused.
 *
 * Browser-notification permission is requested LAZILY — the first time we
 * have something to notify about while the tab is hidden, we prompt. We
 * don't ask on page load because that's noisy and most users decline.
 */
export function useNotifications(): void {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useEffect(() => {
    const unsubscribe = notificationClient.subscribe((event) => {
      renderToast(event, navigate);
      invalidateCaches(queryClient, event);
      maybeShowBrowserNotification(event, navigate);
    });
    return unsubscribe;
  }, [navigate, queryClient]);
}

function renderToast(event: NotificationEvent, _navigate: (path: string) => void): void {
  switch (event.type) {
    case "rating.created": {
      const score = typeof event.overallRating === "number"
        ? `${event.overallRating.toFixed(1)}/5`
        : "—";
      toast.success(`New rating: ${event.candidateName ?? "candidate"} · ${score}`);
      break;
    }
    case "call.terminal": {
      // Quiet — these fire a lot. Keep the toast subtle.
      toast.info(`Call ended: ${event.candidateName ?? "candidate"} · ${event.status}`);
      break;
    }
    case "batch.completed": {
      toast.success(
        `Batch "${event.batchName}" finished — ${event.successCount}/${event.totalItems} succeeded`
      );
      break;
    }
    case "campaign.completed": {
      toast.success(`Campaign "${event.campaignName}" completed.`);
      break;
    }
    case "quota.threshold": {
      const pct = Math.round(event.pct);
      toast.error(`Workspace has used ${pct}% of its monthly minutes`);
      break;
    }
    default: {
      const exhaustive: never = event;
      void exhaustive;
    }
  }
}

import type { QueryClient } from "@tanstack/react-query";

function invalidateCaches(qc: QueryClient, event: NotificationEvent): void {
  switch (event.type) {
    case "rating.created":
      qc.invalidateQueries({ queryKey: ["ratings"] });
      qc.invalidateQueries({ queryKey: ["calls"] });
      break;
    case "call.terminal":
      qc.invalidateQueries({ queryKey: ["calls"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      break;
    case "batch.completed":
      qc.invalidateQueries({ queryKey: ["batches"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      break;
    case "campaign.completed":
      qc.invalidateQueries({ queryKey: ["campaigns"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      break;
  }
}

function maybeShowBrowserNotification(
  event: NotificationEvent,
  navigate: (path: string) => void
): void {
  if (typeof document === "undefined") return;
  if (!("Notification" in window)) return;

  // Quiet events (every single call ending) would be too noisy as desktop
  // notifications. Limit to higher-signal events.
  if (event.type === "call.terminal") return;

  // Batch & campaign completion are high-signal: the person who launched the
  // run is usually working in another tab or app, so fire a desktop notification
  // even when this tab is focused. Every other event only pops a desktop
  // notification when the tab is hidden — while the user is looking at the
  // dashboard, the in-app toast is enough (and avoids double-notifying).
  const highSignal = event.type === "batch.completed" || event.type === "campaign.completed";
  if (!highSignal && !document.hidden) return;

  const requestAndShow = (): void => {
    const { title, ...opts } = buildOptions(event);
    let n: Notification;
    try {
      n = new Notification(title, opts);
    } catch {
      return;
    }
    n.onclick = () => {
      window.focus();
      navigate(linkForEvent(event));
      n.close();
    };
  };

  if (Notification.permission === "granted") {
    requestAndShow();
  } else if (Notification.permission === "default") {
    Notification.requestPermission().then((perm) => {
      if (perm === "granted") requestAndShow();
    }).catch(() => undefined);
  }
}

function buildOptions(event: NotificationEvent): NotificationOptions & { title: string; tag: string } {
  switch (event.type) {
    case "rating.created": {
      const score = typeof event.overallRating === "number"
        ? `${event.overallRating.toFixed(1)}/5`
        : "—";
      return {
        title: "New rating",
        body: `${event.candidateName ?? "Candidate"} · ${score}`,
        tag: `rating:${event.callId}`
      };
    }
    case "batch.completed":
      return {
        title: "Batch finished",
        body: `${event.batchName} — ${event.successCount}/${event.totalItems} succeeded`,
        tag: `batch:${event.batchId}`
      };
    case "campaign.completed":
      return {
        title: "Campaign completed",
        body: event.campaignName,
        tag: `campaign:${event.campaignId}`
      };
    case "call.terminal":
      return {
        title: "Call ended",
        body: `${event.candidateName ?? "Candidate"} · ${event.status}`,
        tag: `call:${event.callId}`
      };
    case "quota.threshold":
      return {
        title: "Minute quota warning",
        body: `Workspace has used ${Math.round(event.pct)}% of its monthly minutes`,
        tag: `quota:${event.orgId}`
      };
  }
}

function linkForEvent(event: NotificationEvent): string {
  switch (event.type) {
    case "rating.created": return `/ratings/${event.callId}`;
    case "call.terminal": return `/calls/${event.callId}`;
    case "batch.completed": return `/batches/${event.batchId}/overview`;
    case "campaign.completed": return `/campaigns/${event.campaignId}/overview`;
    case "quota.threshold": return "/settings/usage";
  }
}
