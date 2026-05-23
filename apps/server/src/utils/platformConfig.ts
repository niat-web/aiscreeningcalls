import { prisma } from "../db/prisma.js";

export interface PlatformConfigShape {
  registrationEnabled: boolean;
  showInfraToOrgs: boolean;
  showDeveloperApiToOrgs: boolean;
  maintenanceMode: boolean;
  ratingsAutoRefreshEnabled: boolean;
  ratingsAutoRefreshIntervalMinutes: number;
}

// The platform config is a single row. Find it, or create it with defaults
// (everything off) the first time it is read.
export async function getPlatformConfig() {
  const existing = await prisma.platformConfig.findFirst();
  if (existing) return existing;
  return prisma.platformConfig.create({ data: {} });
}
