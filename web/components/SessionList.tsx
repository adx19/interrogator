import Link from "next/link";

import { bandColour, shortDate } from "../lib/projectView";
import {
  type SessionSummary,
  VERDICT_COLOUR,
  VERDICT_LABEL,
  roleLevel,
} from "../lib/sessions";
import { type IconStatus, StatusIcon } from "./StatusIcon";

const STATUS: Record<
  SessionSummary["status"],
  { icon: IconStatus; label: string }
> = {
  active: { icon: "progress", label: "In progress" },
  completed: { icon: "ready", label: "Completed" },
  abandoned: { icon: "waiting", label: "Abandoned" },
};

export const sessionHref = (session: SessionSummary) =>
  session.status === "active"
    ? `/interviews/${session.id}`
    : `/interviews/${session.id}/report`;

/** Rows open the interview (active) or the report (completed or abandoned). */
export function SessionList({
  sessions,
  showProject = true,
}: {
  sessions: SessionSummary[];
  showProject?: boolean;
}) {
  return (
    <ul className="card divide-y divide-border">
      {sessions.map((session) => (
        <li key={session.id}>
          <Link
            href={sessionHref(session)}
            className="flex min-h-12 flex-wrap items-center gap-3 px-4 py-2 hover:bg-raised"
          >
            <StatusIcon status={STATUS[session.status].icon} />
            <span className="min-w-0 flex-1">
              {showProject && (
                <span className="block truncate font-medium">
                  {session.project_name}
                </span>
              )}
              <span className="text-sm text-muted">
                {roleLevel(session.role, session.level)}
              </span>
            </span>
            <span className="tag">{STATUS[session.status].label}</span>
            {session.overall !== null && (
              <span
                className="font-mono text-sm"
                style={{ color: bandColour(session.overall) }}
              >
                {Math.round(session.overall)}%
              </span>
            )}
            {session.verdict && (
              <span
                className="text-sm font-semibold"
                style={{ color: VERDICT_COLOUR[session.verdict] }}
              >
                {VERDICT_LABEL[session.verdict]}
              </span>
            )}
            <span className="w-14 text-right text-sm text-muted">
              {shortDate(session.created_at)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
