// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { SessionList } from "../components/SessionList";
import type { SessionSummary } from "../lib/sessions";

afterEach(cleanup);

function row(over: Partial<SessionSummary>): SessionSummary {
  return {
    id: "s1",
    project_id: "p1",
    project_name: "shop-api",
    role: "backend",
    level: "mid",
    status: "completed",
    created_at: "2026-12-01T10:00:00+00:00",
    overall: 78.1,
    verdict: "pass",
    ...over,
  };
}

test("a finished session shows its score and verdict and opens the report", () => {
  render(<SessionList sessions={[row({})]} />);

  const link = screen.getByRole("link");
  expect(link.getAttribute("href")).toBe("/interviews/s1/report");
  expect(within(link).getByText("78%")).toBeTruthy();
  expect(within(link).getByText("Pass")).toBeTruthy();
  expect(within(link).getByText("Completed")).toBeTruthy();
});

test("an abandoned session says so, has no verdict, and opens its report", () => {
  render(
    <SessionList
      sessions={[
        row({ id: "s2", status: "abandoned", verdict: null, overall: 40 }),
      ]}
    />,
  );

  const link = screen.getByRole("link");
  expect(link.getAttribute("href")).toBe("/interviews/s2/report");
  expect(within(link).getByText("Abandoned")).toBeTruthy();
  expect(within(link).queryByText(/Pass|Waitlist|Fail/)).toBeNull();
});

test("a running session opens the interview and has no score yet", () => {
  render(
    <SessionList
      sessions={[
        row({ id: "s3", status: "active", verdict: null, overall: null }),
      ]}
    />,
  );

  const link = screen.getByRole("link");
  expect(link.getAttribute("href")).toBe("/interviews/s3");
  expect(within(link).getByText("In progress")).toBeTruthy();
  expect(within(link).queryByText(/%/)).toBeNull();
});

test("a session with no bug fix still lists normally", () => {
  // The API sends the score of the topic answers only, so a missing bug fix changes nothing here.
  render(
    <SessionList
      sessions={[row({ id: "s4", verdict: "waitlist", overall: 66 })]}
    />,
  );

  expect(screen.getByText("66%")).toBeTruthy();
  expect(screen.getByText("Waitlist")).toBeTruthy();
});
