"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { api } from "../lib/api";

import type { Project } from "../lib/pipeline";
import { STATUS_LABEL } from "../lib/projectView";
import type { SessionSummary } from "../lib/sessions";
import { SessionList } from "./SessionList";

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

/** The right-side detail panel for one project. */
export function ProjectDetail({
  project,
  onClose,
}: {
  project: Project;
  onClose: () => void;
}) {
  const ready = project.status === "ready";
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  useEffect(() => {
    api
      .request<SessionSummary[]>(`/sessions?project_id=${project.id}`)
      .then(setSessions)
      .catch(() => setSessions([])); // the panel still works without its sessions
  }, [project.id]);
  const status =
    ready && project.commit_sha
      ? `Ready · built from commit ${project.commit_sha.slice(0, 7)}`
      : STATUS_LABEL[project.status];
  return (
    <aside
      aria-label={`${project.name} details`}
      className="flex flex-col gap-5 border-border bg-surface p-5 lg:sticky lg:top-0 lg:h-dvh lg:w-96 lg:shrink-0 lg:border-l"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-md font-semibold">{project.name}</h2>
          <p className="text-sm text-muted">{status}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="btn-icon"
          aria-label="Close details"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="m4 4 8 8m0-8-8 8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">Source</dt>
        <dd className="min-w-0 truncate font-mono">
          {project.source_type === "github" ? project.source_url : "Zip upload"}
        </dd>
        <dt className="text-muted">Size</dt>
        <dd>
          {plural(project.chunks ?? 0, "chunk")},{" "}
          {plural(project.files_kept, "file")}
        </dd>
        <dt className="text-muted">Redacted</dt>
        <dd>
          {plural(project.secrets_redacted, "key")},{" "}
          {plural(project.secret_files_skipped, "secret file")} skipped
        </dd>
      </dl>

      <div className="flex flex-wrap gap-2">
        {ready ? (
          <Link
            href={`/interviews/new?project=${project.id}`}
            className="btn-primary"
          >
            Start interview
          </Link>
        ) : (
          <button type="button" className="btn-primary" disabled>
            Start interview
          </button>
        )}
        <Link href={`/projects/${project.id}`} className="btn-secondary">
          View ingestion
        </Link>
      </div>

      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold">Sessions</h3>
        {sessions === null ? (
          <p className="text-sm text-muted">Loading sessions</p>
        ) : sessions.length ? (
          <SessionList sessions={sessions} showProject={false} />
        ) : (
          <p className="text-sm text-muted">No sessions yet.</p>
        )}
      </section>
    </aside>
  );
}
