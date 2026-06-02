/**
 * WhatsApp send worker.
 *
 * Drains the whatsappQueue, sends one template message per job via Plivo,
 * records the resulting `message_uuid` on the WhatsappRecipient row, and
 * updates per-campaign counters. Completely independent of the voice
 * callWorker so a slow WhatsApp send won't block voice dialing.
 *
 * Concurrency = 5 (vs voice's 1) because WhatsApp sends are fire-and-
 * forget HTTP POSTs — Plivo returns in ~200ms and the actual delivery
 * happens asynchronously via webhook. Bursting 5 at a time gives a healthy
 * ~25 messages/sec while staying well below Plivo's per-account rate limits.
 */

import { whatsappQueue, type WhatsappJobData } from "../queues/whatsappQueue.js";
import { prisma } from "../db/prisma.js";
import { env } from "../config/env.js";
import { plivoWhatsappService } from "../services/whatsapp/PlivoWhatsappService.js";
import { resolveTelephonyCredential } from "../services/credentials/CredentialResolver.js";

const CONCURRENCY = 5;
// Small pacing delay between sends within a single worker slot. Together
// with concurrency=5 this caps throughput at ~50 msgs/sec, comfortably
// under WhatsApp's tier-1 quality limit of ~80/sec.
const GAP_BETWEEN_SENDS_MS = 100;

whatsappQueue.process(CONCURRENCY, async (job) => {
  const { recipientId, campaignId } = job.data as WhatsappJobData;

  const recipient = await prisma.whatsappRecipient.findUnique({
    where: { id: recipientId }
  });
  if (!recipient) {
    return { skipped: "recipient_not_found" };
  }

  // Skip if the campaign was paused after enqueue.
  const campaign = await prisma.whatsappCampaign.findUnique({
    where: { id: campaignId }
  });
  if (!campaign) {
    return { skipped: "campaign_not_found" };
  }
  if (campaign.status === "paused") {
    return { skipped: "campaign_paused" };
  }
  // Don't re-send recipients that already moved past "queued".
  if (recipient.status !== "queued") {
    return { skipped: `already_${recipient.status}` };
  }

  // Build the variable list from the campaign's variableMap + this
  // recipient's metadataJson. Map shape: { "1": "name", "2": "role", ... }
  const map = (campaign.variableMap as Record<string, string>) ?? {};
  const meta = (recipient.metadataJson as Record<string, string>) ?? {};
  const indexedColumns = Object.entries(map)
    .map(([key, col]) => ({ idx: Number(key), col }))
    .filter((e) => Number.isFinite(e.idx))
    .sort((a, b) => a.idx - b.idx);

  const variables = indexedColumns.map((e) => {
    // Special-case the built-in name/phone/email columns so users don't
    // have to duplicate them into metadataJson.
    if (e.col === "name") return recipient.name ?? "";
    if (e.col === "phone") return recipient.phone ?? "";
    if (e.col === "email") return recipient.email ?? "";
    return String(meta[e.col] ?? "");
  });

  // Resolve per-org Plivo credentials at send time (DB → env fallback).
  const cred = await resolveTelephonyCredential(campaign.organizationId, "plivo");
  if (!cred.authId || !cred.authToken) {
    const msg = "Plivo credentials missing for this org — set them in Settings → Providers.";
    await prisma.whatsappRecipient.update({
      where: { id: recipientId },
      data: { status: "failed", failedAt: new Date(), errorMessage: msg }
    });
    await prisma.whatsappCampaign.update({
      where: { id: campaignId },
      data: { failedCount: { increment: 1 } }
    });
    return { skipped: "no_credentials" };
  }

  try {
    const result = await plivoWhatsappService.sendTemplate({
      auth: { authId: cred.authId, authToken: cred.authToken },
      src: campaign.fromNumber,
      dst: recipient.phone,
      templateName: campaign.templateName,
      language: campaign.templateLanguage,
      variables,
      callbackUrl: env.SERVER_URL
        ? `${env.SERVER_URL.replace(/\/$/, "")}/api/webhooks/plivo/whatsapp`
        : undefined
    });

    await prisma.whatsappRecipient.update({
      where: { id: recipientId },
      data: {
        status: "sent",
        plivoMessageUuid: result.messageUuid,
        sentAt: new Date()
      }
    });

    await prisma.whatsappCampaign.update({
      where: { id: campaignId },
      data: { sentCount: { increment: 1 } }
    });
  } catch (err) {
    const message = ((err as Error).message ?? "Unknown send error").slice(0, 500);
    // Transient (network / rate-limit / 5xx) failures should self-heal via
    // Bull's attempts+backoff. Permanent failures (e.g. number not on
    // WhatsApp, 4xx) are recorded as failed for the manual Retry button — we
    // never retry those indefinitely.
    const transient = /\b(429|5\d\d|ETIMEDOUT|ECONNRESET|ENOTFOUND|EAI_AGAIN|fetch failed|network|timeout)\b/i.test(
      message
    );
    const attempts = job.opts?.attempts ?? 1;
    const isLastAttempt = job.attemptsMade + 1 >= attempts;

    if (transient && !isLastAttempt) {
      // Leave the recipient "queued" (so the retry's status guard lets it
      // through) and rethrow so Bull re-sends with backoff.
      console.warn(
        `[whatsappWorker] Transient send failure for ${recipientId} (attempt ${job.attemptsMade + 1}/${attempts}); retrying: ${message}`
      );
      throw err;
    }

    console.error(`[whatsappWorker] Send failed for ${recipientId}: ${message}`);
    await prisma.whatsappRecipient.update({
      where: { id: recipientId },
      data: { status: "failed", failedAt: new Date(), errorMessage: message }
    });
    await prisma.whatsappCampaign.update({
      where: { id: campaignId },
      data: { failedCount: { increment: 1 } }
    });
  }

  // Small pacing delay before this worker slot picks up its next job.
  await new Promise((resolve) => setTimeout(resolve, GAP_BETWEEN_SENDS_MS));

  return { success: true, recipientId };
});

whatsappQueue.on("completed", (job) => {
  // Quiet — would flood logs at 50/sec. Only log failures + start/finish events.
  void job;
});

whatsappQueue.on("failed", (job, err) => {
  console.error(
    `[whatsappQueue] Job ${job.id} failed at attempt ${job.attemptsMade}: ${err.message}`
  );
});

let lastWhatsappErrorLogAt = 0;
whatsappQueue.on("error", (err) => {
  const now = Date.now();
  if (now - lastWhatsappErrorLogAt < 30_000) return;
  lastWhatsappErrorLogAt = now;
  const e = err as Error & { code?: string };
  console.error(
    `[whatsappQueue] Queue error: ${e.message || "(no message)"}${
      e.code ? ` [code=${e.code}]` : ""
    } (further errors suppressed for 30s)`
  );
});
