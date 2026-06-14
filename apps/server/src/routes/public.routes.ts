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
