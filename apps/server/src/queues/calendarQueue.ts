import Queue from "bull";
import { env } from "../config/env.js";

export interface CalendarJobData {
  callId: string;
}

const isTls = env.REDIS_URL.startsWith("rediss://");

// Dedicated queue so calendar event creation (which calls the Google API and is
// delayed ~30s after rating) never competes with the dial or rating queues.
export const calendarQueue = new Queue<CalendarJobData>("calendar-events", env.REDIS_URL, {
  redis: {
    tls: isTls ? {} : undefined,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  },
});
