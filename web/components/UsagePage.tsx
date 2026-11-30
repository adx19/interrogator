"use client";

import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError, formatIst } from "../lib/apiClient";
import type { SessionSummary } from "../lib/sessions";
import { SessionList } from "./SessionList";
import { EmptyState, ErrorCard, Skeleton } from "./States";
import { TopBar } from "./TopBar";

type Usage = {
  sessions_today: number;
  sessions_limit: number;
  llm_calls_today: number;
  llm_calls_limit: number;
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

  return (
    <>
      <TopBar title="Usage" />
      <div className="flex max-w-4xl flex-col gap-6 p-5">
        <div className="grid gap-3 md:grid-cols-3">
          <div className="card flex flex-col gap-3 p-4">
            <p className="font-semibold">
              Your sessions today: {usage.sessions_today} of{" "}
              {usage.sessions_limit}
            </p>
            <Meter
              label="Your sessions today"
              value={usage.sessions_today}
              max={usage.sessions_limit}
              colour="var(--accent)"
            />
          </div>
          <div className="card flex flex-col gap-3 p-4">
            <p className="font-semibold">
              All users, AI calls today: {usage.llm_calls_today} of{" "}
              {usage.llm_calls_limit}
            </p>
            <Meter
              label="AI calls today, all users"
              value={usage.llm_calls_today}
              max={usage.llm_calls_limit}
              colour="var(--status-progress)"
            />
          </div>
          <div className="card flex flex-col gap-1 p-4">
            <p className="font-semibold">Resets {formatIst(usage.reset_at)}</p>
            <p className="text-sm text-muted">
              Midnight Pacific, when the free AI quota renews
            </p>
          </div>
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
      </div>
    </>
  );
}
