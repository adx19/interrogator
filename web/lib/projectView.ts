// Small display helpers shared by the project screens.
import type { IconStatus } from "../components/StatusIcon";
import type { Project, ProjectStatus } from "./pipeline";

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
