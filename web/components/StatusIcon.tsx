// Inline SVG status icons: ready = filled indigo circle with a check; in progress = amber
// half-filled circle; failed = red circle with a cross; queued or waiting = dashed grey ring.

export type IconStatus = "ready" | "progress" | "failed" | "waiting";

const LABELS: Record<IconStatus, string> = {
  ready: "Ready",
  progress: "In progress",
  failed: "Failed",
  waiting: "Waiting",
};

export function StatusIcon({
  status,
  size = 16,
}: {
  status: IconStatus;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      role="img"
      aria-label={LABELS[status]}
      className="shrink-0"
    >
      {status === "ready" && (
        <>
          <circle cx="8" cy="8" r="7" fill="var(--status-ready)" />
          <path
            d="M4.8 8.2 7 10.3l4.2-4.6"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {status === "progress" && (
        <>
          <circle
            cx="8"
            cy="8"
            r="6.25"
            fill="none"
            stroke="var(--status-progress)"
            strokeWidth="1.5"
          />
          <path d="M8 3.5a4.5 4.5 0 0 1 0 9z" fill="var(--status-progress)" />
        </>
      )}
      {status === "failed" && (
        <>
          <circle cx="8" cy="8" r="7" fill="var(--status-failed)" />
          <path
            d="m5.5 5.5 5 5m0-5-5 5"
            stroke="#ffffff"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </>
      )}
      {status === "waiting" && (
        <circle
          cx="8"
          cy="8"
          r="6.25"
          fill="none"
          stroke="var(--status-queued)"
          strokeWidth="1.5"
          strokeDasharray="2.6 2"
        />
      )}
    </svg>
  );
}
