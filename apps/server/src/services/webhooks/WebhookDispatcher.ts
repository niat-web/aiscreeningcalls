import crypto from "node:crypto";
import { prisma } from "../../db/prisma.js";

// Events an org can subscribe a WebhookSubscription to. Mirrors the event list
// the Settings → Developer page offers.
export type WebhookEventType =
  | "call.completed"
  | "call.failed"
  | "rating.created"
  | "batch.completed"
  | "campaign.completed";

/**
 * Deliver an event to every ACTIVE WebhookSubscription in the org subscribed to
 * it. Until now these rows were created/managed in Settings but nothing ever
 * read them, so the "Developer API" page was decorative.
 *
 * Fire-and-forget: failures are logged, never thrown, so a customer's broken
 * endpoint can't break call finalization / rating. Each delivery is signed with
 * HMAC-SHA256 over the exact JSON body (keyed by the subscription secret) in the
 * `X-NxtDial-Signature: sha256=<hex>` header so the receiver can verify
 * authenticity. The pre-rename `X-Veytrix-*` headers are still sent alongside,
 * carrying the same values, so existing integrations keep verifying.
 */
export async function dispatchWebhookEvent(
  organizationId: string,
  event: WebhookEventType,
  data: Record<string, unknown>
): Promise<void> {
  let subs: Array<{ url: string; secret: string }> = [];
  try {
    subs = await prisma.webhookSubscription.findMany({
      where: { organizationId, isActive: true, events: { has: event } },
      select: { url: true, secret: true }
    });
  } catch (err) {
    console.warn(`[webhooks] Could not load subscriptions for ${event}: ${(err as Error).message}`);
    return;
  }
  if (subs.length === 0) return;

  const body = JSON.stringify({
    event,
    organizationId,
    data,
    sentAt: new Date().toISOString()
  });

  await Promise.allSettled(
    subs.map(async (sub) => {
      const signature = crypto.createHmac("sha256", sub.secret).update(body).digest("hex");
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      try {
        const res = await fetch(sub.url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-NxtDial-Event": event,
            "X-NxtDial-Signature": `sha256=${signature}`,
            // Legacy aliases, identical values. Receivers integrated before the
            // rename verify X-Veytrix-Signature and would reject every delivery
            // the moment it stopped arriving, so both names ship together until
            // consumers have migrated. Remove only once nobody reads these.
            "X-Veytrix-Event": event,
            "X-Veytrix-Signature": `sha256=${signature}`
          },
          body,
          signal: controller.signal
        });
        if (!res.ok) {
          console.warn(`[webhooks] ${event} → ${sub.url} responded ${res.status}`);
        }
      } catch (err) {
        console.warn(`[webhooks] ${event} → ${sub.url} failed: ${(err as Error).message}`);
      } finally {
        clearTimeout(timeout);
      }
    })
  );
}
