/**
 * One-off: bump EXISTING agents' Call Management defaults.
 *
 *   npx tsx scripts/bump-call-timeouts.ts            # all agents (every org)
 *   npx tsx scripts/bump-call-timeouts.ts <orgId>    # scope to one organization
 *
 * Raises every agent to AT LEAST:
 *   - hangupOnSilenceSeconds = 30   (was the old 20s default)
 *   - callTimeoutSeconds     = 900  (15 min; was the old 600s default)
 *
 * Agents already at/above these values are left untouched, so a deliberately
 * longer setting is never shortened. NEW agents already get these via the
 * create defaults — this only updates pre-existing agents.
 *
 * Connects with the same DATABASE_URL the app uses (loaded from ../../.env),
 * so run it from apps/server with your normal env in place.
 */
import path from "node:path";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config();

const prisma = new PrismaClient();

const MIN_SILENCE = 30; // seconds
const MIN_TIMEOUT = 900; // seconds (15 minutes)

async function main() {
  const orgId = process.argv[2]?.trim();
  const scope = orgId ? { organizationId: orgId } : {};

  const total = await prisma.agent.count({ where: scope });
  if (total === 0) {
    console.log(orgId ? `No agents found for org ${orgId}.` : "No agents found.");
    return;
  }

  const silenceRes = await prisma.agent.updateMany({
    where: { ...scope, hangupOnSilenceSeconds: { lt: MIN_SILENCE } },
    data: { hangupOnSilenceSeconds: MIN_SILENCE }
  });
  const timeoutRes = await prisma.agent.updateMany({
    where: { ...scope, callTimeoutSeconds: { lt: MIN_TIMEOUT } },
    data: { callTimeoutSeconds: MIN_TIMEOUT }
  });

  console.log(`Scope:                    ${orgId ? `org ${orgId}` : "ALL organizations"}`);
  console.log(`Agents scanned:           ${total}`);
  console.log(`Hangup-on-silence raised: ${silenceRes.count} → ${MIN_SILENCE}s`);
  console.log(`Call-timeout raised:      ${timeoutRes.count} → ${MIN_TIMEOUT}s (15 min)`);
  console.log("Done. Agents already at/above these values were left unchanged.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => void prisma.$disconnect());
