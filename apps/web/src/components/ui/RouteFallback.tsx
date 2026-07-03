import { BrandLoader } from "./BrandLoader";

// Suspense fallback shown while a lazily-loaded route chunk downloads.
// Shows the branded Veytrix loader (logo + animated bar) centered on screen so
// every page's loading state is on-brand and consistent.
export function RouteFallback() {
  return <BrandLoader label="Loading page" />;
}
