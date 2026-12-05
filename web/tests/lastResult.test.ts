import { describe, expect, test } from "vitest";

import { lastResults } from "../lib/projectView";
import type { SessionSummary } from "../lib/sessions";

function session(over: Partial<SessionSummary>): SessionSummary {
  return {
    id: "s",
    project_id: "p1",
    project_name: "shop",
    role: "backend",
    level: "mid",
    status: "completed",
    created_at: "2026-12-01T10:00:00+00:00",
    overall: 70,
    verdict: "waitlist",
    ...over,
  };
}

describe("lastResults", () => {
  test("is the newest finished interview of each project", () => {
    const results = lastResults([
      session({
        id: "old",
        created_at: "2026-11-01T10:00:00+00:00",
        overall: 40,
        verdict: "fail",
      }),
      session({
        id: "new",
        created_at: "2026-12-03T10:00:00+00:00",
        overall: 81,
        verdict: "pass",
      }),
      session({
        id: "other",
        project_id: "p2",
        overall: 55,
        verdict: "waitlist",
      }),
    ]);

    expect(results.get("p1")).toEqual({ verdict: "pass", overall: 81 });
    expect(results.get("p2")).toEqual({ verdict: "waitlist", overall: 55 });
  });

  test("an abandoned or running session is not a result", () => {
    const results = lastResults([
      session({ status: "abandoned", verdict: null, overall: 30 }),
      session({ status: "active", verdict: null, overall: null }),
    ]);

    expect(results.size).toBe(0);
  });

  test("an abandoned session after a finished one does not hide it", () => {
    const results = lastResults([
      session({
        id: "done",
        created_at: "2026-12-01T10:00:00+00:00",
        overall: 62,
        verdict: "waitlist",
      }),
      session({
        id: "left",
        status: "abandoned",
        verdict: null,
        overall: 20,
        created_at: "2026-12-05T10:00:00+00:00",
      }),
    ]);

    expect(results.get("p1")).toEqual({ verdict: "waitlist", overall: 62 });
  });

  test("a completed session with no score yet is skipped, not shown as 0%", () => {
    expect(lastResults([session({ overall: null })]).size).toBe(0);
  });

  test("no sessions, no results", () => {
    expect(lastResults([]).size).toBe(0);
  });
});
