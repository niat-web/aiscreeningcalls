import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";

export type KeypadAction = "snooze" | "transfer" | "optout" | "record" | "repeat" | "hangup";

export interface KeypadOption {
  action: KeypadAction;
  minutes?: number;
  number?: string;
  label?: string;
  say?: string;
}

export interface KeypadConfig {
  menuPrompt: string;
  timeoutSeconds: number;
  maxRetries: number;
  options: Record<string, KeypadOption>;
}

const VALID_ACTIONS: KeypadAction[] = ["snooze", "transfer", "optout", "record", "repeat", "hangup"];
const VALID_KEYS = new Set(["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "#"]);

export const DEFAULT_KEYPAD_CONFIG: KeypadConfig = {
  menuPrompt:
    "Press 0 to snooze for 30 minutes, 1 for 1 hour, 2 for 2 hours, or 9 to speak with a person.",
  timeoutSeconds: 7,
  maxRetries: 2,
  options: {
    "0": { action: "snooze", minutes: 30, say: "Okay, snoozing for 30 minutes." },
    "1": { action: "snooze", minutes: 60, say: "Okay, snoozing for 1 hour." },
    "2": { action: "snooze", minutes: 120, say: "Okay, snoozing for 2 hours." },
    "9": { action: "transfer", say: "Connecting you now." }
  }
};

/** Normalize persisted JSON before it is used to generate Plivo XML. */
export function parseKeypadConfig(raw: unknown): KeypadConfig {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const optionsIn = (obj.options && typeof obj.options === "object" ? obj.options : {}) as Record<string, unknown>;
  const options: Record<string, KeypadOption> = {};

  for (const [key, value] of Object.entries(optionsIn)) {
    if (!VALID_KEYS.has(key) || !value || typeof value !== "object") continue;
    const input = value as Record<string, unknown>;
    const action = String(input.action ?? "") as KeypadAction;
    if (!VALID_ACTIONS.includes(action)) continue;

    const option: KeypadOption = { action };
    if (typeof input.minutes === "number" && input.minutes > 0) option.minutes = Math.round(input.minutes);
    if (typeof input.number === "string" && input.number.trim()) option.number = input.number.trim();
    if (typeof input.label === "string" && input.label.trim()) option.label = input.label.trim().slice(0, 120);
    if (typeof input.say === "string" && input.say.trim()) option.say = input.say.trim().slice(0, 400);
    options[key] = option;
  }

  return {
    menuPrompt:
      typeof obj.menuPrompt === "string" && obj.menuPrompt.trim()
        ? obj.menuPrompt.trim().slice(0, 1000)
        : DEFAULT_KEYPAD_CONFIG.menuPrompt,
    timeoutSeconds:
      typeof obj.timeoutSeconds === "number"
        ? Math.min(30, Math.max(3, Math.round(obj.timeoutSeconds)))
        : DEFAULT_KEYPAD_CONFIG.timeoutSeconds,
    maxRetries:
      typeof obj.maxRetries === "number"
        ? Math.min(5, Math.max(0, Math.round(obj.maxRetries)))
        : DEFAULT_KEYPAD_CONFIG.maxRetries,
    options: Object.keys(options).length ? options : DEFAULT_KEYPAD_CONFIG.options
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function speak(text: string): string {
  return `  <Speak voice="WOMAN" language="en-IN">${escapeXml(text)}</Speak>\n`;
}

/** Returns true when an active snooze or permanent opt-out blocks a dial. */
export async function isPhoneSuppressed(organizationId: string, phone: string): Promise<boolean> {
  if (!phone) return false;
  try {
    const row = await prisma.callSuppression.findFirst({
      where: {
        organizationId,
        phone,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }]
      },
      select: { id: true }
    });
    return Boolean(row);
  } catch (error) {
    // Preserve existing call availability if the optional suppression lookup fails.
    console.error("[keypad] Suppression check failed; proceeding with dial:", (error as Error).message);
    return false;
  }
}

/** Build the menu Plivo plays instead of opening the conversational media stream. */
export async function buildKeypadAnswerXml(callId: string, agentId: string | null): Promise<string> {
  let welcome = "";
  let config = DEFAULT_KEYPAD_CONFIG;

  if (agentId) {
    const agent = await prisma.agent.findUnique({
      where: { id: agentId },
      select: { welcomeMessage: true, keypadConfigJson: true }
    });
    if (agent) {
      welcome = agent.welcomeMessage ?? "";
      config = parseKeypadConfig(agent.keypadConfigJson);
    }
  }

  const validDigits = Object.keys(config.options).join("");
  const actionUrl = `${env.SERVER_URL}/api/webhooks/plivo/keypad/${callId}`;
  const prompt = [welcome, config.menuPrompt].filter((part) => part.trim()).join(" ");

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<Response>\n` +
    `  <GetDigits action="${escapeXml(actionUrl)}" method="POST" numDigits="1" ` +
    `timeout="${config.timeoutSeconds}" retries="${config.maxRetries}" ` +
    (validDigits ? `validDigits="${escapeXml(validDigits)}" ` : "") +
    `redirect="true">\n` +
    speak(prompt) +
    `  </GetDigits>\n` +
    speak("Sorry, we didn't get a response. Goodbye.") +
    `  <Hangup/>\n` +
    `</Response>`
  );
}

function hangupXml(message: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n${speak(message)}  <Hangup/>\n</Response>`;
}

/** Execute the configured action for a valid DTMF digit. */
export async function handleKeypadPress(callId: string, rawDigit: string): Promise<string> {
  const digit = rawDigit.trim();
  const call = await prisma.call.findUnique({
    where: { id: callId },
    select: { id: true, organizationId: true, agentId: true, targetPhone: true }
  });
  if (!call?.agentId) return hangupXml("Sorry, something went wrong. Goodbye.");

  const agent = await prisma.agent.findUnique({
    where: { id: call.agentId },
    select: { conversationEngine: true, keypadConfigJson: true }
  });
  if (agent?.conversationEngine !== "keypad") return hangupXml("Sorry, this menu is unavailable. Goodbye.");

  const config = parseKeypadConfig(agent.keypadConfigJson);
  const option = digit ? config.options[digit] : undefined;
  if (!option) return buildKeypadAnswerXml(callId, call.agentId);

  const duplicate = await prisma.keypadResponse
    .findFirst({ where: { callId: call.id, digit }, select: { id: true } })
    .catch(() => null);
  if (duplicate) return hangupXml("Thank you. Goodbye.");

  const phone = call.targetPhone ?? "";
  const logAction = async (label: string | null) => {
    await prisma.keypadResponse.create({
      data: {
        organizationId: call.organizationId,
        agentId: call.agentId as string,
        callId: call.id,
        phone,
        digit,
        action: option.action,
        label
      }
    });
  };
  const acknowledgement = option.say?.trim();

  switch (option.action) {
    case "snooze": {
      const minutes = option.minutes && option.minutes > 0 ? option.minutes : 30;
      if (phone) {
        await prisma.callSuppression.create({
          data: {
            organizationId: call.organizationId,
            phone,
            reason: "snooze",
            agentId: call.agentId,
            callId: call.id,
            expiresAt: new Date(Date.now() + minutes * 60_000)
          }
        });
      }
      await logAction(`snooze:${minutes}m`);
      return hangupXml(acknowledgement || `Okay, snoozing for ${minutes} minutes.`);
    }
    case "optout": {
      if (phone) {
        await prisma.callSuppression.create({
          data: {
            organizationId: call.organizationId,
            phone,
            reason: "optout",
            agentId: call.agentId,
            callId: call.id,
            expiresAt: null
          }
        });
      }
      await logAction("optout");
      return hangupXml(acknowledgement || "You've been removed from our calling list. Goodbye.");
    }
    case "transfer": {
      await logAction(option.number ?? null);
      if (!option.number) return hangupXml("Sorry, no one is available right now. Goodbye.");
      return (
        `<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n` +
        (acknowledgement ? speak(acknowledgement) : speak("Connecting you now.")) +
        `  <Dial timeLimit="7200">\n    <Number>${escapeXml(option.number)}</Number>\n  </Dial>\n` +
        `  <Hangup/>\n</Response>`
      );
    }
    case "record":
      await logAction(option.label ?? "response");
      return hangupXml(acknowledgement || "Thank you, your response has been recorded. Goodbye.");
    case "repeat":
      await logAction("repeat");
      return buildKeypadAnswerXml(callId, call.agentId);
    case "hangup":
    default:
      await logAction("hangup");
      return hangupXml(acknowledgement || "Goodbye.");
  }
}
