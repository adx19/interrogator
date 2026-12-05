// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";

import { ThemeProvider, useTheme } from "../components/ThemeProvider";

let systemDark = false;
let listener: (() => void) | null = null;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  systemDark = false;
  listener = null;
  window.matchMedia = (() => ({
    get matches() {
      return systemDark;
    },
    addEventListener: (_: string, fn: () => void) => (listener = fn),
    removeEventListener: () => (listener = null),
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

function Probe() {
  const { theme, setTheme } = useTheme();
  return (
    <>
      <p>choice: {theme}</p>
      <button onClick={() => setTheme("dark")}>dark</button>
      <button onClick={() => setTheme("system")}>system</button>
    </>
  );
}

test("starts from the saved choice", () => {
  localStorage.setItem("theme", "light");
  render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
  expect(screen.getByText("choice: light")).toBeTruthy();
});

test("setTheme saves the choice and changes the page theme", () => {
  render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
  act(() => screen.getByText("dark").click());
  expect(localStorage.getItem("theme")).toBe("dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
});

test("system follows the device when it changes", () => {
  render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
  act(() => screen.getByText("system").click());
  expect(document.documentElement.dataset.theme).toBe("light");
  systemDark = true;
  act(() => listener?.());
  expect(document.documentElement.dataset.theme).toBe("dark");
});
