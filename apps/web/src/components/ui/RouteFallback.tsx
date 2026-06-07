// Suspense fallback shown while a lazily-loaded route chunk downloads.
// Reuses the same top loading-bar visual as GlobalLoadingBar so route-level
// code-splitting feels consistent with data loading.
export function RouteFallback() {
  return (
    <div className="global-loader" role="status" aria-label="Loading page">
      <div className="global-loader__bar" />
    </div>
  );
}
