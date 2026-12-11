// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: { getSession: async () => ({ data: { session: null } }) },
  }),
}));

import { HomePage } from "../components/HomePage";
import { PrivacyPage } from "../components/PrivacyPage";

afterEach(cleanup);

test("the notice has a title and short sections", () => {
  render(<PrivacyPage />);

  expect(
    screen.getByRole("heading", { level: 1, name: "Data notice" }),
  ).toBeTruthy();
  for (const name of [
    "What goes to Google",
    "What is kept",
    "Deleting a project",
    "Deleting your account",
  ]) {
    expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy();
  }
});

test("it says plainly that code goes to Gemini, and does not promise every secret is removed", () => {
  render(<PrivacyPage />);

  expect(screen.getByText(/Google's Gemini API/)).toBeTruthy();
  expect(
    screen.getByText(
      /Files like \.env are skipped and likely keys and tokens are removed first, but don't add code that contains secrets\./,
    ),
  ).toBeTruthy();
  expect(
    screen.queryByText(/Keys, tokens and \.env files are removed first/),
  ).toBeNull();
});

test("it says account data is removed later, when the worker next runs", () => {
  render(<PrivacyPage />);

  expect(
    screen.getByText(
      "You are signed out at once. Your sign-in, every project, all stored code and all reports are removed when the processing worker next runs, which can take a while.",
    ),
  ).toBeTruthy();
});

test("it links back to Home and to sign-in", () => {
  render(<PrivacyPage />);

  expect(
    screen.getByRole("link", { name: "Interrogator" }).getAttribute("href"),
  ).toBe("/");
  expect(
    screen.getByRole("link", { name: "Log in" }).getAttribute("href"),
  ).toBe("/signin");
});

test("Home links to the notice from its privacy note and from the footer", () => {
  render(<HomePage />);

  const note = screen.getByRole("link", { name: "Read the data notice" });
  expect(note.getAttribute("href")).toBe("/privacy");
  const footer = screen.getByRole("contentinfo");
  expect(
    within(footer)
      .getByRole("link", { name: "Data notice" })
      .getAttribute("href"),
  ).toBe("/privacy");
  expect(within(footer).getByRole("link", { name: "GitHub" })).toBeTruthy();
});

test("the notice page has the same footer link", () => {
  render(<PrivacyPage />);

  const footer = screen.getByRole("contentinfo");
  expect(
    within(footer)
      .getByRole("link", { name: "Data notice" })
      .getAttribute("href"),
  ).toBe("/privacy");
});

test("Home's first step makes the same promise as the data notice, no stronger", () => {
  render(<HomePage />);

  expect(
    screen.getByText(
      "A public GitHub link or a zip. Likely keys and tokens are removed before anything is read.",
    ),
  ).toBeTruthy();
  expect(screen.queryByText(/Keys and secrets are removed/)).toBeNull();
});

test("Home's privacy note says likely secrets, not all of them", () => {
  render(<HomePage />);

  const note = screen.getByText(/Parts of your code go to/);
  expect(note.textContent).toContain(
    "Likely secrets are removed first, and deleting a project deletes everything about it.",
  );
  expect(note.textContent).not.toContain("Secrets are stripped first");
});

test("it has a voice section and a sharing section", () => {
  render(<PrivacyPage />);

  for (const name of ["Voice", "Sharing a report"]) {
    expect(screen.getByRole("heading", { level: 2, name })).toBeTruthy();
  }
});

test("the voice section says the audio stays in the browser and where the model and voices come from", () => {
  render(<PrivacyPage />);
  const section = screen.getByRole("heading", { level: 2, name: "Voice" })
    .parentElement as HTMLElement;
  const text = section.textContent ?? "";

  expect(text).toMatch(/audio is never uploaded/i);
  expect(text).toMatch(/turned into text in your browser/i);
  expect(text).toMatch(/downloaded once from Hugging Face/);
  expect(text).toMatch(/a speech model \(about 79 MB\)/);
  expect(text).toMatch(/kept in your browser/);
  expect(text).toMatch(/only the text you submit is sent/i);
  expect(text).toMatch(/browser's own voices/);
});

test("the sharing section says what a link shows and that turning it off stops it", () => {
  render(<PrivacyPage />);
  const section = screen.getByRole("heading", {
    level: 2,
    name: "Sharing a report",
  }).parentElement as HTMLElement;
  const text = section.textContent ?? "";

  expect(text).toMatch(/only someone who has the link/i);
  expect(text).toMatch(/questions, your answers, the scores and the verdict/);
  expect(text).toMatch(/never your code/i);
  expect(text).toMatch(/turning the link off stops it/i);
});
