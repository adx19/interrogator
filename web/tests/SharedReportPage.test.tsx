// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const fetcher = vi.fn();
const TOKEN = "T".repeat(43);

import { SharedReportPage } from "../components/SharedReportPage";

const dim = (score: number) => ({ score, reason: "a reason" });
const SHARED = {
  role: "backend",
  level: "mid",
  date: "2026-12-07",
  verdict: "waitlist",
  verdict_reason: "Waitlist: overall score 62% is between 55% and 75%.",
  to_pass: null,
  overall: 62.5,
  topics: { caching: 50 },
  dimensions: {
    correctness: 3,
    specificity: 2,
    trade_offs: 2,
    failure_modes: 2,
  },
  bugfix: null,
  answers: [
    {
      position: 1,
      kind: "standard",
      topic: "caching",
      question: "Why is the cache cleared on write?",
      answer: "To keep it fresh.",
      scores: {
        correctness: dim(3),
        specificity: dim(2),
        trade_offs: dim(2),
        failure_modes: dim(2),
      },
      flagged: false,
    },
  ],
};

beforeEach(() => {
  window.location.hash = `#${TOKEN}`;
  fetcher.mockReset();
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("shows the report, says it is a shared practice report and offers no account actions", async () => {
  fetcher.mockResolvedValue(
    new Response(JSON.stringify(SHARED), { status: 200 }),
  );
  render(<SharedReportPage />);

  await screen.findByText("Waitlist");
  screen.getByText(/shared practice report/i);
  screen.getByText("Why is the cache cleared on write?");
  expect(screen.queryByText("Practise weak topics")).toBeNull();
  const [url, init] = fetcher.mock.calls[0];
  // The token travels in a header, never in the URL, and no account token goes along.
  expect(String(url)).toMatch(/\/shared$/);
  expect(String(url)).not.toContain(TOKEN);
  const headers = new Headers(init.headers);
  expect(headers.get("X-Share-Token")).toBe(TOKEN);
  expect(headers.get("Authorization")).toBeNull();
});

test("a link with no token after the # says so without calling the server", async () => {
  window.location.hash = "";
  render(<SharedReportPage />);

  await screen.findByText("This link does not exist or was turned off.");
  expect(fetcher).not.toHaveBeenCalled();
});

test("an unknown or turned off link gets one plain message", async () => {
  fetcher.mockResolvedValue(
    new Response(
      JSON.stringify({
        code: "not_found",
        message: "This link does not exist or was turned off.",
      }),
      { status: 404 },
    ),
  );
  render(<SharedReportPage />);

  await screen.findByText("This link does not exist or was turned off.");
});
