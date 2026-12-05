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
let usage: object | Error = { sessions_today: 1, sessions_limit: 2 };
const signOut = vi.fn(async () => ({ error: null }));

vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("../lib/api", () => ({
  api: {
    request: async () => {
      if (usage instanceof Error) throw usage;
      return usage;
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
import { interviewsLeft } from "../lib/quota";

beforeEach(() => {
  pathname = "/projects";
  usage = { sessions_today: 1, sessions_limit: 2 };
  signOut.mockClear();
});
afterEach(cleanup);

test("interviewsLeft never goes below zero", () => {
  expect(interviewsLeft({ sessions_today: 0, sessions_limit: 2 })).toBe(2);
  expect(interviewsLeft({ sessions_today: 2, sessions_limit: 2 })).toBe(0);
  expect(interviewsLeft({ sessions_today: 5, sessions_limit: 2 })).toBe(0);
});

test("the top nav links only Projects until the other pages are on show", () => {
  render(<AppHeader />);
  const nav = screen.getByRole("navigation", { name: "Main" });
  const names = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent);
  expect(names).toEqual(["Projects"]);
});

test("the current page is marked", () => {
  pathname = "/projects/abc";
  render(<AppHeader />);
  expect(
    screen.getByRole("link", { name: "Projects" }).getAttribute("aria-current"),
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

test("the avatar menu holds only Sign out until Profile exists", async () => {
  render(<AppHeader />);
  const button = await screen.findByRole("button", { name: "Account menu" });
  expect(button.textContent).toBe("D");
  expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();

  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(screen.queryByRole("link", { name: "Profile" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(signOut).toHaveBeenCalledOnce();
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
