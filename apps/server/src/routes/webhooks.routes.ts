import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { env } from "../config/env.js";
import { S3StorageService } from "../services/storage/S3StorageService.js";
import { notifyCallCompleted } from "../workers/callCompletion.js";

export const webhookRoutes = Router();
const s3 = new S3StorageService();

// ─────────────────────────────────────────────────────────────────────────────
// PLIVO — Answer URL
// Plivo GETs this when a candidate answers the call.
// We return Plivo XML that starts the bidirectional media stream.
// ─────────────────────────────────────────────────────────────────────────────
webhookRoutes.get(
  "/plivo/answer/:callId",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    // Derive WebSocket URL from SERVER_URL (http→ws, https→wss)
    const wsUrl = env.SERVER_URL.replace(/^http/, "ws");
    const mediaStreamUrl = `${wsUrl}/ws/media/${callId}`;

    // Return Plivo XML — starts bidirectional mulaw 8kHz audio stream
    // keepCallAlive="true" prevents Plivo from hanging up after XML execution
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
    // Respond to Plivo IMMEDIATELY so their HTTP client isn't blocked by our
    // DB writes. All persistence runs asynchronously after the response.
    res.json({ accepted: true });

    const body = req.body as Record<string, string>;
    const providerCallId = body.CallUUID ?? body.RequestUUID;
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

        // Guard against duplicate webhooks: don't overwrite a terminal status
        // with another status (Plivo can retry, sending the same event twice).
        const currentTerminal = ["completed", "busy", "failed", "no-answer"].includes(call.status);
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
      } catch (err) {
        console.error(`[webhook/plivo/status] async update failed for provider call ${providerCallId}:`, (err as Error).message);
      }
    })();
  })
);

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

    if (!providerCallId || !recordingUrl) {
      res.json({ accepted: true });
      return;
    }

    const call = await prisma.call.findFirst({ where: { providerCallId } });
    if (!call) {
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

