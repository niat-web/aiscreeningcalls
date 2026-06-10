import type { ReactNode } from "react";
import { Button } from "./Button";
import { Card } from "./Card";

interface QueryStateProps {
  isLoading: boolean;
  isError: boolean;
  /** Called when the user clicks Retry on the error card (usually `refetch`). */
  onRetry: () => void;
  /** Rendered while the query is loading — pass the page-specific skeleton. */
  loading?: ReactNode;
  children: ReactNode;
}

/**
 * Shared loading / error / content switch for pages backed by a React Query
 * hook. While loading it renders the supplied skeleton; on error it renders a
 * retry card instead of silently showing an empty page; otherwise it renders
 * the page content.
 */
export function QueryState({ isLoading, isError, onRetry, loading = null, children }: QueryStateProps) {
  if (isLoading) return <>{loading}</>;
  if (isError) {
    return (
      <Card className="form-card" style={{ textAlign: "center", padding: "32px 20px" }}>
        <p style={{ margin: "0 0 12px", fontSize: 13, color: "var(--text-muted)" }}>
          Something went wrong loading this page.
        </p>
        <Button onClick={onRetry}>Retry</Button>
      </Card>
    );
  }
  return <>{children}</>;
}
