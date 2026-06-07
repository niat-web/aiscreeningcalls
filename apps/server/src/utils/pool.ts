/**
 * Run an async `fn` over `items` with a bounded number of concurrent workers.
 *
 * Used for boot-time fan-out (welcome prewarm, number backfill) so cold-start
 * scales with the concurrency limit instead of the item count — without
 * firing every request at once (which would blow past provider rate limits,
 * e.g. Cartesia's per-plan TTS concurrency cap).
 *
 * Per-item rejections are swallowed so one failure never aborts the batch;
 * callers that need to log should catch inside `fn`.
 */
export async function mapPool<T>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<unknown>
): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        await fn(items[index], index);
      } catch {
        // Best-effort — caller logs inside fn if it cares.
      }
    }
  });
  await Promise.all(workers);
}
