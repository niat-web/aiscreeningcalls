import { calendarQueue, type CalendarJobData } from "../queues/calendarQueue.js";
import { calendarEventService } from "../services/calendar/CalendarEventService.js";

// Process up to 3 calendar jobs concurrently. Each job creates a single Google
// Calendar event (Meet link + candidate invite) for one rated call. Jobs are
// enqueued with a ~30s delay + deterministic jobId (`calendar:<callId>`) from
// RatingService on rating success, so a re-rate collapses onto the same job and
// CalendarEventService's idempotency guard prevents duplicate events.
calendarQueue.process(3, async (job) => {
  const { callId } = job.data as CalendarJobData;
  const result = await calendarEventService.createEventForCall(callId);
  return { callId, ...result };
});

calendarQueue.on("failed", (job, err) => {
  console.error(`[calendarWorker] Job ${job?.id} (call ${job?.data?.callId}) failed:`, err?.message);
});
