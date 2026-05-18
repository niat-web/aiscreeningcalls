import { prisma } from "../../db/prisma.js";

/**
 * Fetch the knowledge bases linked to an agent and build a text block to
 * append to that agent's system prompt. The agent then answers from this
 * reference content instead of guessing.
 *
 * Returns "" when the agent has no linked knowledge bases (or they were all
 * deleted) — callers append the result unconditionally, so an empty string
 * is a no-op.
 */
export async function buildKnowledgeBaseBlock(
  organizationId: string,
  knowledgeBaseIds: string[] | null | undefined
): Promise<string> {
  if (!knowledgeBaseIds || knowledgeBaseIds.length === 0) return "";

  const docs = await prisma.knowledgeBase.findMany({
    where: { id: { in: knowledgeBaseIds }, organizationId },
    orderBy: { name: "asc" }
  });
  if (docs.length === 0) return "";

  const sections = docs.map((d) => `### ${d.name}\n${d.content.trim()}`);

  return [
    "\n\n--- KNOWLEDGE BASE (reference information) ---",
    "Answer the caller's questions using the reference information below — treat it as your source of truth. " +
      "If the caller asks something this knowledge base does not cover, say honestly that you are not sure and " +
      "that the team will follow up — do NOT invent facts, policies, prices, or timelines.",
    "",
    ...sections
  ].join("\n");
}
