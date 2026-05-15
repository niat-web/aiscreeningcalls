import type { NextFunction, Request, Response } from "express";
import { prisma } from "../db/prisma.js";

const SINGULAR: Record<string, string> = {
  batches: "batch",
  campaigns: "campaign",
  agents: "agent",
  numbers: "phone number",
  voices: "voice",
  "ai-credentials": "AI credential",
  "telephony-credentials": "telephony credential",
  settings: "settings"
};

// Turn a method + path into a human-readable action label.
function deriveAction(method: string, path: string): string {
  const clean = path.split("?")[0].replace(/^\/api\//, "");
  const parts = clean.split("/").filter(Boolean);
  const resource = parts[0] ?? "resource";
  const verb = parts[2];
  const noun = SINGULAR[resource] ?? resource;

  if (verb === "start") return `Started ${noun}`;
  if (verb === "pause") return `Paused ${noun}`;
  if (verb === "resume") return `Resumed ${noun}`;
  if (verb === "students") return `Uploaded students to ${noun}`;
  if (resource === "settings" && parts[1] === "team") {
    if (method === "POST") return "Created team member";
    if (method === "PATCH") return "Updated team member";
    if (method === "DELETE") return "Deleted team member";
  }
  if (method === "POST") return `Created ${noun}`;
  if (method === "PATCH" || method === "PUT") return `Updated ${noun}`;
  if (method === "DELETE") return `Deleted ${noun}`;
  return `${method} ${noun}`;
}

// Records a row in AuditEvent for every successful mutating request made by an
// authenticated user. Runs on res "finish" so it never adds response latency.
export function auditMiddleware(req: Request, res: Response, next: NextFunction) {
  const method = req.method;

  if (!["POST", "PATCH", "PUT", "DELETE"].includes(method)) {
    next();
    return;
  }

  res.on("finish", () => {
    // Only log successful mutations by authenticated users.
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    const auth = req.auth;
    if (!auth) return;

    const path = (req.originalUrl || req.url).split("?")[0];
    // Skip auth flows and audit reads themselves.
    if (path.includes("/auth/") || path.includes("/audit")) return;

    void (async () => {
      try {
        const user = await prisma.user.findUnique({
          where: { id: auth.userId },
          select: { email: true }
        });
        await prisma.auditEvent.create({
          data: {
            organizationId: auth.organizationId,
            userId: auth.userId,
            userEmail: user?.email ?? null,
            userRole: auth.role,
            action: deriveAction(method, path),
            method,
            path,
            statusCode: res.statusCode
          }
        });
      } catch (err) {
        console.error("[audit] failed to record event", err);
      }
    })();
  });

  next();
}
