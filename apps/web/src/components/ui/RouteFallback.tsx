import { BrandLoader } from "./BrandLoader";

// Suspense fallback shown while a lazily-loaded route chunk downloads.
// Uses the INLINE variant so the loader fills only the content area — the
// sidebar stays fixed and never flashes/reloads on navigation. (The fixed
// full-viewport variant is reserved for the very first app boot in main.tsx.)
export function RouteFallback() {
  return <BrandLoader variant="inline" label="Loading page" />;
}
