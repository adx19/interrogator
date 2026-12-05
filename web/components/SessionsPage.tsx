"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import type { SessionSummary } from "../lib/sessions";
import { SessionList } from "./SessionList";
import { EmptyState, ErrorCard, PageBody, Skeleton } from "./States";
import { TopBar } from "./TopBar";

/** /interviews (every session) and /reports (completed ones). */
export function SessionsPage({ completedOnly }: { completedOnly: boolean }) {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    api
      .request<SessionSummary[]>("/sessions")
      .then((loaded) => {
        setSessions(loaded);
        setError(null);
      })
      .catch((caught: unknown) =>
        setError(
          caught instanceof ApiError
            ? caught.message
            : "Something went wrong. Try again later.",
        ),
      );
  }, [attempt]);

  const shown = sessions?.filter(
    (s) => !completedOnly || s.status === "completed",
  );
  const start = (
    <Link href="/projects" className="btn-primary">
      Start interview
    </Link>
  );

  let body;
  if (error)
    body = (
      <ErrorCard message={error} onRetry={() => setAttempt((n) => n + 1)} />
    );
  else if (!shown) body = <Skeleton />;
  else if (shown.length === 0)
    body = completedOnly ? (
      <EmptyState
        title="No reports yet"
        help="A report appears here when you finish an interview."
        action={start}
      />
    ) : (
      <EmptyState
        title="No interviews yet"
        help="Pick a ready project, then a role and a level, to start one."
        action={start}
      />
    );
  else
    body = (
      <PageBody>
        <SessionList sessions={shown} />
      </PageBody>
    );

  return (
    <>
      <TopBar title={completedOnly ? "Reports" : "Interviews"}>{start}</TopBar>
      {body}
    </>
  );
}
