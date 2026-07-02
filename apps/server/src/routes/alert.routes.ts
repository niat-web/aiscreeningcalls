import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { enqueueCallJob } from "../queues/callQueue.js";
import { checkQuota } from "../utils/quota.js";
import type { CallJobData } from "../workers/callWorker.js";

export const alertRoutes = Router();

// ─── POST /api/alert — instant multi-number dial (single round trip) ─────────
//
// The FAST path for real-time alert integrations (e.g. the ISKCON temple
// security system: camera line-crossing → dial every guard at once). It does in
// ONE request what the batch flow does in two (POST /api/batches then
// POST /:id/start):
//
//   1) resolve the agent + a valid from-number,
//   2) create one Call row per phone in a single write,
//   3) enqueue every dial job immediately (parallel — announcement agents skip
//      the per-org concurrency counter, so all phones ring near-simultaneously),
//   4) return right away with the created call ids.
//
// There is NO batch row, NO draft/start lifecycle, and therefore none of the
// paused-batch pitfalls. Auth: API key (acai_…) or a logged-in admin/manager —
// the /api/alert prefix is on the API-key allowlist in auth.middleware.ts.
//
// Body:
//   { agentId: string,
//     phones: string[] | { name?: string, phone: string }[],
//     fromNumber?: string,            // optional override; else resolved server-side
//     variables?: Record<string,string> }   // optional, applied to every call
//
// Response 200: { message, calls: [{ callId, phone }], dialed, skipped }
alertRoutes.post(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const body = (req.body ?? {}) as Record<string, unknown>;

    const agentId = typeof body.agentId === "string" ? body.agentId.trim() : "";
    if (!agentId) {
      res.status(400).json({ message: "agentId is required." });
      return;
    }

    // Accept either a plain string[] of phones or [{ name, phone }] objects.
    const rawPhones = Array.isArray(body.phones) ? body.phones : [];
    const targets: Array<{ name: string; phone: string }> = [];
    const seen = new Set<string>();
    for (const entry of rawPhones) {
      let name = "";
      let phone = "";
      if (typeof entry === "string") {
        phone = entry.trim();
      } else if (entry && typeof entry === "object") {
        const o = entry as Record<string, unknown>;
        phone = typeof o.phone === "string" ? o.phone.trim() : "";
        name = typeof o.name === "string" ? o.name.trim() : "";
      }
      // Basic E.164-ish sanity: leading +, 8-15 digits. Silently skip junk /
      // unfilled placeholder slots (e.g. "+91XXXXXXXXXX") rather than 400 the
      // whole alert — a security dial must still reach the valid numbers.
      if (!/^\+\d{8,15}$/.test(phone)) continue;
      if (seen.has(phone)) continue;
      seen.add(phone);
      targets.push({ name: name || "Alert Recipient", phone });
    }

    if (targets.length === 0) {
      res.status(400).json({ message: "Provide at least one valid phone number in E.164 format (e.g. +919876543210)." });
      return;
    }

    // Hard stop: honour the monthly minute quota, same as batch/test dials.
    const minuteQuota = await checkQuota(orgId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message ?? "Monthly minute limit reached." });
      return;
    }

    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent || agent.organizationId !== orgId) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    // Resolve the from-number: explicit override → agent's telephony credential
    // → org's default active PhoneNumber → error. Mirrors the test-call path.
    let fromPhone = typeof body.fromNumber === "string" ? body.fromNumber.trim() : "";
    if (!fromPhone) {
      const { resolveTelephonyCredential } = await import("../services/credentials/CredentialResolver.js");
      const telCred = await resolveTelephonyCredential(orgId, agent.telephonyProvider, agent.telephonyCredentialId);
      fromPhone = telCred.fromNumber ?? "";
    }
    if (!fromPhone) {
      const legacyNumber = await prisma.phoneNumber.findFirst({
        where: { organizationId: orgId, provider: agent.telephonyProvider, isActive: true },
        orderBy: { isDefaultOutbound: "desc" }
      });
      fromPhone = legacyNumber?.phoneNumber ?? "";
    }
    if (!fromPhone) {
      res.status(400).json({
        message: `No ${agent.telephonyProvider} phone number found. Add one in Settings → Providers or pass fromNumber.`
      });
      return;
    }

    // Optional variables applied to every dialed call (fills {name}/{role}/… in
    // the welcome/prompt exactly like a batch call would).
    const rawVars = body.variables;
    const variables: Record<string, string> = {};
    if (rawVars && typeof rawVars === "object" && !Array.isArray(rawVars)) {
      for (const [k, v] of Object.entries(rawVars as Record<string, unknown>)) {
        const key = k.toLowerCase().trim();
        if (key && (typeof v === "string" || typeof v === "number")) {
          const val = String(v).trim();
          if (val) variables[key] = val;
        }
      }
    }
    const hasVars = Object.keys(variables).length > 0;

    // Create one Call row per target, then enqueue each dial job. Rows are made
    // sequentially (Mongo has no createMany-returning-ids), but the DB writes
    // are tiny; the win over batches is skipping the draft+start round trip.
    const created: Array<{ callId: string; phone: string }> = [];
    for (const t of targets) {
      const call = await prisma.call.create({
        data: {
          organizationId: orgId,
          agentId: agent.id,
          targetName: variables.name || t.name,
          targetPhone: t.phone,
          targetEmail: variables.email || null,
          telephonyProvider: agent.telephonyProvider,
          status: "queued",
          ...(hasVars ? { metadataJson: variables } : {})
        }
      });
      const jobData: CallJobData = {
        callId: call.id,
        organizationId: orgId,
        agentId: agent.id,
        to: t.phone,
        from: fromPhone,
        provider: agent.telephonyProvider
      };
      // Deterministic per-call jobId (call:<id>) — same safe helper every dial
      // path uses, so the reconciler can never double-dial this call.
      await enqueueCallJob(jobData, { attempts: 1, removeOnComplete: 100, removeOnFail: 200 });
      created.push({ callId: call.id, phone: t.phone });
    }

    const skipped = rawPhones.length - created.length;
    res.json({
      message: `Alert dialing ${created.length} number(s) via ${agent.telephonyProvider}.`,
      calls: created,
      dialed: created.length,
      skipped: skipped > 0 ? skipped : 0
    });
  })
);
