// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const usage = {
  sessions_today: 0,
  sessions_limit: 2,
  llm_calls_today: 0,
  llm_calls_limit: 400,
  projects_today: 0,
  projects_today_limit: 5,
  projects_kept: 0,
  projects_kept_limit: 5,
  reset_at: "2026-12-01T08:00:00+00:00",
};
let current = usage;

vi.mock("../lib/api", () => ({
  api: {
    request: async (path: string) => (path === "/usage" ? current : []),
  },
}));
vi.mock("../components/TopBar", () => ({ TopBar: () => null }));

import { UsagePage } from "../components/UsagePage";

beforeEach(() => {
  current = usage;
});
afterEach(cleanup);

test("a fresh user sees every limit unused", async () => {
  render(<UsagePage />);
  await waitFor(() => screen.getByText("Interviews left today: 2 of 2"));
  screen.getByText("New projects left today: 5 of 5");
  screen.getByText("Project places left: 5 of 5");
  screen.getByText("Shared AI calls left today: 400 of 400");
});

test("a user at every limit sees zero left", async () => {
  current = {
    ...usage,
    sessions_today: 2,
    llm_calls_today: 400,
    projects_today: 5,
    projects_kept: 5,
  };
  render(<UsagePage />);
  await waitFor(() => screen.getByText("Interviews left today: 0 of 2"));
  screen.getByText("New projects left today: 0 of 5");
  screen.getByText("Project places left: 0 of 5");
  screen.getByText("Shared AI calls left today: 0 of 400");
});

test("counts above a limit never show a negative number", async () => {
  current = { ...usage, sessions_today: 3 };
  render(<UsagePage />);
  await waitFor(() => screen.getByText("Interviews left today: 0 of 2"));
});

test("the reset time is shown in the browser's time zone", async () => {
  render(<UsagePage />);
  await waitFor(() => screen.getByText(/^Resets /));
  expect(
    screen.getByText(/^Resets \d{1,2}:\d{2} (am|pm) on \d{1,2} \w{3}$/),
  ).toBeTruthy();
});
