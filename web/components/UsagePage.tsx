"use client";

import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError, formatLocal } from "../lib/apiClient";
import type { SessionSummary } from "../lib/sessions";
import { SessionList } from "./SessionList";
import { EmptyState, ErrorCard, PageBody, Skeleton } from "./States";
import { TopBar } from "./TopBar";

type Usage = {
  sessions_today: number;
  sessions_limit: number;
  llm_calls_today: number;
  llm_calls_limit: number;
  projects_today: number;
  projects_today_limit: number;
  projects_kept: number;
  projects_kept_limit: number;
  reset_at: string;
};

function Meter({
  label,
  value,
  max,
  colour,
}: {
  label: string;
  value: number;
  max: number;
  colour: string;
}) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="h-2 overflow-hidden rounded-full bg-raised"
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.min(100, (value / max) * 100)}%`,
          background: colour,
        }}
      />
    </div>
  );
}

export function UsagePage() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.request<Usage>("/usage"),
      api.request<SessionSummary[]>("/sessions"),
    ])
      .then(([loadedUsage, loadedSessions]) => {
        setUsage(loadedUsage);
        setSessions(loadedSessions);
      })
      .catch((caught: unknown) =>
        setError(
          caught instanceof ApiError
            ? caught.message
            : "Something went wrong. Try again later.",
        ),
      );
  }, []);

  if (error)
    return (
      <>
        <TopBar title="Usage" />
        <ErrorCard message={error} />
      </>
    );
  if (!usage || !sessions)
    return (
      <>
        <TopBar title="Usage" />
        <Skeleton />
      </>
    );

  const cards = [
    {
      label: "Interviews left today",
      meter: "Interviews used today",
      used: usage.sessions_today,
      limit: usage.sessions_limit,
      colour: "var(--accent)",
      note: "Your own daily limit.",
    },
    {
      label: "New projects left today",
      meter: "New projects added today",
      used: usage.projects_today,
      limit: usage.projects_today_limit,
      colour: "var(--accent)",
      note: "Deleting a project does not give back today's slot.",
    },
    {
      label: "Project places left",
      meter: "Projects kept",
      used: usage.projects_kept,
      limit: usage.projects_kept_limit,
      colour: "var(--accent)",
      note: "Delete a project to free a place. This one does not reset.",
    },
    {
      label: "Shared AI calls left today",
      meter: "Shared AI calls used today",
      used: usage.llm_calls_today,
      limit: usage.llm_calls_limit,
      colour: "var(--status-progress)",
      note: "Shared by all users: the free AI quota.",
    },
  ];

  return (
    <>
      <TopBar title="Usage" />
      <PageBody>
        <div className="grid gap-3 md:grid-cols-2">
          {cards.map((card) => (
            <div key={card.label} className="card flex flex-col gap-3 p-4">
              <p className="font-semibold">
                {card.label}: {Math.max(0, card.limit - card.used)} of{" "}
                {card.limit}
              </p>
              <Meter
                label={card.meter}
                value={Math.min(card.used, card.limit)}
                max={card.limit}
                colour={card.colour}
              />
              <p className="text-sm text-muted">{card.note}</p>
            </div>
          ))}
        </div>
        <div className="card flex flex-col gap-1 p-4">
          <p className="font-semibold">Resets {formatLocal(usage.reset_at)}</p>
          <p className="text-sm text-muted">
            Midnight Pacific time, shown in your time zone. Interviews, new
            projects and shared AI calls all reset then.
          </p>
        </div>
        <section aria-labelledby="recent" className="flex flex-col gap-2">
          <h2 id="recent" className="font-semibold">
            Your recent sessions
          </h2>
          {sessions.length ? (
            <SessionList sessions={sessions.slice(0, 10)} />
          ) : (
            <EmptyState
              title="No sessions yet"
              help="Your interviews appear here once you start one."
            />
          )}
        </section>
      </PageBody>
    </>
  );
}
