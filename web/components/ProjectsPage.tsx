"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import type { Project } from "../lib/pipeline";
import {
  PROCESSING,
  bandColour,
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
      <div className="flex flex-col gap-6 p-5">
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
                <ul className="card divide-y divide-border">
                  {rows.map((project) => (
                    <li key={project.id}>
                      <button
                        type="button"
                        onClick={() => setSelected(project.id)}
                        aria-pressed={selected === project.id}
                        className="flex min-h-12 w-full flex-wrap items-center gap-3 px-4 py-2 text-left hover:bg-raised aria-pressed:bg-raised"
                      >
                        <StatusIcon status={projectIcon(project.status)} />
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {project.name}
                        </span>
                        <span className="tag">{sourceLabel(project)}</span>
                        {typeof project.last_score === "number" && (
                          <span
                            className="tag"
                            style={{
                              color: bandColour(project.last_score),
                              borderColor: "currentColor",
                            }}
                          >
                            {Math.round(project.last_score)}%
                          </span>
                        )}
                        <span className="w-14 text-right text-sm text-muted">
                          {shortDate(project.created_at)}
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
          onCreated={(project) => router.push(`/projects/${project.id}`)}
        />
      )}
    </div>
  );
}
