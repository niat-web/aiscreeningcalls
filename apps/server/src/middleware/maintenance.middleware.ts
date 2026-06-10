import type { NextFunction, Request, Response } from "express";
import { getPlatformConfig } from "../utils/platformConfig.js";

/**
 * When the platform is in maintenance mode, block authenticated org users with
 * a 503 so they can't mutate data while ops work on the system. Runs AFTER
 * authMiddleware (so req.auth is populated) and is only mounted on org-facing
 * routes — /api/auth/*, /api/webhooks/*, and /health are never gated because
 * the guard isn't mounted on them.
 *
 * Platform admins are exempt: they need full access to run the platform and to
 * flip maintenance mode back off.
 *
 * Reads the flag via getPlatformConfig(), which is cached for a few seconds, so
 * this adds no per-request DB cost in the common (maintenance-off) case.
 */
export async function maintenanceGuard(req: Request, res: Response, next: NextFunction) {
  // Platform admins always pass through.
  if (req.auth?.isPlatformAdmin) {
    next();
    return;
  }

  try {
    const config = await getPlatformConfig();
    if (config.maintenanceMode) {
      res.status(503).json({ message: "Platform is under maintenance." });
      return;
    }
  } catch {
    // If the config can't be read, fail open rather than locking everyone out
    // on a transient DB hiccup.
  }
  next();
}
