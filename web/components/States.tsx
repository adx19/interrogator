// Shared page parts: the page container, and the empty, loading and error states.

import type { ReactNode } from "react";

/** The one container every page body sits in, so it lines up with the title bar above it. */
export const PAGE = "mx-auto w-full max-w-[1120px] px-5 md:px-10";

export function PageBody({ children }: { children: ReactNode }) {
  return <div className={`${PAGE} flex flex-col gap-5 pb-10`}>{children}</div>;
}

export function EmptyState({
  title,
  help,
  action,
}: {
  title: string;
  help: string;
  action?: ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-3 px-4 py-16 text-center">
      <h2 className="text-md font-semibold">{title}</h2>
      <p className="text-muted">{help}</p>
      {action}
    </div>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div
      role="status"
      aria-label="Loading"
      className={`${PAGE} flex flex-col gap-2`}
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-11 animate-pulse rounded-control bg-raised" />
      ))}
    </div>
  );
}

export function ErrorCard({
  message,
  onRetry,
  inline = false,
}: {
  message: string;
  onRetry?: () => void;
  /** Already inside a page container: no container of its own. */
  inline?: boolean;
}) {
  const card = (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-card border border-failed/60 bg-surface p-4"
    >
      <p className="flex-1">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-secondary">
          Try again
        </button>
      )}
    </div>
  );
  return inline ? card : <div className={PAGE}>{card}</div>;
}
