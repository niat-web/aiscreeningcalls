/**
 * One-time bootstrap: grant platform super-admin to a user by email.
 *
 *   npx tsx scripts/make-platform-admin.ts <email>
 *
 * After the first super-admin exists, manage the rest from the
 * Platform → Organizations console — no need to run this again.
 */
import path from "node:path";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config();

const prisma = new PrismaClient();

async function main() {
  const email = process.argv[2]?.toLowerCase().trim();
  if (!email) {
    console.error("Usage: npx tsx scripts/make-platform-admin.ts <email>");
    process.exit(1);
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    console.error(`No user found with email "${email}".`);
    process.exit(1);
  }

  if (user.isPlatformAdmin) {
    console.log(`${user.name} <${email}> is already a super-admin. Nothing to do.`);
    return;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { isPlatformAdmin: true }
  });

  console.log(`✓ ${user.name} <${email}> is now a platform super-admin.`);
  console.log("  Log out and back in to see the Platform console in the sidebar.");
}

main()
  .catch((err) => {
    console.error("Bootstrap failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
