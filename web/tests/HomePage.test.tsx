// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const replace = vi.fn();
let session: object | null = null;

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session } }) },
  }),
}));

import { HomePage } from "../components/HomePage";
import { MAX_QUESTIONS } from "../lib/sessions";

afterEach(() => {
  cleanup();
  replace.mockReset();
});

test("the hero says what the product is", () => {
  render(<HomePage />);
  expect(
    screen.getByRole("heading", {
      level: 1,
      name: "Sit the interview before the interview.",
    }),
  ).toBeTruthy();
});

test("Log in and Sign up go to the sign-in page", () => {
  render(<HomePage />);
  const header = screen.getByRole("banner");
  expect(
    within(header).getByRole("link", { name: "Log in" }).getAttribute("href"),
  ).toBe("/signin");
  expect(
    within(header).getByRole("link", { name: "Sign up" }).getAttribute("href"),
  ).toBe("/signin");
  const main = screen.getByRole("main");
  const signUps = within(main).getAllByRole("link", { name: "Sign up free" });
  expect(signUps.length).toBeGreaterThanOrEqual(2); // the hero and the closing band
  for (const link of signUps) expect(link.getAttribute("href")).toBe("/signin");
});

test("it names the four roles and the three steps", () => {
  render(<HomePage />);
  for (const name of [
    "Backend",
    "Frontend",
    "Full-stack",
    "DevOps and cloud",
  ]) {
    expect(screen.getByRole("heading", { name })).toBeTruthy();
  }
  for (const name of ["Add your code", "Answer questions", "Get a verdict"]) {
    expect(screen.getByRole("heading", { name })).toBeTruthy();
  }
});

test("the privacy note says code goes to Gemini", () => {
  render(<HomePage />);
  expect(
    screen.getByText(/Parts of your code go to Google's Gemini API/),
  ).toBeTruthy();
});

test("signed-in users are sent to Projects", async () => {
  session = { user: {} };
  render(<HomePage />);
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/projects"));
});

test("signed-out users stay on Home", async () => {
  session = null;
  render(<HomePage />);
  await new Promise((r) => setTimeout(r, 20));
  expect(replace).not.toHaveBeenCalled();
});

const heading = (name: string, level = 2) =>
  screen.queryByRole("heading", { name, level });

test("the hero preview shows a question citing a file and a verdict chip", () => {
  render(<HomePage />);
  const preview = screen.getByLabelText("Example question");
  expect(within(preview).queryByText(/api\/routes\.py/)).not.toBeNull();
  expect(screen.queryByText("Waitlist, 68%")).not.toBeNull(); // the chip beside the card
});

test("What you get shows a sample report built from the real report parts", () => {
  render(<HomePage />);
  expect(heading("What you get")).not.toBeNull();
  const report = screen.getByLabelText("Sample report");
  // the verdict banner, with the same verdict as the hero chip
  expect(within(report).queryByText("Predicted outcome")).not.toBeNull();
  expect(
    within(report).queryByRole("heading", { name: "Waitlist" }),
  ).not.toBeNull();
  // three topic bars
  expect(within(report).getAllByRole("listitem")).toHaveLength(3);
  expect(within(report).queryByText("68%")).not.toBeNull();
});

test("the sample is marked as a sample, so it is not read as a real result", () => {
  render(<HomePage />);
  expect(screen.queryByText("Sample data, not a real result.")).not.toBeNull();
});

test("the feature strip names voice, sharing and privacy", () => {
  render(<HomePage />);
  for (const name of [
    "Voice answers",
    "Shareable reports",
    "Only you see your projects",
  ]) {
    expect(heading(name, 3)).not.toBeNull();
  }
});

test("each role has one sample question", () => {
  render(<HomePage />);
  const roles = screen.getByRole("region", { name: "Four roles, four levels" });
  expect(within(roles).getAllByText(/\?$/)).toHaveLength(4);
});

test("the page ends with a call to action, then the footer with the data notice", () => {
  render(<HomePage />);
  const band = screen.getByRole("region", {
    name: "Ready to sit the interview?",
  });
  expect(
    within(band)
      .getByRole("link", { name: "Sign up free" })
      .getAttribute("href"),
  ).toBe("/signin");
  expect(
    within(band).getByRole("link", { name: "Log in" }).getAttribute("href"),
  ).toBe("/signin");
  const footer = screen.getByRole("contentinfo");
  expect(
    within(footer)
      .getByRole("link", { name: "Data notice" })
      .getAttribute("href"),
  ).toBe("/privacy");
});

test("no numbered section labels", () => {
  render(<HomePage />);
  expect(screen.queryByText(/^0[1-3]$/)).toBeNull();
});

test("the old voice-coming-soon line is gone now that voice is live", () => {
  render(<HomePage />);
  expect(screen.queryByText(/voice coming soon/i)).toBeNull();
});

test("the session length in the copy matches the real limit: seven questions, then one bug fix", () => {
  // MAX_QUESTIONS counts the bug fix, so 8 in total is seven questions and the bug fix.
  expect(MAX_QUESTIONS).toBe(8);
  render(<HomePage />);
  expect(
    screen.queryByText(
      "Pick a role and level. Seven questions about your own code, then one bug to fix, typed or spoken.",
    ),
  ).not.toBeNull();
  expect(screen.queryByText(/eight questions/i)).toBeNull();
});

test("the privacy feature says what is true: only you see your projects", () => {
  render(<HomePage />);
  expect(
    screen.queryByText(
      "Likely secrets are removed first, and deleting a project deletes everything.",
    ),
  ).not.toBeNull();
});
