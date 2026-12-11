import { Router, type Request } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { env } from "../config/env.js";
import { inboundCallService } from "../services/inbound/InboundCallService.js";
import { verifyPlivoSignatureLenient } from "../utils/plivoSignature.js";
import { signMediaToken } from "../utils/mediaToken.js";
import { prisma } from "../db/prisma.js";
import { resolveTelephonyCredential } from "../services/credentials/CredentialResolver.js";
import { plivoNoiseCancellation } from "../services/telephony/plivoNoiseCancellation.js";

export const inboundRoutes = Router();

/**
 * Resolve the Plivo auth-token to verify an inbound webhook against. We look
 * up the dialled number's owning org and use that org's Plivo credential.
 * Falls back to env when the number isn't configured yet (request will be
 * rejected later anyway by handlePlivoAnswer).
 */
async function resolveInboundAuthToken(toNumber: string): Promise<string | undefined> {
  if (toNumber) {
    try {
      const row = await prisma.phoneNumber.findFirst({
        where: { phoneNumber: toNumber },
        select: { organizationId: true }
      });
      if (row) {
        const cred = await resolveTelephonyCredential(row.organizationId, "plivo");
        if (cred.authToken) return cred.authToken;
      }
    } catch {
      // fall through
    }
  }
  return env.PLIVO_AUTH_TOKEN;
}

async function verifyInboundSignature(req: Request, toNumber: string): Promise<{ ok: boolean; reason?: string }> {
  const authToken = await resolveInboundAuthToken(toNumber);
  return verifyPlivoSignatureLenient(req, authToken);
}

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

function streamXml(callId: string, agentNoiseCancellation: boolean): string {
  const wsUrl = env.SERVER_URL.replace(/^http/, "ws");
  // Embed a short-lived token bound to this callId so the media WS upgrade
  // handler can reject any unsigned / forged connection.
  const mediaToken = signMediaToken(callId);
  const mediaStreamUrl = `${wsUrl}/ws/media/${callId}?t=${mediaToken}`;
  // Plivo's noise-cancellation add-on is billed per streamed minute, so it is
  // only requested when the agent's own switch (or PLIVO_NOISE_CANCELLATION)
  // asks for it — the same rule as outbound calls. Our background-voice
  // filter runs on every call regardless.
  const noiseCancellation = plivoNoiseCancellation(agentNoiseCancellation);
  console.log(
    `[inbound/plivo/answer] call=${callId} Plivo noise cancellation ` +
    `${noiseCancellation.enabled ? "on" : "off"} (${noiseCancellation.decidedBy})`
  );
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Response>\n` +
    `  <Stream streamTimeout="86400" keepCallAlive="true" bidirectional="true" ` +
    noiseCancellation.attrs +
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
  return streamXml(ctx.callId, ctx.noiseCancellation);
}

inboundRoutes.post(
  "/plivo/answer",
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, string>;
    const toNumber = body.To ?? body.to ?? (req.query.To as string | undefined) ?? (req.query.to as string | undefined) ?? "";
    const sig = await verifyInboundSignature(req, toNumber);
    if (!sig.ok) {
      console.warn(`[inbound/plivo/answer POST] Rejected — ${sig.reason}`);
      res.status(401).type("application/xml").send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<Response><Hangup/></Response>`
      );
      return;
    }
    const xml = await handlePlivoAnswer(body, req.query as Record<string, string | undefined>);
    res.setHeader("Content-Type", "application/xml");
    res.send(xml);
  })
);

inboundRoutes.get(
  "/plivo/answer",
  asyncHandler(async (req, res) => {
    const toNumber = (req.query.To as string | undefined) ?? (req.query.to as string | undefined) ?? "";
    const sig = await verifyInboundSignature(req, toNumber);
    if (!sig.ok) {
      console.warn(`[inbound/plivo/answer GET] Rejected — ${sig.reason}`);
      res.status(401).type("application/xml").send(
        `<?xml version="1.0" encoding="UTF-8"?>\n<Response><Hangup/></Response>`
      );
      return;
    }
    const xml = await handlePlivoAnswer({}, req.query as Record<string, string | undefined>);
    res.setHeader("Content-Type", "application/xml");
    res.send(xml);
  })
);

inboundRoutes.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "inbound" });
});
