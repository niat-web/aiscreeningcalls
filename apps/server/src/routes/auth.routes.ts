import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../db/prisma.js";
import { authMiddleware, invalidateUserCache } from "../middleware/auth.middleware.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { signAuthToken } from "../utils/auth.js";
import { normalizeRole } from "../utils/roles.js";
import { env } from "../config/env.js";
import { getPlatformConfig } from "../utils/platformConfig.js";
import { isLoginLocked, recordFailedLogin, resetFailedLogins } from "../utils/loginThrottle.js";
import { z } from "zod";

export const authRoutes = Router();

const registerSchema = z.object({
  organizationName: z.string().trim().min(2),
  name: z.string().trim().min(2),
  email: z.string().trim().email(),
  password: z.string().min(8)
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1)
});

// A valid bcrypt hash computed once at startup. Failed logins (no user /
// inactive / no stored hash) compare against this so every login path does
// the same bcrypt work — removing the timing side-channel that otherwise
// reveals which emails exist.
const DUMMY_BCRYPT_HASH = bcrypt.hashSync("invalid-placeholder-password", 10);

function slugifyOrganizationName(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function createUniqueOrganizationSlug(name: string) {
  const baseSlug = slugifyOrganizationName(name) || "workspace";
  let slug = baseSlug;
  let counter = 2;

  while (await prisma.organization.findUnique({ where: { slug } })) {
    slug = `${baseSlug}-${counter}`;
    counter += 1;
  }

  return slug;
}

function selectUserWithOrganization() {
  return {
    id: true,
    name: true,
    email: true,
    role: true,
    isActive: true,
    isPlatformAdmin: true,
    tokenVersion: true,
    theme: true,
    organizationId: true,
    organization: {
      select: {
        id: true,
        name: true,
        slug: true,
        _count: {
          select: {
            users: true
          }
        }
      }
    }
  } as const;
}

authRoutes.post(
  "/register",
  asyncHandler(async (req, res) => {
    const platformConfig = await getPlatformConfig();
    if (!platformConfig.registrationEnabled) {
      res.status(403).json({
        message: "Public registration is disabled. Please contact your administrator."
      });
      return;
    }

    const payload = registerSchema.parse(req.body);
    const email = payload.email.toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true }
    });

    if (existingUser) {
      res.status(409).json({ message: "An account with this email already exists." });
      return;
    }

    const organizationSlug = await createUniqueOrganizationSlug(payload.organizationName);
    const passwordHash = await bcrypt.hash(payload.password, 10);

    const user = await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: {
          name: payload.organizationName,
          slug: organizationSlug
        }
      });

      // Seed default phone numbers from env
      if (env.PLIVO_DEFAULT_NUMBER) {
        await tx.phoneNumber.create({
          data: {
            organizationId: organization.id,
            provider: "plivo",
            phoneNumber: env.PLIVO_DEFAULT_NUMBER,
            label: "Plivo Default",
            isActive: true,
            isDefaultOutbound: true
          }
        });
      }

      return tx.user.create({
        data: {
          organizationId: organization.id,
          name: payload.name,
          email,
          passwordHash,
          role: "admin"
        },
        select: selectUserWithOrganization()
      });
    });

    const token = signAuthToken({
      userId: user.id,
      organizationId: user.organizationId,
      role: normalizeRole(user.role),
      tv: user.tokenVersion
    });

    res.status(201).json({
      token,
      user: {
        ...user,
        role: normalizeRole(user.role)
      }
    });
  })
);

authRoutes.post(
  "/login",
  asyncHandler(async (req, res) => {
    const payload = loginSchema.parse(req.body);
    const email = payload.email.toLowerCase();

    // Account lockout: after 5 failed attempts in 15 minutes, refuse further
    // tries for this email until the window expires. Blunts credential
    // stuffing / brute force on top of the per-IP rate limiter.
    if (await isLoginLocked(email)) {
      res.status(429).json({
        message: "Too many failed login attempts. Please try again in 15 minutes."
      });
      return;
    }

    // Single query that also pulls passwordHash, so there is no second
    // round-trip and no early return before the bcrypt step.
    const user = await prisma.user.findUnique({
      where: { email },
      select: { ...selectUserWithOrganization(), passwordHash: true }
    });

    // Always run a bcrypt comparison (dummy hash when the user is missing or
    // has no stored hash) so response latency is constant regardless of
    // whether the email exists — closes the enumeration timing channel.
    const hashToCompare = user?.passwordHash ?? DUMMY_BCRYPT_HASH;
    const passwordMatches = await bcrypt.compare(payload.password, hashToCompare);

    if (!user || !user.isActive || !user.passwordHash || !passwordMatches) {
      await recordFailedLogin(email);
      res.status(401).json({ message: "Invalid email or password." });
      return;
    }

    // Successful login — clear any accumulated failure counter.
    await resetFailedLogins(email);

    const token = signAuthToken({
      userId: user.id,
      organizationId: user.organizationId,
      role: normalizeRole(user.role),
      tv: user.tokenVersion
    });

    // Never return the password hash to the client.
    const safeUser: Record<string, unknown> = { ...user };
    delete safeUser.passwordHash;

    res.json({
      token,
      user: {
        ...safeUser,
        role: normalizeRole(user.role)
      }
    });
  })
);

// ─── Sign in with Google ─────────────────────────────────────────────────────
// Verifies a Google ID token (issued by Google Identity Services on the client),
// then signs the user in IF their verified email already exists as an ACTIVE
// user. This NEVER creates a new account — emails that aren't already in the DB
// are rejected with a clear "not registered" message. Email/password login is
// completely untouched; this is an additional, optional sign-in method gated on
// GOOGLE_OAUTH_CLIENT_ID being configured.
authRoutes.post(
  "/google",
  asyncHandler(async (req, res) => {
    const clientId = env.GOOGLE_OAUTH_CLIENT_ID;
    if (!clientId) {
      res.status(503).json({ message: "Google sign-in is not enabled. Use your email and password." });
      return;
    }

    const credential = typeof req.body?.credential === "string" ? req.body.credential.trim() : "";
    if (!credential) {
      res.status(400).json({ message: "Missing Google credential." });
      return;
    }

    // Verify the ID token's signature, audience (our client id) and expiry with
    // Google. Anything invalid → reject. We never trust the email otherwise.
    const { OAuth2Client } = await import("google-auth-library");
    const oauthClient = new OAuth2Client(clientId);
    let email = "";
    let emailVerified = false;
    try {
      const ticket = await oauthClient.verifyIdToken({ idToken: credential, audience: clientId });
      const tokenPayload = ticket.getPayload();
      email = (tokenPayload?.email ?? "").toLowerCase();
      emailVerified = Boolean(tokenPayload?.email_verified);
    } catch {
      res.status(401).json({ message: "Google sign-in could not be verified. Please try again." });
      return;
    }

    if (!email || !emailVerified) {
      res.status(401).json({ message: "Your Google email could not be verified." });
      return;
    }

    // Only an existing, active user may sign in. No auto-provisioning.
    const user = await prisma.user.findUnique({
      where: { email },
      select: selectUserWithOrganization()
    });
    if (!user || !user.isActive) {
      res.status(403).json({
        message: "This email is not registered. Please contact your administrator to get access."
      });
      return;
    }

    const token = signAuthToken({
      userId: user.id,
      organizationId: user.organizationId,
      role: normalizeRole(user.role),
      tv: user.tokenVersion
    });

    res.json({
      token,
      user: {
        ...user,
        role: normalizeRole(user.role)
      }
    });
  })
);

// Full-page (redirect) variant of "Sign in with Google". Google Identity
// Services in ux_mode="redirect" navigates the whole tab to its account chooser,
// then POSTs the credential (form-encoded) back to THIS url with a double-submit
// CSRF token (cookie + body). We verify everything, then redirect the browser
// back to the SPA: on success with the JWT in the URL fragment (#gauth=…, which
// the frontend reads then strips), or with ?gerror=… so the login page can show
// a clear message. Same DB-only rule as /auth/google — no auto-provisioning.
function readCookie(header: string | undefined, name: string): string {
  if (!header) return "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return "";
}

authRoutes.post(
  "/google/redirect",
  asyncHandler(async (req, res) => {
    const appUrl = env.APP_URL.replace(/\/+$/, "");
    const fail = (reason: string) => res.redirect(`${appUrl}/login?gerror=${encodeURIComponent(reason)}`);

    const clientId = env.GOOGLE_OAUTH_CLIENT_ID;
    if (!clientId) return fail("disabled");

    const body = (req.body ?? {}) as Record<string, unknown>;
    const credential = typeof body.credential === "string" ? body.credential.trim() : "";
    if (!credential) return fail("missing");

    // Double-submit CSRF (defense-in-depth): Google sets g_csrf_token as a cookie
    // AND in the body. We reject only when BOTH are present and DON'T match. We do
    // NOT hard-fail when the cookie is absent, because the cross-site POST from
    // accounts.google.com to this (different) backend domain often has the cookie
    // stripped by the browser (third-party-cookie blocking / incognito) — which
    // would otherwise make every sign-in fail with "expired". The real security
    // gate is verifyIdToken below (signature + audience + expiry), which a forged
    // request cannot satisfy.
    const bodyCsrf = typeof body.g_csrf_token === "string" ? body.g_csrf_token : "";
    const cookieCsrf = readCookie(req.headers.cookie, "g_csrf_token");
    if (bodyCsrf && cookieCsrf && bodyCsrf !== cookieCsrf) return fail("csrf");

    const { OAuth2Client } = await import("google-auth-library");
    const oauthClient = new OAuth2Client(clientId);
    let email = "";
    let emailVerified = false;
    try {
      const ticket = await oauthClient.verifyIdToken({ idToken: credential, audience: clientId });
      const tokenPayload = ticket.getPayload();
      email = (tokenPayload?.email ?? "").toLowerCase();
      emailVerified = Boolean(tokenPayload?.email_verified);
    } catch {
      return fail("invalid");
    }
    if (!email || !emailVerified) return fail("unverified");

    const user = await prisma.user.findUnique({
      where: { email },
      select: selectUserWithOrganization()
    });
    if (!user || !user.isActive) return fail("not_registered");

    const token = signAuthToken({
      userId: user.id,
      organizationId: user.organizationId,
      role: normalizeRole(user.role),
      tv: user.tokenVersion
    });

    // Token in the fragment (not query) so it isn't sent to servers / logged;
    // the SPA reads it on load and immediately clears the hash.
    return res.redirect(`${appUrl}/login#gauth=${encodeURIComponent(token)}`);
  })
);

// /logout sits behind authMiddleware so req.auth carries the jti/exp of the
// token being revoked. We push the jti into Redis with TTL = remaining
// lifetime so the same token can't be reused even though JWTs are stateless.
authRoutes.post(
  "/logout",
  authMiddleware,
  asyncHandler(async (req, res) => {
    const userId = req.auth?.userId;
    const jti = req.auth?.tokenJti;
    const exp = req.auth?.tokenExp ?? 0;
    if (jti) {
      const ttlSeconds = Math.max(60, exp - Math.floor(Date.now() / 1000));
      const { addToBlacklist } = await import("../utils/tokenBlacklist.js");
      await addToBlacklist(jti, ttlSeconds);
    }
    // Revocation that survives a Redis outage: bump tokenVersion so EVERY
    // outstanding token for this user fails the auth-middleware tv check, even
    // if the blacklist write above was a no-op because Redis was unreachable.
    // Invalidate the cached user record so the bump takes effect immediately.
    if (userId) {
      await prisma.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } }
      });
      invalidateUserCache(userId);
    }
    res.status(204).send();
  })
);

// Public — landing-page CTA forms submit interest/lead responses here.
const leadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email(),
  company: z.string().trim().max(160).optional(),
  message: z.string().trim().max(2000).optional(),
  source: z.string().trim().max(60).optional()
});

authRoutes.post(
  "/leads",
  asyncHandler(async (req, res) => {
    const parsed = leadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "A name and a valid email are required." });
      return;
    }
    await prisma.leadResponse.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        company: parsed.data.company || null,
        message: parsed.data.message || null,
        source: parsed.data.source || "get_started"
      }
    });
    res.status(201).json({ message: "Thanks — we'll be in touch shortly." });
  })
);

// Public — the login / register pages and in-app gating read this. These
// flags are UI-visibility switches, not secrets, so a public read is fine.
authRoutes.get(
  "/platform-status",
  asyncHandler(async (_req, res) => {
    const config = await getPlatformConfig();
    res.json({
      registrationEnabled: config.registrationEnabled,
      showInfraToOrgs: config.showInfraToOrgs,
      showDeveloperApiToOrgs: config.showDeveloperApiToOrgs,
      maintenanceMode: config.maintenanceMode,
      maintenanceUntil: config.maintenanceUntil ? config.maintenanceUntil.toISOString() : null,
      recordingsEnabled: config.recordingsEnabled
    });
  })
);

// Persist the logged-in user's UI theme preference so it follows them across
// devices/sessions. Applied by the frontend on every login.
const themeSchema = z.object({ theme: z.enum(["light", "dark"]) });

authRoutes.patch(
  "/theme",
  authMiddleware,
  asyncHandler(async (req, res) => {
    const { theme } = themeSchema.parse(req.body);
    await prisma.user.update({
      where: { id: req.auth?.userId ?? "" },
      data: { theme }
    });
    res.json({ theme });
  })
);

authRoutes.get(
  "/me",
  authMiddleware,
  asyncHandler(async (_req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: _req.auth?.userId ?? "" },
      select: selectUserWithOrganization()
    });

    if (!user || !user.isActive) {
      res.status(401).json({ message: "Session not found." });
      return;
    }

    res.json({
      ...user,
      role: normalizeRole(user.role)
    });
  })
);
