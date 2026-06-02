import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";

export function errorHandler(error: Error, _req: Request, res: Response, _next: NextFunction) {
  // Always log the full error server-side for diagnosis.
  console.error(error);

  const e = error as Error & { name?: string; code?: string; issues?: unknown };

  // Validation errors → 400 (don't 500 on bad client input).
  if (e.name === "ZodError") {
    res.status(400).json({ message: "Invalid request.", issues: e.issues });
    return;
  }
  // Prisma driver errors → safe 4xx (P2025 = record not found).
  if (e.name === "PrismaClientKnownRequestError" || e.name === "PrismaClientValidationError") {
    res.status(e.code === "P2025" ? 404 : 400).json({ message: "Request could not be completed." });
    return;
  }

  // Otherwise: never leak raw internal error text in production.
  const isProd = env.NODE_ENV === "production";
  res.status(500).json({
    message: isProd ? "Unexpected server error." : error.message || "Unexpected server error."
  });
}
