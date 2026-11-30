// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { ReportView } from "../components/ReportView";
import { VerdictBanner } from "../components/VerdictBanner";
import type { Report, SessionState } from "../lib/sessions";

afterEach(cleanup);

const dims = (
  c: number,
  s: number,
  t: number,
  f: number,
  quote = "the quote",
) => ({
  correctness: { score: c, reason: "correctness reason", quote },
  specificity: { score: s, reason: "specificity reason", quote },
  trade_offs: { score: t, reason: "trade-off reason", quote },
  failure_modes: { score: f, reason: "failure reason", quote },
});

const REPORT: Report = {
  status: "completed",
  overall: 62.5,
  topics: { api_design: 75.0, caching: 50.0 },
  dimensions: {
    correctness: 3,
    specificity: 2.5,
    trade_offs: 2,
    failure_modes: 2.5,
  },
  answers: [
    {
      position: 1,
      kind: "standard",
      topic: "api_design",
      question: "How does create_project check the limit?",
      answer: "It counts rows.",
      scores: dims(4, 3, 3, 2),
      flagged: false,
    },
    {
      position: 2,
      kind: "standard",
      topic: "caching",
      question: "Why is the cache cleared on write?",
      answer: "To keep it fresh.",
      scores: dims(2, 2, 1, 3),
      flagged: true,
    },
    {
      position: 3,
      kind: "bugfix",
      topic: "bugfix",
      question: "Some inputs get through. Fix the bug in the code below.",
      answer: "def ok(): ...",
      scores: dims(1, 1, 1, 1),
      flagged: false,
    },
  ],
  verdict: "waitlist",
  verdict_reason: "Waitlist: overall score 62% is between 55% and 75%.",
  bugfix: 25.0,
};

const SESSION = {
  id: "s1",
  project_id: "p1",
  project_name: "shop-api",
  role: "backend",
  level: "mid",
} as SessionState;

test.each([
  ["pass", "var(--band-high)", "Pass"],
  ["waitlist", "var(--status-progress)", "Waitlist"],
  ["fail", "var(--status-failed)", "Fail"],
] as const)(
  "the %s banner uses its colour and fills its pill",
  (verdict, colour, label) => {
    render(<VerdictBanner verdict={verdict} reason="Because." />);

    const banner = screen.getByRole("region", { name: "Predicted outcome" });
    expect(banner.style.getPropertyValue("--verdict")).toBe(colour);
    expect(within(banner).getByRole("heading", { name: label })).toBeTruthy();
    const current = within(banner).getAllByText(label, {
      selector: "[aria-current]",
    });
    expect(current).toHaveLength(1);
    expect(
      screen.getByText(
        "This is a prediction from one practice session, not a real hiring result.",
      ),
    ).toBeTruthy();
  },
);

test("the report's numbers come straight from the API data", () => {
  render(<ReportView report={REPORT} session={SESSION} />);

  const overall = screen.getByRole("group", { name: "Overall" });
  expect(within(overall).getByText("63%")).toBeTruthy();
  expect(within(overall).getByText("2.5 of 4 on average")).toBeTruthy();
  expect(
    within(screen.getByRole("group", { name: "Questions" })).getByText("3"),
  ).toBeTruthy();
  expect(
    within(screen.getByRole("group", { name: "Strongest topic" })).getByText(
      "API design",
    ),
  ).toBeTruthy();
  expect(
    within(screen.getByRole("group", { name: "Weakest topic" })).getByText(
      "Caching",
    ),
  ).toBeTruthy();

  const byTopic = screen.getByRole("region", { name: "By topic" });
  expect(within(byTopic).getByText("75%")).toBeTruthy();
  expect(within(byTopic).getByText("50%")).toBeTruthy();
  const byDimension = screen.getByRole("region", { name: "By dimension" });
  expect(within(byDimension).getByText("3.0 of 4")).toBeTruthy();
  expect(within(byDimension).getByText("2.0 of 4")).toBeTruthy();

  const answers = screen.getByRole("region", { name: "Answers" });
  expect(within(answers).getByText("Q1 · API design")).toBeTruthy();
  expect(within(answers).getByText("75%")).toBeTruthy(); // (4+3+3+2) / 16
  expect(within(answers).getByText("Q3 · Bug fixing")).toBeTruthy();
  expect(within(answers).getByText("25%")).toBeTruthy(); // the bug fix's own %
  expect(within(answers).getAllByText("Correctness 4")).toHaveLength(1);
  expect(within(answers).getByText(/Flagged/)).toBeTruthy();
});

test("an abandoned session shows the note and no verdict", () => {
  render(
    <ReportView
      report={{
        ...REPORT,
        status: "abandoned",
        verdict: null,
        verdict_reason: null,
      }}
      session={SESSION}
    />,
  );

  expect(
    screen.getByText(
      "This session was closed after 30 minutes without activity. Your answered questions are scored below.",
    ),
  ).toBeTruthy();
  expect(
    screen.queryByRole("region", { name: "Predicted outcome" }),
  ).toBeNull();
});
