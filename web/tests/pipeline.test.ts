import { describe, expect, test } from "vitest";

import { type Project, isWaitingForWorker, pipeline } from "../lib/pipeline";

const base: Project = {
  id: "p1",
  name: "demo",
  source_type: "github",
  source_url: "https://github.com/octo/hello",
  commit_sha: null,
  status: "queued",
  error: null,
  files_kept: 0,
  files_skipped: 0,
  secret_files_skipped: 0,
  secrets_redacted: 0,
  created_at: "2026-11-30T10:00:00+00:00",
};

const states = (project: Project) =>
  pipeline(project).map((step) => step.state);

describe("pipeline", () => {
  test("names the six steps in order", () => {
    expect(pipeline(base).map((step) => step.name)).toEqual([
      "Fetch",
      "Extract and filter",
      "Remove secrets",
      "Parse and chunk",
      "Embed",
      "Ready",
    ]);
  });

  test.each([
    [
      "queued",
      ["waiting", "waiting", "waiting", "waiting", "waiting", "waiting"],
    ],
    [
      "fetching",
      ["active", "waiting", "waiting", "waiting", "waiting", "waiting"],
    ],
    ["parsing", ["done", "done", "done", "active", "waiting", "waiting"]],
    ["embedding", ["done", "done", "done", "done", "active", "waiting"]],
    ["ready", ["done", "done", "done", "done", "done", "done"]],
  ] as const)("%s", (status, expected) => {
    expect(states({ ...base, status })).toEqual(expected);
  });

  test("details come from the project's data once a step is done", () => {
    const steps = pipeline({
      ...base,
      status: "ready",
      commit_sha: "0123456789abcdef0123456789abcdef01234567",
      files_kept: 54,
      files_skipped: 7,
      secret_files_skipped: 1,
      secrets_redacted: 3,
    });

    expect(steps.map((step) => step.detail)).toEqual([
      "GitHub, commit 0123456",
      "54 files kept, 7 skipped",
      "3 keys redacted, 1 secret file skipped",
      "Functions, classes and README sections",
      "Search index for interview topics",
      "Ready for interviews",
    ]);
    expect(pipeline({ ...base, status: "queued" })[1].detail).toBe("");
  });

  test("a zip project says so", () => {
    expect(
      pipeline({
        ...base,
        source_type: "zip",
        source_url: null,
        status: "parsing",
      })[0].detail,
    ).toBe("Zip upload");
  });

  test("a failure marks the first step that did not finish", () => {
    expect(states({ ...base, status: "failed" })).toEqual([
      "failed",
      "waiting",
      "waiting",
      "waiting",
      "waiting",
      "waiting",
    ]);
    expect(
      states({ ...base, status: "failed", commit_sha: "abc", files_kept: 3 }),
    ).toEqual(["done", "done", "done", "failed", "waiting", "waiting"]);
  });
});

describe("worker offline", () => {
  const created = "2026-11-30T10:00:00+00:00";

  test("queued for over 2 minutes", () => {
    const project = { ...base, created_at: created };
    expect(isWaitingForWorker(project, new Date("2026-11-30T10:02:01Z"))).toBe(
      true,
    );
    expect(isWaitingForWorker(project, new Date("2026-11-30T10:01:59Z"))).toBe(
      false,
    );
    expect(
      isWaitingForWorker(
        { ...project, status: "fetching" },
        new Date("2026-11-30T10:30:00Z"),
      ),
    ).toBe(false);
  });
});
