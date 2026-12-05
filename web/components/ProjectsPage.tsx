"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import type { Project } from "../lib/pipeline";
import {
  VERDICT_COLOUR,
  VERDICT_LABEL,
  type SessionSummary,
} from "../lib/sessions";
import {
  PROCESSING,
  lastResults,
  projectIcon,
  shortDate,
  sourceLabel,
} from "../lib/projectView";
import { NewProjectSheet, type SheetStart } from "./NewProjectSheet";
import { ProjectDetail } from "./ProjectDetail";
import { EmptyState, ErrorCard, Skeleton } from "./States";
import { StatusIcon } from "./StatusIcon";
import { TopBar } from "./TopBar";

type Filter = "all" | "ready" | "processing";

const GROUPS: {
  title: string;
  match: (p: Project) => boolean;
  filters: Filter[];
}[] = [
  {
    title: "Processing",
    match: (p) => PROCESSING.includes(p.status),
    filters: ["all", "processing"],
  },
  {
    title: "Ready",
    match: (p) => p.status === "ready",
    filters: ["all", "ready"],
  },
  { title: "Failed", match: (p) => p.status === "failed", filters: ["all"] },
];

function NewButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="btn-primary">
      + New project
    </button>
  );
}

export function ProjectsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<string | null>(null);
  // "Try again" on a failed project opens the sheet with its details (?new=github|zip).
  const requested = params.get("new");
  const [sheet, setSheet] = useState<SheetStart | null>(
    requested === "github" || requested === "zip"
      ? {
          mode: requested,
          url: params.get("url") ?? "",
          name: params.get("name") ?? "",
        }
      : null,
  );

  const load = useCallback(() => {
    api
      .request<Project[]>("/projects")
      .then((loaded) => {
        setProjects(loaded);
        setError(null);
      })
      .catch((caught: unknown) =>
        setError(
          caught instanceof ApiError
            ? caught.message
            : "Something went wrong. Try again later.",
        ),
      );
  }, []);

  useEffect(load, [load]);

  // The last result on each card. Optional: a failure here just leaves the cards without one.
  useEffect(() => {
    api
      .request<SessionSummary[]>("/sessions")
      .then(setSessions)
      .catch(() => setSessions([]));
  }, []);
  const results = useMemo(() => lastResults(sessions), [sessions]);

  const current = useMemo(
    () => projects?.find((project) => project.id === selected) ?? null,
    [projects, selected],
  );
  const openSheet = () => setSheet({});

  let body;
  if (error) body = <ErrorCard message={error} onRetry={load} />;
  else if (!projects) body = <Skeleton />;
  else if (projects.length === 0)
    body = (
      <EmptyState
        title="No projects yet"
        help="Add a public GitHub repository or upload a zip, and the interviewer asks about your own code."
        action={<NewButton onClick={openSheet} />}
      />
    );
  else
    body = (
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-5 pb-10 md:px-10">
        {GROUPS.filter((group) => group.filters.includes(filter)).map(
          (group) => {
            const rows = projects.filter(group.match);
            if (rows.length === 0) return null;
            return (
              <section
                key={group.title}
                aria-labelledby={`group-${group.title}`}
              >
                <h2
                  id={`group-${group.title}`}
                  className="mb-2 text-sm font-semibold text-muted"
                >
                  {group.title}{" "}
                  <span className="font-normal">{rows.length}</span>
                </h2>
                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {rows.map((project) => (
                    <li key={project.id}>
                      <button
                        type="button"
                        onClick={() => setSelected(project.id)}
                        aria-pressed={selected === project.id}
                        className="card flex h-full w-full flex-col gap-2.5 p-5 text-left hover:border-muted aria-pressed:border-accent"
                      >
                        <span className="flex items-center gap-2.5">
                          <StatusIcon status={projectIcon(project.status)} />
                          <span className="min-w-0 flex-1 truncate font-heading text-lg font-semibold">
                            {project.name}
                          </span>
                        </span>
                        <span className="text-sm text-muted">
                          {sourceLabel(project)}
                          {project.chunks
                            ? ` · ${project.chunks} code sections`
                            : ""}
                        </span>
                        <span className="mt-auto flex items-center justify-between gap-2 text-sm">
                          {results.get(project.id) ? (
                            <span
                              style={{
                                color:
                                  VERDICT_COLOUR[
                                    results.get(project.id)!.verdict
                                  ],
                              }}
                            >
                              Last:{" "}
                              {VERDICT_LABEL[results.get(project.id)!.verdict]},{" "}
                              {Math.round(results.get(project.id)!.overall)}%
                            </span>
                          ) : (
                            <span />
                          )}
                          <span className="text-muted">
                            {shortDate(project.created_at)}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          },
        )}
      </div>
    );

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <div className="min-w-0 flex-1">
        <TopBar title="Projects">
          <div
            role="group"
            aria-label="Filter"
            className="flex flex-wrap gap-2"
          >
            {(
              [
                ["all", "All"],
                ["ready", "Ready"],
                ["processing", "Processing"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className="chip"
              >
                {label}
              </button>
            ))}
          </div>
          <NewButton onClick={openSheet} />
        </TopBar>
        {body}
      </div>
      {current && (
        <ProjectDetail project={current} onClose={() => setSelected(null)} />
      )}
      {sheet && (
        <NewProjectSheet
          open
          start={sheet}
          onClose={() => {
            setSheet(null);
            if (requested) router.replace("/projects");
          }}
          onCreated={(project) => {
            setSheet(null); // close the dialog first, or it blocks the next page
            router.push(`/projects/${project.id}`);
          }}
        />
      )}
    </div>
  );
}
