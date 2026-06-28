import { prisma } from "../db/prisma.js";

export interface PlatformConfigShape {
  registrationEnabled: boolean;
  showInfraToOrgs: boolean;
  showDeveloperApiToOrgs: boolean;
  maintenanceMode: boolean;
  ratingsAutoRefreshEnabled: boolean;
  ratingsAutoRefreshIntervalMinutes: number;
  apiKeyDailyLimitDefault: number;
  apiKeyMonthlyLimitDefault: number;
}

// The platform config is a single row that changes rarely (only when a
// platform admin flips a toggle). The maintenance-mode guard reads it on
// EVERY authenticated request, so without a cache that would be a DB
// round-trip per request. Cache for a short TTL so config changes still
// propagate within a few seconds, and expose invalidate() so the platform
// routes can clear it immediately on write.
type PlatformConfigRow = Awaited<ReturnType<typeof loadPlatformConfig>>;
const CONFIG_CACHE_TTL_MS = 10_000;
let cached: { value: PlatformConfigRow; expiresAt: number } | null = null;

async function loadPlatformConfig() {
  const existing = await prisma.platformConfig.findFirst();
  if (existing) return existing;
  return prisma.platformConfig.create({ data: {} });
}

// Find the config row, or create it with defaults (everything off) the first
// time it is read. Served from a short-lived in-memory cache.
export async function getPlatformConfig() {
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }
  const value = await loadPlatformConfig();
  cached = { value, expiresAt: now + CONFIG_CACHE_TTL_MS };
  return value;
}

// Drop the cached config so the next read reflects a just-saved change
// immediately instead of waiting out the TTL.
export function invalidatePlatformConfigCache(): void {
  cached = null;
}
