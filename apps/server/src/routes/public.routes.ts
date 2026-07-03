import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { mapRatedCall, type RatedCallEntity } from "../utils/viewModels.js";

export const publicRoutes = Router();

// ─── GET /api/public/reports/:callId ───────────────────────────────────────
// PUBLIC (no authentication) candidate call report, looked up by the call's
// UUID. The UUID is the unguessable access key — there is NO list/enumeration
// endpoint, so a report is only reachable by someone who already has its link.
//
// Only report-facing fields are returned (candidate, agent, ratings, summary,
// transcript) — never credentials, org internals, or the raw audio recording
// URL (audio is the most sensitive PII; it is intentionally NOT exposed here).
publicRoutes.get(
  "/reports/:callId",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    const call = await prisma.call.findUnique({
      where: { id: callId },
      include: {
        student: true,
        campaign: true,
        agent: true,
        rating: true,
        turns: { orderBy: { sequence: "asc" } }
      }
    });
    if (!call) {
      res.status(404).json({ message: "Report not found." });
      return;
    }

    // Reuse the same mapping the in-app rating drawer uses, so the public report
    // matches exactly — then curate down to safe, public fields.
    const m = mapRatedCall(call as unknown as RatedCallEntity);

    res.json({
      callId: call.id,
      candidateName: m.candidateName,
      phone: m.phone,
      agentName: m.agentName,
      source: m.source,
      startedAt: m.startedAt,
      startedAtIso: m.startedAtIso,
      duration: m.duration,
      callStatus: m.callStatus,
      endReason: m.endReason,
      ratingStatus: m.ratingStatus,
      overallRating: m.overallRating,
      columnHeaders: m.columnHeaders,
      cells: m.cells,
      remarks: m.remarks,
      ratingTemplate: m.ratingTemplate,
      summary: call.summaryText ?? "",
      transcript: call.turns.map((t) => ({
        speaker: t.speaker === "assistant" ? "Agent" : "Candidate",
        text: t.text
      }))
    });
  })
);

// ─── GET /api/public/agent-reports/:agentId ─────────────────────────────────
// PUBLIC (no authentication) per-agent report, looked up by the agent's UUID.
// Section 1: the agent's configuration (type, welcome, prompt). Section 2: a
// live table of that agent's calls (same shape as the All Calls table). The
// UUID is the access key — no enumeration endpoint exists. Only report-facing
// fields are returned; never credentials, org internals, or recording URLs.
function agentTypeLabel(engine: string): string {
  if (engine === "announcement") return "Announcement — plays a message, then ends";
  if (engine === "gemini-live") return "Real-time voice (Gemini Live)";
  return "Two-way conversation";
}

function fmtDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "--";
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

const AGENT_REPORT_CALL_LIMIT = 500;

publicRoutes.get(
  "/agent-reports/:agentId",
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);

    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent) {
      res.status(404).json({ message: "Agent report not found." });
      return;
    }

    const [org, calls] = await Promise.all([
      prisma.organization.findUnique({ where: { id: agent.organizationId }, select: { name: true } }),
      prisma.call.findMany({
        where: { agentId: agent.id },
        orderBy: { startedAt: "desc" },
        take: AGENT_REPORT_CALL_LIMIT,
        select: {
          id: true,
          campaignId: true,
          batchId: true,
          targetName: true,
          targetPhone: true,
          targetEmail: true,
          status: true,
          durationSeconds: true,
          startedAt: true
        }
      })
    ]);

    // Resolve source (batch/campaign) names in bulk (no N+1).
    const campaignIds = [...new Set(calls.map((c) => c.campaignId).filter(Boolean) as string[])];
    const batchIds = [...new Set(calls.map((c) => c.batchId).filter(Boolean) as string[])];
    const [campaigns, batches] = await Promise.all([
      prisma.campaign.findMany({ where: { id: { in: campaignIds } }, select: { id: true, name: true } }),
      prisma.batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, name: true } })
    ]);
    const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));
    const batchName = new Map(batches.map((b) => [b.id, b.name]));

    // Aggregate counts for the summary strip.
    const total = calls.length;
    const completed = calls.filter((c) => c.status === "completed").length;

    res.json({
      agentId: agent.id,
      agentName: agent.name,
      organizationName: org?.name ?? "—",
      agentType: agentTypeLabel(agent.conversationEngine),
      conversationEngine: agent.conversationEngine,
      welcomeMessage: agent.welcomeMessage ?? "",
      prompt: agent.systemPrompt ?? "",
      language: agent.language ?? "English",
      stats: { total, completed },
      calls: calls.map((c) => {
        let sourceType: "campaign" | "batch" | "test" = "test";
        let sourceName = "Test call";
        if (c.campaignId) {
          sourceType = "campaign";
          sourceName = campaignName.get(c.campaignId) ?? "Campaign";
        } else if (c.batchId) {
          sourceType = "batch";
          sourceName = batchName.get(c.batchId) ?? "Batch";
        }
        return {
          id: c.id,
          candidateName: c.targetName ?? "—",
          phone: c.targetPhone ?? "—",
          email: c.targetEmail ?? "—",
          sourceType,
          sourceName,
          status: c.status,
          duration: fmtDuration(c.durationSeconds),
          startedAtIso: c.startedAt.toISOString()
        };
      })
    });
  })
);
