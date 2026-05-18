import { Router } from "express";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const knowledgeBaseRoutes = Router();

// Hard cap on a single document's text. Knowledge-base content is injected
// directly into the agent's prompt, so an unbounded document would blow up
// every LLM request's token count (and latency). ~60k chars ≈ 15k tokens.
const MAX_CONTENT_CHARS = 60_000;

interface KnowledgeBaseRow {
  id: string;
  name: string;
  description: string | null;
  content: string;
  sourceType: string;
  sourceFileName: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function readString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value == null) return fallback;
  return String(value);
}

/** List view — omits the (potentially large) content body. */
function mapSummary(kb: KnowledgeBaseRow) {
  return {
    id: kb.id,
    name: kb.name,
    description: kb.description ?? "",
    sourceType: kb.sourceType,
    sourceFileName: kb.sourceFileName ?? "",
    contentChars: kb.content.length,
    createdAt: kb.createdAt,
    updatedAt: kb.updatedAt
  };
}

/** Detail view — includes the full content body. */
function mapDetail(kb: KnowledgeBaseRow) {
  return { ...mapSummary(kb), content: kb.content };
}

/**
 * GET /api/knowledge-base — list all knowledge bases for the org.
 */
knowledgeBaseRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const items = await prisma.knowledgeBase.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { updatedAt: "desc" }
    });
    res.json(items.map((kb) => mapSummary(kb as KnowledgeBaseRow)));
  })
);

/**
 * GET /api/knowledge-base/:id — full detail incl. content.
 */
knowledgeBaseRoutes.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const kb = await prisma.knowledgeBase.findUnique({ where: { id: String(req.params.id) } });
    if (!kb || kb.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Knowledge base not found." });
      return;
    }
    res.json(mapDetail(kb as KnowledgeBaseRow));
  })
);

/**
 * POST /api/knowledge-base — create a knowledge base.
 */
knowledgeBaseRoutes.post(
  "/",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const name = readString(payload.name).trim();
    const content = readString(payload.content);

    if (!name) {
      res.status(400).json({ message: "Name is required." });
      return;
    }
    if (!content.trim()) {
      res.status(400).json({ message: "Content is required." });
      return;
    }
    if (content.length > MAX_CONTENT_CHARS) {
      res.status(400).json({
        message: `Content is too large (${content.length} chars). Limit is ${MAX_CONTENT_CHARS}.`
      });
      return;
    }

    const sourceFileName = readString(payload.sourceFileName).trim();
    const kb = await prisma.knowledgeBase.create({
      data: {
        organizationId: req.auth!.organizationId,
        name,
        description: readString(payload.description).trim() || null,
        content,
        sourceType: sourceFileName ? "file" : "text",
        sourceFileName: sourceFileName || null
      }
    });
    res.status(201).json(mapDetail(kb as KnowledgeBaseRow));
  })
);

/**
 * PATCH /api/knowledge-base/:id — update a knowledge base.
 */
knowledgeBaseRoutes.patch(
  "/:id",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.knowledgeBase.findUnique({ where: { id } });
    if (!existing || existing.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Knowledge base not found." });
      return;
    }

    const payload = (req.body ?? {}) as Record<string, unknown>;
    const has = (key: string) => key in payload && payload[key] !== undefined;
    const update: Record<string, unknown> = {};

    if (has("name")) {
      const name = readString(payload.name).trim();
      if (!name) {
        res.status(400).json({ message: "Name cannot be empty." });
        return;
      }
      update.name = name;
    }
    if (has("description")) {
      update.description = readString(payload.description).trim() || null;
    }
    if (has("content")) {
      const content = readString(payload.content);
      if (!content.trim()) {
        res.status(400).json({ message: "Content cannot be empty." });
        return;
      }
      if (content.length > MAX_CONTENT_CHARS) {
        res.status(400).json({
          message: `Content is too large (${content.length} chars). Limit is ${MAX_CONTENT_CHARS}.`
        });
        return;
      }
      update.content = content;
    }

    const kb = await prisma.knowledgeBase.update({ where: { id }, data: update });
    res.json(mapDetail(kb as KnowledgeBaseRow));
  })
);

/**
 * DELETE /api/knowledge-base/:id — delete a knowledge base and unlink it from
 * any agents that referenced it.
 */
knowledgeBaseRoutes.delete(
  "/:id",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const existing = await prisma.knowledgeBase.findUnique({ where: { id } });
    if (!existing || existing.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Knowledge base not found." });
      return;
    }

    await prisma.knowledgeBase.delete({ where: { id } });

    // Drop the now-dangling id from every agent that linked it.
    const linkedAgents = await prisma.agent.findMany({
      where: { organizationId: req.auth!.organizationId, knowledgeBaseIds: { has: id } },
      select: { id: true, knowledgeBaseIds: true }
    });
    for (const agent of linkedAgents) {
      await prisma.agent.update({
        where: { id: agent.id },
        data: { knowledgeBaseIds: agent.knowledgeBaseIds.filter((kbId) => kbId !== id) }
      });
    }

    res.status(204).send();
  })
);
