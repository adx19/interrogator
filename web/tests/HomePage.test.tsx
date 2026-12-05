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
  expect(
    within(main)
      .getByRole("link", { name: "Sign up free" })
      .getAttribute("href"),
  ).toBe("/signin");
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
  for (const name of [
    "Upload your project",
    "Pick a role and level",
    "Get your verdict",
  ]) {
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
