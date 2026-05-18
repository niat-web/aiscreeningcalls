import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getOrgUsage } from "../utils/quota.js";

export const walletRoutes = Router();

// ₹ charged to an organization per call-minute (the enterprise selling rate).
export const WALLET_RATE_PER_MIN = 6;

/**
 * GET /api/wallet — the current organization's balance.
 *
 *   amountPaid = (plan's monthly minute allowance × rate) + super-admin top-ups
 *   spent      = minutes used this month × rate
 *   balance    = amountPaid − spent
 *
 * Recomputed on every request, so refreshing the page reflects calls made
 * since the last load. Available to every org role.
 */
walletRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const [org, usage] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: orgId },
        select: { walletCredits: true, monthlyMinuteLimit: true }
      }),
      getOrgUsage(orgId)
    ]);

    const rate = WALLET_RATE_PER_MIN;
    const minutesLimit = org?.monthlyMinuteLimit ?? 0;
    const walletCredits = org?.walletCredits ?? 0;
    const minutesUsed = usage.monthMinutes;

    // The plan's minute allowance is what the org has paid for; any wallet
    // top-ups credited by a super-admin add on top of that.
    const amountPaid = minutesLimit * rate + walletCredits;
    const spent = minutesUsed * rate;

    res.json({
      walletCredits,
      amountPaid,
      minutesUsed,
      minutesLimit,
      ratePerMin: rate,
      spent,
      balance: amountPaid - spent,
      currency: "INR"
    });
  })
);

/**
 * POST /api/wallet/fund-request — submit an "Add more funds" request.
 * Always made by a logged-in org user, so it is recorded as an existing-org
 * top-up (source = "add_more_funds") with the organization attached. A
 * super-admin reviews it on the Responses page and credits the wallet.
 */
const fundRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().max(40).optional(),
  requestedAmount: z.coerce.number().min(0).max(10_000_000).optional(),
  message: z.string().trim().max(2000).optional()
});

walletRoutes.post(
  "/fund-request",
  asyncHandler(async (req, res) => {
    const parsed = fundRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "A name and a valid email are required." });
      return;
    }
    const orgId = req.auth!.organizationId;
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { name: true }
    });

    await prisma.leadResponse.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        company: org?.name ?? null,
        message: parsed.data.message || null,
        phone: parsed.data.phone || null,
        source: "add_more_funds",
        organizationId: orgId,
        requestedAmount: parsed.data.requestedAmount ?? null
      }
    });

    res.status(201).json({ message: "Thanks — our team will reach out within one business day." });
  })
);
