import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { env } from "../config/env.js";
import { resolveS3Service } from "../services/storage/S3StorageService.js";
import { notifyCallCompleted } from "../workers/callCompletion.js";
import { verifyPlivoSignatureLenient } from "../utils/plivoSignature.js";
import { resolveTelephonyCredential } from "../services/credentials/CredentialResolver.js";
import { signMediaToken, verifyMediaToken } from "../utils/mediaToken.js";
import { publishNotification } from "../websocket/NotificationHub.js";
import { getCallContext } from "../services/telephony/callContextCache.js";
import { getWelcomeWavForAgent } from "../websocket/MediaBridgeServer.js";
import { getOrgUsage } from "../utils/quota.js";
import { computeOrgBalance, currentIstMonthKey } from "../utils/billing.js";

export const webhookRoutes = Router();

/**
 * Resolve the Plivo auth-token to verify a webhook against. We look up the
 * call by providerCallId (CallUUID) → org → org's Plivo credential. Falls
 * back to the platform env's auth-token if the call isn't in our DB yet
 * (rare race: Plivo can fire a webhook before our DB write commits).
 */
async function resolveAuthTokenForWebhook(providerCallId: string | undefined): Promise<string | undefined> {
  if (providerCallId) {
    try {
      const call = await prisma.call.findFirst({
        where: { providerCallId },
        select: { organizationId: true }
      });
      if (call) {
        const cred = await resolveTelephonyCredential(call.organizationId, "plivo");
        if (cred.authToken) return cred.authToken;
      }
    } catch {
      // fall through to env fallback below
    }
  }
  return env.PLIVO_AUTH_TOKEN;
}

/**
 * Resolve the Plivo auth-token for a known organization — used by the WhatsApp
 * delivery webhook, where we already know the org from the recipient row.
 * Falls back to the platform env's auth-token.
 */
async function resolveAuthTokenForOrg(organizationId: string | undefined): Promise<string | undefined> {
  if (organizationId) {
    try {
      const cred = await resolveTelephonyCredential(organizationId, "plivo");
      if (cred.authToken) return cred.authToken;
    } catch {
      // fall through to env fallback below
    }
  }
  return env.PLIVO_AUTH_TOKEN;
}

// ─────────────────────────────────────────────────────────────────────────────
// PLIVO — Answer URL
// Plivo GETs this when a candidate answers the call.
//
// Hot path: read auth-token + engine from the in-memory call-context cache
// (populated at dial-time in callWorker). Skips two DB queries that were
// adding ~350ms to every call's audio-arrival latency.
//
// For announcement-only agents, return <Play> XML pointing to a pre-rendered
// WAV — Plivo plays it directly without opening a media WebSocket, dropping
// the pickup-to-audio gap from ~3s to ~700ms. Conversational engines keep
// using <Stream> as before.
// ─────────────────────────────────────────────────────────────────────────────
webhookRoutes.get(
  "/plivo/answer/:callId",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    // Resolve the auth-token to verify Plivo's signature against. Hit the
    // in-memory cache first; only fall back to the DB if the cache is empty
    // (server restart between dial and answer, etc.).
    const ctx = getCallContext(callId);
    let authToken: string | undefined;
    let engine: string | null = ctx?.engine ?? null;
    let agentIdForAnnouncement: string | null = ctx?.agentId ?? null;

    if (ctx) {
      authToken = ctx.authToken;
    } else {
      const call = await prisma.call.findUnique({
        where: { id: callId },
        select: { organizationId: true, agentId: true }
      });
      const cred = call ? await resolveTelephonyCredential(call.organizationId, "plivo") : null;
      authToken = cred?.authToken ?? env.PLIVO_AUTH_TOKEN;
      if (call?.agentId) {
        const a = await prisma.agent.findUnique({
          where: { id: call.agentId },
          select: { conversationEngine: true, id: true }
        });
        engine = a?.conversationEngine ?? null;
        agentIdForAnnouncement = a?.id ?? null;
      }
    }

    const sig = verifyPlivoSignatureLenient(req, authToken);
    if (!sig.ok) {
      console.warn(`[webhook/plivo/answer/${callId}] Rejected — ${sig.reason}`);
      res.status(401).type("application/xml").send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<Response><Hangup/></Response>`
      );
      return;
    }

    void engine;

    // Issue a short-lived media token bound to this callId. The WebSocket
    // upgrade handler in MediaBridgeServer rejects any connection that
    // doesn't present a matching token. Without this, anyone who guesses
    // a callId could stream audio into our bridge.
    const mediaToken = signMediaToken(callId);
    const wsUrl = env.SERVER_URL.replace(/^http/, "ws");

    res.setHeader("Content-Type", "application/xml");

    // ─── Welcome <Play> fast-path (opt-in per agent) ───────────────────────
    // For allow-listed agents that have a cached, non-templated Cartesia
    // welcome, return <Play> of the pre-rendered WAV (Plivo plays it the instant
    // it reads this XML — before the media WS opens) FOLLOWED by <Stream> for the
    // conversation. This shaves the media-WS bootstrap (~1s) off the welcome.
    // The `wp=1` flag on the stream URL tells MediaBridge the welcome was already
    // played, so it runs the welcome BOOKKEEPING only (no audio) and proceeds
    // straight to listening — every later turn is byte-for-byte the same path.
    // SAFETY: any agent not listed, or whose welcome isn't cached / is
    // personalized ({variables}) / isn't Cartesia, gets null from
    // getWelcomeWavForAgent and falls through to the proven <Stream>-only path.
    const fastPathAgentIds = env.WELCOME_PLAY_FASTPATH_AGENT_IDS
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    // "*" (or "all") enables the fast-path for EVERY agent — the production-wide
    // switch. A specific id list scopes it to those agents (e.g. for a staged
    // rollout). Empty = off for everyone (proven <Stream> path).
    const fastPathAll = fastPathAgentIds.includes("*") || fastPathAgentIds.includes("all");
    let welcomeWav: Buffer | null = null;
    if (agentIdForAnnouncement && (fastPathAll || fastPathAgentIds.includes(agentIdForAnnouncement))) {
      try {
        welcomeWav = await getWelcomeWavForAgent(agentIdForAnnouncement);
      } catch (err) {
        console.warn(
          `[webhook/plivo/answer/${callId}] welcome WAV lookup failed — falling back to <Stream>: ${(err as Error).message}`
        );
        welcomeWav = null;
      }
    }

    if (welcomeWav) {
      // Plivo fetches this WAV over HTTP and plays it immediately. The token is
      // the same media-token, so the URL is unguessable and expires in minutes.
      const playUrl = `${env.SERVER_URL}/api/webhooks/audio/welcome/${callId}.wav?t=${mediaToken}`;
      // NOTE: `&` must be XML-escaped as `&amp;` inside the XML body; Plivo
      // decodes it back to `&` before connecting, so MediaBridge sees `wp=1`.
      const mediaStreamUrl = `${wsUrl}/ws/media/${callId}?t=${mediaToken}&amp;wp=1`;
      console.log(
        `[webhook/plivo/answer/${callId}] <Play> fast-path welcome (${welcomeWav.length}B WAV) + <Stream>`
      );
      res.send(
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
          `<Response>\n` +
          `  <Play>${playUrl}</Play>\n` +
          `  <Stream streamTimeout="86400" keepCallAlive="true" bidirectional="true" contentType="audio/x-mulaw;rate=8000">\n` +
          `    ${mediaStreamUrl}\n` +
          `  </Stream>\n` +
          `</Response>`
      );
      return;
    }

    const mediaStreamUrl = `${wsUrl}/ws/media/${callId}?t=${mediaToken}`;
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<Response>\n` +
        `  <Stream streamTimeout="86400" keepCallAlive="true" bidirectional="true" contentType="audio/x-mulaw;rate=8000">\n` +
        `    ${mediaStreamUrl}\n` +
        `  </Stream>\n` +
        `</Response>`
    );
  })
);

// Plivo fetches this WAV when playing an announcement-engine welcome. Token
// is the same media-token signed for this callId, so the URL is unguessable
// and expires within 5 minutes — preventing the audio from being downloaded
// by anyone else.
webhookRoutes.get(
  "/audio/welcome/:callId.wav",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);
    const token = typeof req.query.t === "string" ? req.query.t : "";
    const v = verifyMediaToken(token, callId);
    if (!v.ok) {
      console.warn(`[audio/welcome/${callId}] Rejected — ${v.reason}`);
      res.status(401).end();
      return;
    }

    const ctx = getCallContext(callId);
    let agentId = ctx?.agentId ?? null;
    if (!agentId) {
      const call = await prisma.call.findUnique({
        where: { id: callId },
        select: { agentId: true }
      });
      agentId = call?.agentId ?? null;
    }
    if (!agentId) {
      res.status(404).end();
      return;
    }

    const wav = await getWelcomeWavForAgent(agentId);
    if (!wav) {
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", "audio/wav");
    res.setHeader("Cache-Control", "no-store");
    // Advertise range support — Plivo's <Play> media fetcher commonly issues a
    // `Range:` request, and a server that ignores it (plain 200 with no
    // Accept-Ranges) was the likely cause of the earlier "<Play> rejected /
    // Duration=3" hangup. Honor partial requests with a proper 206 so Plivo can
    // stream the WAV reliably.
    res.setHeader("Accept-Ranges", "bytes");

    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (m && (m[1] || m[2])) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? parseInt(m[2], 10) : wav.length - 1;
        if (Number.isFinite(start) && start >= 0 && start < wav.length && start <= end) {
          const safeEnd = Math.min(end, wav.length - 1);
          res.status(206);
          res.setHeader("Content-Range", `bytes ${start}-${safeEnd}/${wav.length}`);
          res.setHeader("Content-Length", String(safeEnd - start + 1));
          res.end(wav.subarray(start, safeEnd + 1));
          return;
        }
      }
    }

    res.setHeader("Content-Length", String(wav.length));
    res.end(wav);
  })
);

// ─────────────────────────────────────────────────────────────────────────────
// PLIVO — Call status webhook
// Plivo POSTs to this when a call status changes (answered, completed, etc.)
// ─────────────────────────────────────────────────────────────────────────────
webhookRoutes.post(
  "/plivo/status",
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, string>;
    const providerCallId = body.CallUUID ?? body.RequestUUID;

    // Verify Plivo HMAC. We respond 401 BEFORE acknowledging anything so a
    // forged status webhook can't overwrite a call's status.
    const authToken = await resolveAuthTokenForWebhook(providerCallId);
    const sig = verifyPlivoSignatureLenient(req, authToken);
    if (!sig.ok) {
      console.warn(`[webhook/plivo/status] Rejected — ${sig.reason}`);
      res.status(401).json({ message: "Invalid signature" });
      return;
    }

    // Respond to Plivo IMMEDIATELY so their HTTP client isn't blocked by our
    // DB writes. All persistence runs asynchronously after the response.
    res.json({ accepted: true });

    if (!providerCallId) return;

    const plivoStatus = body.CallStatus ?? body.Status ?? "";
    const duration = parseInt(body.Duration ?? "0", 10);
    const answeredTime = body.AnsweredTime ? new Date(parseInt(body.AnsweredTime) * 1000) : undefined;
    const endTime = body.EndTime ? new Date(parseInt(body.EndTime) * 1000) : new Date();

    // Production diagnostic — when a call ends unexpectedly we need to know
    // exactly why. Plivo populates HangupCause / HangupSource on terminal
    // events ("NORMAL_CLEARING", "CALLER_HANGUP", "CALLEE_HANGUP", etc.).
    // No secrets are logged.
    console.log(
      `[webhook/plivo/status] CallUUID=${providerCallId} ` +
      `Event=${body.Event ?? "-"} ` +
      `CallStatus=${plivoStatus || "-"} ` +
      `HangupCause=${body.HangupCause ?? "-"} ` +
      `HangupSource=${body.HangupSource ?? "-"} ` +
      `Duration=${body.Duration ?? "-"} ` +
      `BillDuration=${body.BillDuration ?? "-"} ` +
      `AnsweredTime=${body.AnsweredTime ?? "-"} ` +
      `EndTime=${body.EndTime ?? "-"} ` +
      `Direction=${body.Direction ?? "-"} ` +
      `From=${body.From ?? "-"} To=${body.To ?? "-"}`
    );

    const statusMap: Record<string, string> = {
      answered: "in-progress",
      "in-progress": "in-progress",
      completed: "completed",
      busy: "busy",
      failed: "failed",
      "no-answer": "no-answer",
      canceled: "failed",
      ringing: "ringing"
    };
    // An unrecognised or empty CallStatus is NOT a failure. Defaulting unknown
    // values to "failed" wrongly killed completed calls — and because "failed"
    // is terminal, it then blocked the real "completed" webhook that arrived
    // afterwards (duplicate guard below). Ignore unknown values instead.
    const normalizedStatus = statusMap[plivoStatus.toLowerCase()];
    if (!normalizedStatus) {
      console.log(
        `[webhook/plivo/status] Unmapped CallStatus "${plivoStatus || "(empty)"}" ` +
        `for call ${providerCallId} — ignoring (not marking failed)`
      );
      return;
    }

    void (async () => {
      try {
        const call = await prisma.call.findFirst({ where: { providerCallId } });
        if (!call) return;

        const isTerminal = ["completed", "busy", "failed", "no-answer"].includes(normalizedStatus);

        // Guard against duplicate / stale webhooks: don't overwrite a terminal
        // status set by the bridge with a different terminal value from Plivo
        // (Plivo can retry and arrive after the bridge has already finalized).
        // The terminal set MUST include "timeout" and "silence-timeout" — the
        // bridge writes those, and a late-arriving Plivo "no-answer" must not
        // clobber them.
        const currentTerminal = [
          "completed",
          "busy",
          "failed",
          "no-answer",
          "timeout",
          "silence-timeout"
        ].includes(call.status);
        if (currentTerminal && isTerminal && call.status !== normalizedStatus) {
          console.log(`[webhook/plivo/status] Ignoring duplicate — call ${call.id} already ${call.status}, received ${normalizedStatus}`);
          return;
        }

        await prisma.call.update({
          where: { id: call.id },
          data: {
            status: normalizedStatus,
            ...(duration > 0 ? { durationSeconds: duration } : {}),
            ...(answeredTime ? { answeredAt: answeredTime } : {}),
            ...(isTerminal ? { endedAt: endTime } : {})
          }
        });

        if (isTerminal && call.studentId) {
          await prisma.student.update({
            where: { id: call.studentId },
            data: { latestStatus: normalizedStatus, lastCalledAt: endTime }
          });
        }

        // Unblock the sequential worker waiting on this call's completion.
        if (isTerminal) notifyCallCompleted(call.id, normalizedStatus);

        // Real-time fan-out: tell the org's open browsers that a call ended.
        // Then check if this was the last pending call in its batch /
        // campaign and emit a "batch.completed" / "campaign.completed"
        // event for the org.
        if (isTerminal) {
          publishNotification({
            type: "call.terminal",
            orgId: call.organizationId,
            callId: call.id,
            status: normalizedStatus,
            candidateName: call.targetName ?? null,
            agentName: null,
            at: new Date().toISOString()
          });

          await maybeNotifyParentCompletion(call.id).catch((err) =>
            console.error(
              `[webhook/plivo/status] parent-completion check failed for call ${call.id}: ${(err as Error).message}`
            )
          );

          // Low-balance / quota notifications: after a call finalizes, see if
          // the org just crossed an 80/95/100% usage threshold. Cheap (only on
          // terminal events) and best-effort (swallowed) so it can never break
          // the webhook path.
          await maybeNotifyQuotaThreshold(call.organizationId).catch((err) =>
            console.error(
              `[webhook/plivo/status] quota-threshold check failed for org ${call.organizationId}: ${(err as Error).message}`
            )
          );
        }
      } catch (err) {
        console.error(`[webhook/plivo/status] async update failed for provider call ${providerCallId}:`, (err as Error).message);
      }
    })();
  })
);

/**
 * After a call hits a terminal status, check whether it was the last
 * outstanding call in its parent Batch or Campaign. If so, emit the
 * corresponding completion notification.
 *
 * "Outstanding" = any call NOT in a terminal status. We deliberately query
 * the call collection directly instead of mutating the Batch.status field —
 * the worker doesn't maintain those columns reliably and we don't want to
 * race with it.
 */
async function maybeNotifyParentCompletion(callId: string): Promise<void> {
  const TERMINAL = ["completed", "busy", "failed", "no-answer", "timeout", "silence-timeout"];
  const call = await prisma.call.findUnique({
    where: { id: callId },
    select: {
      id: true,
      organizationId: true,
      batchId: true,
      campaignId: true
    }
  });
  if (!call) return;

  // Batch completion check.
  if (call.batchId) {
    const pending = await prisma.call.count({
      where: { batchId: call.batchId, status: { notIn: TERMINAL } }
    });
    if (pending === 0) {
      const [batch, totalItems, successCount, failedCount] = await Promise.all([
        prisma.batch.findUnique({ where: { id: call.batchId }, select: { name: true } }),
        prisma.call.count({ where: { batchId: call.batchId } }),
        prisma.call.count({ where: { batchId: call.batchId, status: "completed" } }),
        prisma.call.count({
          where: { batchId: call.batchId, status: { in: ["failed", "no-answer", "busy"] } }
        })
      ]);
      if (batch) {
        publishNotification({
          type: "batch.completed",
          orgId: call.organizationId,
          batchId: call.batchId,
          batchName: batch.name,
          totalItems,
          successCount,
          failedCount,
          at: new Date().toISOString()
        });
      }
    }
  }

  // Campaign completion check.
  if (call.campaignId) {
    const pending = await prisma.call.count({
      where: { campaignId: call.campaignId, status: { notIn: TERMINAL } }
    });
    if (pending === 0) {
      const campaign = await prisma.campaign.findUnique({
        where: { id: call.campaignId },
        select: { name: true }
      });
      if (campaign) {
        publishNotification({
          type: "campaign.completed",
          orgId: call.organizationId,
          campaignId: call.campaignId,
          campaignName: campaign.name,
          at: new Date().toISOString()
        });
      }
    }
  }
}

// Usage thresholds (percent of the effective minute allowance) at which the
// org should be warned. Highest-first so we alert at the most severe band the
// org has crossed.
const QUOTA_ALERT_THRESHOLDS = [100, 95, 80];

/**
 * After a call finalizes, compute the org's month-to-date usage as a percent of
 * its effective minute allowance and, if it just crossed a higher threshold
 * (80 / 95 / 100) than it was last alerted for THIS IST month, record the new
 * threshold and publish a `quota.threshold` notification.
 *
 * Dedupe lives on the Organization row: lastQuotaAlertPct (highest pct alerted)
 * scoped to lastQuotaAlertMonth (IST "YYYY-MM"). When the month rolls over the
 * baseline resets to 0 so the new month can alert again. Orgs on an "unlimited"
 * plan (monthlyMinuteLimit 0) with no finite wallet balance have no meaningful
 * percentage, so they're skipped.
 */
async function maybeNotifyQuotaThreshold(organizationId: string): Promise<void> {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      monthlyMinuteLimit: true,
      walletCredits: true,
      lastQuotaAlertPct: true,
      lastQuotaAlertMonth: true
    }
  });
  if (!org) return;

  const usage = await getOrgUsage(organizationId);
  const { effectiveMinuteAllowance } = computeOrgBalance(org, usage.monthSeconds);
  // No finite allowance to measure against (truly unlimited plan, no wallet cap).
  if (effectiveMinuteAllowance <= 0) return;

  const pct = (usage.monthMinutes / effectiveMinuteAllowance) * 100;
  const crossed = QUOTA_ALERT_THRESHOLDS.find((t) => pct >= t);
  if (crossed === undefined) return;

  // Reset the dedupe baseline when the IST month rolls over so each month can
  // re-alert; otherwise carry the highest pct already alerted for this month.
  const monthKey = currentIstMonthKey();
  const baseline = org.lastQuotaAlertMonth === monthKey ? org.lastQuotaAlertPct : 0;
  if (crossed <= baseline) return;

  await prisma.organization.update({
    where: { id: org.id },
    data: { lastQuotaAlertPct: crossed, lastQuotaAlertMonth: monthKey }
  });

  publishNotification({
    type: "quota.threshold",
    orgId: org.id,
    pct: crossed,
    usedMinutes: usage.monthMinutes,
    limitMinutes: effectiveMinuteAllowance,
    at: new Date().toISOString()
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// PLIVO — Recording webhook
// Plivo POSTs recording details after the call ends.
// ─────────────────────────────────────────────────────────────────────────────
webhookRoutes.post(
  "/plivo/recording",
  asyncHandler(async (req, res) => {
    const body = req.body as Record<string, string>;
    const providerCallId = body.CallUUID;
    const recordingUrl = body.RecordingUrl;

    // Verify signature before any side-effects (S3 upload, DB write).
    const authToken = await resolveAuthTokenForWebhook(providerCallId);
    const sig = verifyPlivoSignatureLenient(req, authToken);
    if (!sig.ok) {
      console.warn(`[webhook/plivo/recording] Rejected — ${sig.reason}`);
      res.status(401).json({ message: "Invalid signature" });
      return;
    }

    if (!providerCallId || !recordingUrl) {
      res.json({ accepted: true });
      return;
    }

    const call = await prisma.call.findFirst({ where: { providerCallId } });
    if (!call) {
      res.json({ accepted: true });
      return;
    }

    // Idempotency: Plivo can retry this webhook. If we already stored a URL
    // for this call, don't re-upload to S3 / overwrite.
    if (call.recordingUrl) {
      res.json({ accepted: true });
      return;
    }

    let finalUrl = recordingUrl;

    // Upload to the org's S3 bucket if they've configured one. Falls back to
    // env-level credentials when no per-org config exists yet. If nothing's
    // configured we just persist the Plivo URL — recordings stay reachable
    // for the ~30 days Plivo keeps them around.
    try {
      const s3 = await resolveS3Service(call.organizationId);
      if (s3) {
        finalUrl = await s3.uploadRecordingFromUrl(call.id, recordingUrl);
      } else {
        console.warn(
          `[webhook/plivo/recording] No S3 config for org ${call.organizationId} — keeping Plivo URL for call ${call.id}`
        );
      }
    } catch (err) {
      console.error("[webhook/plivo/recording] S3 upload failed:", (err as Error).message);
      // Fall back to Plivo URL
    }

    await prisma.call.update({
      where: { id: call.id },
      data: { recordingUrl: finalUrl }
    });

    res.json({ accepted: true });
  })
);

// ─── WhatsApp delivery status webhook ──────────────────────────────────────
// Plivo POSTs here when a WhatsApp message moves through queued → sent →
// delivered → read → (or failed). Body shape:
//   { MessageUUID: "...", Status: "delivered", ErrorCode: "...", To: "..." }
// We update the matching WhatsappRecipient row and bump the campaign's
// per-status counters so the dashboard stays accurate without polling Plivo.
webhookRoutes.post(
  "/plivo/whatsapp",
  asyncHandler(async (req, res) => {
    const b = req.body as Record<string, string | undefined>;
    const messageUuid = b.MessageUUID || b.message_uuid;
    const status = (b.Status || b.status || "").toLowerCase();
    const errorCode = b.ErrorCode || b.error_code;
    const errorMessage = b.ErrorMessage || b.error_message;

    if (!messageUuid) {
      res.status(200).json({ accepted: false, reason: "no message uuid" });
      return;
    }

    // Resolve the recipient (read-only) so we know which org's Plivo auth-token
    // to verify the signature against, mirroring the status/recording handlers.
    const recipient = await prisma.whatsappRecipient.findFirst({
      where: { plivoMessageUuid: messageUuid }
    });

    // Verify Plivo's HMAC BEFORE any DB write. We resolve the auth-token from
    // the recipient's org (env fallback) — without this anyone could forge
    // delivery callbacks and corrupt a campaign's per-status counters.
    const authToken = await resolveAuthTokenForOrg(recipient?.organizationId);
    const sig = verifyPlivoSignatureLenient(req, authToken);
    if (!sig.ok) {
      console.warn(`[webhook/plivo/whatsapp] Rejected — ${sig.reason}`);
      res.status(401).json({ message: "Invalid signature" });
      return;
    }

    if (!recipient) {
      console.warn(`[webhook/plivo/whatsapp] No recipient for uuid=${messageUuid}`);
      res.status(200).json({ accepted: false, reason: "recipient not found" });
      return;
    }

    // Only forward-progress through the status lifecycle. Don't downgrade
    // (e.g., a stale "sent" callback shouldn't overwrite a later "delivered").
    const order: Record<string, number> = {
      queued: 0,
      sent: 1,
      delivered: 2,
      read: 3,
      failed: 4,
      undelivered: 4
    };
    const currentRank = order[recipient.status] ?? -1;
    const newRank = order[status] ?? -1;
    if (newRank < currentRank) {
      res.status(200).json({ accepted: true, skipped: "non-monotonic" });
      return;
    }

    const now = new Date();
    const update: Record<string, unknown> = { status };
    if (status === "sent") update.sentAt = now;
    if (status === "delivered") update.deliveredAt = now;
    if (status === "read") update.readAt = now;
    if (status === "failed" || status === "undelivered") {
      update.failedAt = now;
      if (errorCode) update.errorCode = errorCode;
      if (errorMessage) update.errorMessage = errorMessage;
    }

    await prisma.whatsappRecipient.update({
      where: { id: recipient.id },
      data: update
    });

    // Update aggregated campaign counters. We only increment on transitions
    // INTO terminal-ish buckets (delivered / read / failed) to avoid
    // double-counting on duplicate webhooks.
    if (status === "delivered" && recipient.status !== "delivered" && recipient.status !== "read") {
      await prisma.whatsappCampaign.update({
        where: { id: recipient.campaignId },
        data: { deliveredCount: { increment: 1 } }
      });
    }
    if (status === "read" && recipient.status !== "read") {
      await prisma.whatsappCampaign.update({
        where: { id: recipient.campaignId },
        data: { readCount: { increment: 1 } }
      });
    }
    if ((status === "failed" || status === "undelivered") && recipient.status !== "failed") {
      await prisma.whatsappCampaign.update({
        where: { id: recipient.campaignId },
        data: { failedCount: { increment: 1 } }
      });
    }

    res.json({ accepted: true });
  })
);

