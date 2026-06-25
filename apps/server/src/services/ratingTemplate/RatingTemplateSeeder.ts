import { prisma } from "../../db/prisma.js";
import { getPlatformOrgId } from "../credentials/EnvCredentialSeeder.js";

// The five "system" rubrics that every org sees out of the box. These are
// owned by the PLATFORM org and READ-ONLY for org admins/managers — they can
// clone them into their own org to customize. The slugs here are stable; agent
// records bind to a template via this string.
interface SystemTemplateSeed {
  slug: string;
  name: string;
  description: string;
  prompt: string;
  columnHeaders: string[];
}

const SYSTEM_TEMPLATES: SystemTemplateSeed[] = [
  {
    slug: "screening",
    name: "Candidate Screening",
    description: "Skill-based interview rubric for technical / role-fit calls.",
    prompt: [
      "You are an impartial interview evaluator. Read the transcript and score the candidate on each column.",
      "Self Intro and Communication are 1-5 ratings (1 = poor, 5 = excellent).",
      "Each named technical skill is a 1-5 rating judged on the candidate's INTENT and underlying technical meaning — never on transcription quality or accent.",
      "If a column was never discussed in the call, return value 'N/A'.",
      "Keep reasons short — one sentence, <= 25 words."
    ].join(" "),
    columnHeaders: ["Self Intro", "Communication", "Overall Fit"]
  },
  {
    slug: "lead_qualification",
    name: "Lead Qualification",
    description: "Outbound lead-qualification call rubric.",
    prompt: [
      "You are evaluating a lead-qualification call. Decide whether the candidate is interested and how warm the lead is.",
      "Interested → Yes / No / Unclear. Lead quality → Hot / Warm / Cold. Budget signal → Strong / Some / None. Timeline → Immediate / This month / Later.",
      "If a column was never discussed, return value 'Unknown'.",
      "Keep reasons short — one sentence, <= 25 words."
    ].join(" "),
    columnHeaders: ["Interested", "Lead quality", "Budget signal", "Timeline"]
  },
  {
    slug: "sales",
    name: "Sales / Client Interest",
    description: "Sales-call evaluation: conversion likelihood and next step.",
    prompt: [
      "You are evaluating a sales call. Assess interest, conversion likelihood, sentiment, and the appropriate next step.",
      "Interested → Yes / No / Unclear. Conversion likelihood → 1-5 (1 = unlikely, 5 = ready to close).",
      "Sentiment → Positive / Neutral / Negative. Next step → Ready to close / Follow-up needed / Send information / Not interested.",
      "If a column was never discussed, return value 'Unknown'.",
      "Keep reasons short — one sentence, <= 25 words."
    ].join(" "),
    columnHeaders: ["Interested", "Conversion likelihood", "Sentiment", "Next step"]
  },
  {
    slug: "appointment",
    name: "Appointment Confirmation",
    description: "Confirmation call rubric: outcome, attendance likelihood, and the agreed date/time slot (used by the Google Calendar tool to auto-create the meeting).",
    prompt: [
      "You are evaluating an appointment-confirmation call. Determine the outcome and whether the candidate will attend.",
      "Outcome → Confirmed / Rescheduled / Cancelled / No response. Will attend → Likely / Unsure / Unlikely.",
      "Available Date → the meeting date the candidate agreed to, output STRICTLY as YYYY-MM-DD in Asia/Kolkata (IST). Resolve relative phrases (e.g. \"tomorrow\", \"next Monday\") against the call date.",
      "Available Time → the meeting time the candidate agreed to, output STRICTLY as HH:MM in 24-hour Asia/Kolkata (IST) time (e.g. 15:00 for 3 PM).",
      "For Available Date and Available Time, if no clear date or time was confirmed, return value 'N/A'.",
      "If any other column was never discussed, return value 'Unknown'.",
      "Keep reasons short — one sentence, <= 25 words."
    ].join(" "),
    columnHeaders: ["Outcome", "Will attend", "Available Date", "Available Time"]
  },
  {
    slug: "feedback",
    name: "Customer Feedback (CSAT)",
    description: "Post-call feedback rubric — sentiment and satisfaction.",
    prompt: [
      "You are evaluating a customer-feedback call. Capture sentiment, satisfaction, whether the issue was resolved, and whether the caller would recommend the service.",
      "Sentiment → Positive / Neutral / Negative. Satisfaction → 1-5 (1 = very dissatisfied, 5 = very satisfied).",
      "Issue resolved → Yes / No / Unclear. Would recommend → Yes / No / Unclear.",
      "If a column was never discussed, return value 'Unknown'.",
      "Keep reasons short — one sentence, <= 25 words."
    ].join(" "),
    columnHeaders: ["Sentiment", "Satisfaction", "Issue resolved", "Would recommend"]
  }
];

/**
 * Idempotently ensure the five MASTER rating templates exist at the platform
 * organization. These are the "source of truth" copies the super-admin
 * curates; new tenant orgs get a private clone of each one on first use via
 * ensureStarterTemplatesForOrg(). Safe to call on every boot.
 */
export async function ensureSystemRatingTemplates(): Promise<void> {
  const platformOrgId = await getPlatformOrgId();
  if (!platformOrgId) return;

  for (const seed of SYSTEM_TEMPLATES) {
    const existing = await prisma.ratingTemplate.findFirst({
      where: { organizationId: platformOrgId, slug: seed.slug, isSystem: true }
    });
    if (existing) continue;
    await prisma.ratingTemplate.create({
      data: {
        organizationId: platformOrgId,
        slug: seed.slug,
        name: seed.name,
        description: seed.description,
        prompt: seed.prompt,
        columnHeaders: seed.columnHeaders,
        isSystem: true
      }
    });
  }
}

/**
 * Idempotently seed an org's private starter set. On the very first
 * /api/rating-templates GET for that org we copy each of the 5 master
 * shapes into the org as `isSystem: false` rows the org admin fully owns
 * (can Edit / Delete from the Templates page). Any slug that already
 * exists in the org is left alone — never clobbers customer edits.
 *
 * The platform org itself is intentionally SKIPPED here: its rows already
 * exist as the masters (isSystem: true) and we don't want duplicate
 * starter copies inside the platform org.
 */
export async function ensureStarterTemplatesForOrg(organizationId: string): Promise<void> {
  if (!organizationId) return;

  const platformOrgId = await getPlatformOrgId();
  if (platformOrgId && platformOrgId === organizationId) return;

  for (const seed of SYSTEM_TEMPLATES) {
    const existing = await prisma.ratingTemplate.findFirst({
      where: { organizationId, slug: seed.slug }
    });
    if (existing) continue;
    await prisma.ratingTemplate.create({
      data: {
        organizationId,
        slug: seed.slug,
        name: seed.name,
        description: seed.description,
        prompt: seed.prompt,
        columnHeaders: seed.columnHeaders,
        isSystem: false
      }
    });
  }
}
