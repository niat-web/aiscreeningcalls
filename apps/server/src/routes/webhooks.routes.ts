import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { env } from "../config/env.js";
import { S3StorageService } from "../services/storage/S3StorageService.js";
import { notifyCallCompleted } from "../workers/callCompletion.js";
import { verifyPlivoSignatureLenient } from "../utils/plivoSignature.js";
import { resolveTelephonyCredential } from "../services/credentials/CredentialResolver.js";
import { signMediaToken } from "../utils/mediaToken.js";
import { publishNotification } from "../websocket/NotificationHub.js";

export const webhookRoutes = Router();
const s3 = new S3StorageService();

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

// ─────────────────────────────────────────────────────────────────────────────
// PLIVO — Answer URL
// Plivo GETs this when a candidate answers the call.
// We return Plivo XML that starts the bidirectional media stream.
// ─────────────────────────────────────────────────────────────────────────────
webhookRoutes.get(
  "/plivo/answer/:callId",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    // Verify Plivo signed this request. Look up auth-token by the call's org.
    const call = await prisma.call.findUnique({
      where: { id: callId },
      select: { organizationId: true }
    });
    const cred = call ? await resolveTelephonyCredential(call.organizationId, "plivo") : null;
    const authToken = cred?.authToken ?? env.PLIVO_AUTH_TOKEN;
    const sig = verifyPlivoSignatureLenient(req, authToken);
    if (!sig.ok) {
      console.warn(`[webhook/plivo/answer/${callId}] Rejected — ${sig.reason}`);
      res.status(401).type("application/xml").send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<Response><Hangup/></Response>`
      );
      return;
    }

    // Issue a short-lived media token bound to this callId. The WebSocket
    // upgrade handler in MediaBridgeServer rejects any connection that
    // doesn't present a matching token. Without this, anyone who guesses
    // a callId could stream audio into our bridge.
    const mediaToken = signMediaToken(callId);
    const wsUrl = env.SERVER_URL.replace(/^http/, "ws");
    const mediaStreamUrl = `${wsUrl}/ws/media/${callId}?t=${mediaToken}`;

    res.setHeader("Content-Type", "application/xml");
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

    // Upload to S3 if configured
    if (env.AWS_BUCKET_NAME && env.AWS_ACCESS_KEY_ID) {
      try {
        finalUrl = await s3.uploadRecordingFromUrl(call.id, recordingUrl);
      } catch (err) {
        console.error("[webhook/plivo/recording] S3 upload failed:", (err as Error).message);
        // Fall back to Plivo URL
      }
    }

    await prisma.call.update({
      where: { id: call.id },
      data: { recordingUrl: finalUrl }
    });

    res.json({ accepted: true });
  })
);

