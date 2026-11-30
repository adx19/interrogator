// The ingestion steps shown on the project status page, from the project's own data.

export type ProjectStatus =
  "queued" | "fetching" | "parsing" | "embedding" | "ready" | "failed";

export type Project = {
  id: string;
  name: string;
  source_type: "github" | "zip";
  source_url: string | null;
  commit_sha: string | null;
  status: ProjectStatus;
  error: string | null;
  files_kept: number;
  files_skipped: number;
  secret_files_skipped: number;
  secrets_redacted: number;
  created_at: string;
  chunks?: number;
  last_score?: number | null; // percent, once interviews exist (B17)
};

export type StepState = "done" | "active" | "waiting" | "failed";

export type Step = { name: string; detail: string; state: StepState };

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

// Each step with the status stage it belongs to: fetch, filter and redaction all run while
// the project is "fetching"; the worker moves to "parsing" once they are done.
const STEPS: { name: string; stage: number; detail: (p: Project) => string }[] =
  [
    {
      name: "Fetch",
      stage: 1,
      detail: (p) =>
        p.source_type === "zip"
          ? "Zip upload"
          : p.commit_sha
            ? `GitHub, commit ${p.commit_sha.slice(0, 7)}`
            : "GitHub",
    },
    {
      name: "Extract and filter",
      stage: 1,
      detail: (p) =>
        `${plural(p.files_kept, "file")} kept, ${p.files_skipped} skipped`,
    },
    {
      name: "Remove secrets",
      stage: 1,
      detail: (p) =>
        `${plural(p.secrets_redacted, "key")} redacted, ${plural(p.secret_files_skipped, "secret file")} skipped`,
    },
    {
      name: "Parse and chunk",
      stage: 2,
      detail: () => "Functions, classes and README sections",
    },
    {
      name: "Embed",
      stage: 3,
      detail: () => "Search index for interview topics",
    },
    { name: "Ready", stage: 4, detail: () => "Ready for interviews" },
  ];

const STAGE: Record<ProjectStatus, number> = {
  queued: 0,
  fetching: 1,
  parsing: 2,
  embedding: 3,
  ready: 5,
  failed: -1,
};

/** How far a failed project got: file counts mean fetch, filter and redaction finished. */
function failedStage(p: Project): number {
  return p.files_kept + p.files_skipped > 0 ? 2 : 1;
}

export function pipeline(project: Project): Step[] {
  const failed = project.status === "failed";
  const stage = failed ? failedStage(project) : STAGE[project.status];
  let marked = false;
  return STEPS.map((step, index) => {
    let state: StepState = "waiting";
    if (step.stage < stage || (!failed && project.status === "ready"))
      state = "done";
    else if (!marked && project.status !== "queued" && step.stage === stage) {
      state = failed ? "failed" : "active";
      marked = true;
    }
    const known = state === "done" || (state === "active" && index === 0);
    return {
      name: step.name,
      detail: known ? step.detail(project) : "",
      state,
    };
  });
}

/** Still queued after 2 minutes: the worker on the developer's PC is probably off. */
export function isWaitingForWorker(project: Project, now: Date): boolean {
  const waited = now.getTime() - new Date(project.created_at).getTime();
  return project.status === "queued" && waited > 2 * 60_000;
}
