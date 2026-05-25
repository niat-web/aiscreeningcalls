import Queue from "bull";
import { env } from "../config/env.js";

const isTls = env.REDIS_URL.startsWith("rediss://");

/**
 * Dedicated Bull queue for WhatsApp template sends. Separate from
 * `callQueue` so a WhatsApp burst can't slow voice dialing and vice versa
 * — they run on independent worker processes inside the same Node app.
 */
export const whatsappQueue = new Queue("whatsapp-sends", env.REDIS_URL, {
  redis: {
    tls: isTls ? {} : undefined,
    maxRetriesPerRequest: null,
    enableReadyCheck: false
  }
});

export interface WhatsappJobData {
  recipientId: string;
  campaignId: string;
  organizationId: string;
}
