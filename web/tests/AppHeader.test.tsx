// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

let pathname = "/projects";
let usage: { sessions_today: number; sessions_limit: number } | Error = {
  sessions_today: 1,
  sessions_limit: 2,
};
let accountTheme = "system";
const signOut = vi.fn(async () => ({ error: null }));

vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("../lib/api", () => ({
  api: {
    request: async () => {
      if (usage instanceof Error) throw usage;
      return { usage, preferences: { theme: accountTheme } };
    },
  },
}));
vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { user: { email: "dev@example.com" } } },
      }),
      signOut,
    },
  }),
}));

import { AppHeader } from "../components/AppHeader";
import { ThemeProvider } from "../components/ThemeProvider";
import { interviewsLeft } from "../lib/quota";

beforeEach(() => {
  pathname = "/projects";
  usage = { sessions_today: 1, sessions_limit: 2 };
  signOut.mockClear();
  accountTheme = "system";
  localStorage.clear();
  window.matchMedia = (() => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

test("interviewsLeft never goes below zero", () => {
  expect(interviewsLeft({ sessions_today: 0, sessions_limit: 2 })).toBe(2);
  expect(interviewsLeft({ sessions_today: 2, sessions_limit: 2 })).toBe(0);
  expect(interviewsLeft({ sessions_today: 5, sessions_limit: 2 })).toBe(0);
});

test("the top nav links Projects, Interviews, Reports and Usage", () => {
  render(<AppHeader />);
  const nav = screen.getByRole("navigation", { name: "Main" });
  const names = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
  expect(names).toEqual(["Projects", "Interviews", "Reports", "Usage"]);
});

test("the logo and name link to Home, which sends signed-in users on to Projects", () => {
  render(<AppHeader />);
  const logo = screen.getByRole("link", { name: "Interrogator" });
  expect(logo.getAttribute("href")).toBe("/");
});

test("the current page is marked", () => {
  pathname = "/projects/abc";
  render(<AppHeader />);
  expect(
    screen.getByRole("link", { name: "Projects" }).getAttribute("aria-current"),
  ).toBe("page");
});

test("a report page highlights Reports, not Interviews", () => {
  pathname = "/interviews/abc/report";
  render(<AppHeader />);

  expect(
    screen.getByRole("link", { name: "Reports" }).getAttribute("aria-current"),
  ).toBe("page");
  expect(
    screen
      .getByRole("link", { name: "Interviews" })
      .getAttribute("aria-current"),
  ).toBeNull();
});

test("an interview page highlights Interviews", () => {
  pathname = "/interviews/new";
  render(<AppHeader />);

  expect(
    screen
      .getByRole("link", { name: "Interviews" })
      .getAttribute("aria-current"),
  ).toBe("page");
});

test("shows how many interviews are left today", async () => {
  render(<AppHeader />);
  expect(await screen.findByText("1 of 2 interviews left today")).toBeTruthy();
});

test("shows 0 left when the limit is used", async () => {
  usage = { sessions_today: 2, sessions_limit: 2 };
  render(<AppHeader />);
  expect(await screen.findByText("0 of 2 interviews left today")).toBeTruthy();
});

test("no counter when the usage call fails", async () => {
  usage = new Error("down");
  render(<AppHeader />);
  await waitFor(() => expect(screen.queryByText(/left today/)).toBeNull());
});

test("the avatar menu holds Profile and Sign out", async () => {
  render(<AppHeader />);
  const button = await screen.findByRole("button", { name: "Account menu" });
  expect(button.textContent).toBe("D");
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();

  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(
    screen.getByRole("link", { name: "Profile" }).getAttribute("href"),
  ).toBe("/profile");
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(signOut).toHaveBeenCalledOnce();
});

test("a new device adopts the theme saved on the account", async () => {
  accountTheme = "dark";
  render(
    <ThemeProvider>
      <AppHeader />
    </ThemeProvider>,
  );
  await waitFor(() => expect(localStorage.getItem("theme")).toBe("dark"));
});

test("a theme chosen on this device is not overwritten by the account", async () => {
  accountTheme = "dark";
  localStorage.setItem("theme", "light");
  render(
    <ThemeProvider>
      <AppHeader />
    </ThemeProvider>,
  );
  await screen.findByText("1 of 2 interviews left today");
  expect(localStorage.getItem("theme")).toBe("light");
});

test("Escape closes the menu", async () => {
  render(<AppHeader />);
  const button = await screen.findByRole("button", { name: "Account menu" });
  fireEvent.click(button);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
});

test("a running interview is a focus room with no top bar", () => {
  pathname = "/interviews/s-active";
  const { container } = render(<AppHeader />);
  expect(container.firstChild).toBeNull();
});

test("the start page and the report keep the top bar", () => {
  for (const path of ["/interviews/new", "/interviews/s-active/report"]) {
    cleanup();
    pathname = path;
    render(<AppHeader />);
    expect(screen.getByRole("navigation", { name: "Main" })).toBeTruthy();
  }
});
