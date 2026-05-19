import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { env } from "../config/env.js";
import { inboundCallService } from "../services/inbound/InboundCallService.js";

export const inboundRoutes = Router();

function rejectXml(reason: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Response>\n` +
    `  <Speak voice="WOMAN" language="en-US">${escapeXml(reason)}</Speak>\n` +
    `  <Hangup/>\n` +
    `</Response>`
  );
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function streamXml(callId: string): string {
  const wsUrl = env.SERVER_URL.replace(/^http/, "ws");
  const mediaStreamUrl = `${wsUrl}/ws/media/${callId}`;
  // noiseCancellation strips background noise/voices from the caller's audio
  // before it reaches us — the inbound equivalent of krisp_noise_suppression
  // on outbound calls. Level 85 is Plivo's default; raise toward 100 for very
  // noisy callers. (Plivo silently ignores it if not provisioned on the account.)
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Response>\n` +
    `  <Stream streamTimeout="86400" keepCallAlive="true" bidirectional="true" ` +
    `noiseCancellation="true" noiseCancellationLevel="85" ` +
    `contentType="audio/x-mulaw;rate=8000">\n` +
    `    ${mediaStreamUrl}\n` +
    `  </Stream>\n` +
    `</Response>`
  );
}

async function handlePlivoAnswer(
  reqBody: Record<string, string>,
  reqQuery: Record<string, string | undefined>
): Promise<string> {
  const body = { ...reqQuery, ...reqBody } as Record<string, string>;
  const from = body.From ?? body.from ?? "";
  const to = body.To ?? body.to ?? "";
  const providerCallId = body.CallUUID ?? body.callUuid ?? undefined;

  if (!to) {
    console.warn(`[inbound/plivo/answer] Missing "To" parameter`);
    return rejectXml("Sorry, this number is not configured. Goodbye.");
  }

  console.log(
    `[inbound/plivo/answer] from=${from} to=${to} providerCallId=${providerCallId ?? "-"}`
  );

  const ctx = await inboundCallService.createInboundCall({
    toNumber: to,
    fromNumber: from || "unknown",
    providerCallId,
    provider: "plivo"
  });

  if (!ctx) {
    console.warn(
      `[inbound/plivo/answer] No agent mapped to ${to}. Rejecting call.`
    );
    return rejectXml(
      "Sorry, no agent is configured for this number. Goodbye."
    );
  }

  console.log(
    `[inbound/plivo/answer] Routed inbound to agent=${ctx.agentId} call=${ctx.callId}`
  );
  return streamXml(ctx.callId);
}

inboundRoutes.post(
  "/plivo/answer",
  asyncHandler(async (req, res) => {
    const xml = await handlePlivoAnswer(
      (req.body ?? {}) as Record<string, string>,
      req.query as Record<string, string | undefined>
    );
    res.setHeader("Content-Type", "application/xml");
    res.send(xml);
  })
);

inboundRoutes.get(
  "/plivo/answer",
  asyncHandler(async (req, res) => {
    const xml = await handlePlivoAnswer(
      {},
      req.query as Record<string, string | undefined>
    );
    res.setHeader("Content-Type", "application/xml");
    res.send(xml);
  })
);

inboundRoutes.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "inbound" });
});
