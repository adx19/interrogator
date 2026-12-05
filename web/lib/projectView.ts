// Small display helpers shared by the project screens.
import type { IconStatus } from "../components/StatusIcon";
import type { Project, ProjectStatus } from "./pipeline";
import type { SessionSummary, Verdict } from "./sessions";

export const PROCESSING: ProjectStatus[] = [
  "queued",
  "fetching",
  "parsing",
  "embedding",
];

export function projectIcon(status: ProjectStatus): IconStatus {
  if (status === "ready") return "ready";
  if (status === "failed") return "failed";
  if (status === "queued") return "waiting";
  return "progress";
}

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  queued: "Queued",
  fetching: "Processing",
  parsing: "Processing",
  embedding: "Processing",
  ready: "Ready",
  failed: "Failed",
};

/** Score band colour: 0 to 49% red, 50 to 74% orange, 75% and up green. */
/** The newest finished (not abandoned, not running) interview of each project, by project id. */
export function lastResults(
  sessions: SessionSummary[],
): Map<string, { verdict: Verdict; overall: number }> {
  const newest = new Map<
    string,
    { at: number; verdict: Verdict; overall: number }
  >();
  for (const s of sessions) {
    if (s.status !== "completed" || s.verdict === null || s.overall === null)
      continue;
    const at = new Date(s.created_at).getTime();
    const current = newest.get(s.project_id);
    if (!current || at > current.at)
      newest.set(s.project_id, { at, verdict: s.verdict, overall: s.overall });
  }
  return new Map(
    [...newest].map(([id, { verdict, overall }]) => [id, { verdict, overall }]),
  );
}

export function bandColour(percent: number): string {
  if (percent >= 75) return "var(--band-high)";
  if (percent >= 50) return "var(--band-mid)";
  return "var(--band-low)";
}

const DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

export function shortDate(iso: string): string {
  return DAY.format(new Date(iso));
}

export function sourceLabel(project: Project): string {
  return project.source_type === "github" ? "GitHub" : "Zip";
}
