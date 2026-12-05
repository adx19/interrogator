// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

type Me = {
  user_id: string;
  display_name: string | null;
  email: string | null;
  provider: string | null;
  preferences: {
    theme: string;
    default_role: string | null;
    default_level: string | null;
  };
  usage: { sessions_today: number; sessions_limit: number };
};

const ME: Me = {
  user_id: "u1",
  display_name: "Abhijit P",
  email: "abhijit@example.com",
  provider: "github",
  preferences: {
    theme: "dark",
    default_role: "backend",
    default_level: "junior",
  },
  usage: { sessions_today: 1, sessions_limit: 2 },
};
const STATS = {
  interviews_done: 7,
  average_score: 66.4,
  latest_verdict: "waitlist",
  weakest_topic: "caching",
};
const EMPTY_STATS = {
  interviews_done: 0,
  average_score: null,
  latest_verdict: null,
  weakest_topic: null,
};
const PROJECTS = [
  { id: "p1", name: "payments-service", chunks: 312 },
  { id: "p2", name: "todo-react", chunks: 96 },
];
const SESSIONS = [
  { project_id: "p1" },
  { project_id: "p1" },
  { project_id: "p2" },
];

let stats: object = STATS;
let failMe = false;
let failDelete = false;
let email: string | null = ME.email;
const request = vi.fn(
  async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path === "/me" && failMe) throw new Error("down");
    if (path === "/me") return { ...ME, email };
    if (path === "/me/stats") return stats;
    if (path === "/projects") return PROJECTS;
    if (path === "/sessions") return SESSIONS;
    if (path === "/projects/p1" && options?.method === "DELETE") {
      if (failDelete) throw new Error("down");
      return undefined;
    }
    if (path === "/me/deletion-request" && options?.method === "POST") {
      if (failDelete) throw new Error("down");
      return { requested: true };
    }
    if (path === "/me/preferences")
      return { ...ME.preferences, ...(options?.body as object) };
    throw new Error(`unexpected ${path}`);
  },
);
const signOut = vi.fn(async () => ({ error: null }));

vi.mock("../lib/api", () => ({
  api: { request: (...args: Parameters<typeof request>) => request(...args) },
}));
vi.mock("../lib/supabase", () => ({
  getSupabase: () => ({ auth: { signOut } }),
}));

import { ProfilePage } from "../components/ProfilePage";
import { ThemeProvider } from "../components/ThemeProvider";

function show() {
  return render(
    <ThemeProvider>
      <ProfilePage />
    </ThemeProvider>,
  );
}

beforeAll(() => {
  // jsdom has no modal dialogs: model showModal and close with the open attribute.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

beforeEach(() => {
  stats = STATS;
  failMe = false;
  failDelete = false;
  email = ME.email;
  request.mockClear();
  signOut.mockClear();
  localStorage.clear();
  window.matchMedia = (() => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

test("shows who is signed in", async () => {
  show();
  expect(
    await screen.findByRole("heading", { level: 1, name: "Abhijit P" }),
  ).toBeTruthy();
  expect(screen.getByText("abhijit@example.com")).toBeTruthy();
  expect(screen.getByText("Signed in with GitHub")).toBeTruthy();
});

test("shows the four stats", async () => {
  show();
  const done = await screen.findByRole("group", { name: "Interviews done" });
  expect(within(done).getByText("7")).toBeTruthy();
  expect(
    within(screen.getByRole("group", { name: "Average score" })).getByText(
      "66%",
    ),
  ).toBeTruthy();
  expect(
    within(screen.getByRole("group", { name: "Latest verdict" })).getByText(
      "Waitlist",
    ),
  ).toBeTruthy();
  expect(
    within(screen.getByRole("group", { name: "Weakest topic" })).getByText(
      "Caching",
    ),
  ).toBeTruthy();
});

test("a user with no interviews sees zero and dashes, not errors", async () => {
  stats = EMPTY_STATS;
  show();
  const done = await screen.findByRole("group", { name: "Interviews done" });
  expect(within(done).getByText("0")).toBeTruthy();
  for (const name of ["Average score", "Latest verdict", "Weakest topic"]) {
    expect(
      within(screen.getByRole("group", { name })).getByText("None yet"),
    ).toBeTruthy();
  }
});

test("choosing a theme applies it, saves it locally and saves it to the account", async () => {
  show();
  const light = await screen.findByRole("radio", { name: "Light" });
  expect(
    screen.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked"),
  ).toBe("true");

  fireEvent.click(light);

  expect(localStorage.getItem("theme")).toBe("light");
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(request).toHaveBeenCalledWith("/me/preferences", {
    method: "PATCH",
    body: { theme: "light" },
  });
  await waitFor(() =>
    expect(
      screen.getByRole("radio", { name: "Light" }).getAttribute("aria-checked"),
    ).toBe("true"),
  );
});

test("the default role and level are saved when changed, and can be cleared", async () => {
  show();
  const role = (await screen.findByLabelText(
    "Default role",
  )) as HTMLSelectElement;
  const level = screen.getByLabelText("Default level") as HTMLSelectElement;
  expect(role.value).toBe("backend");
  expect(level.value).toBe("junior");

  fireEvent.change(role, { target: { value: "devops" } });
  expect(request).toHaveBeenCalledWith("/me/preferences", {
    method: "PATCH",
    body: { default_role: "devops" },
  });
  fireEvent.change(level, { target: { value: "" } });
  expect(request).toHaveBeenCalledWith("/me/preferences", {
    method: "PATCH",
    body: { default_level: null },
  });
});

test("a failed save says so and keeps the old value", async () => {
  show();
  const role = (await screen.findByLabelText(
    "Default role",
  )) as HTMLSelectElement;
  request.mockRejectedValueOnce(new Error("down"));

  fireEvent.change(role, { target: { value: "devops" } });

  expect(
    await screen.findByText("Couldn't save that. Try again."),
  ).toBeTruthy();
  expect(role.value).toBe("backend");
});

test("lists each project with its code chunks and interviews", async () => {
  show();
  expect(
    await screen.findByText("312 code chunks · 2 interviews"),
  ).toBeTruthy();
  expect(screen.getByText("96 code chunks · 1 interview")).toBeTruthy();
});

test("deleting a project asks first, then removes it from the list", async () => {
  show();
  await screen.findByText("payments-service");
  fireEvent.click(screen.getAllByRole("button", { name: "Delete project" })[0]);

  const dialog = screen.getByRole("dialog", { name: "Delete this project?" });
  expect(request).not.toHaveBeenCalledWith("/projects/p1", expect.anything());
  fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

  await waitFor(() =>
    expect(screen.queryByText("payments-service")).toBeNull(),
  );
  expect(request).toHaveBeenCalledWith("/projects/p1", { method: "DELETE" });
  expect(screen.getByText("todo-react")).toBeTruthy();
});

test("cancelling the project delete changes nothing", async () => {
  show();
  await screen.findByText("payments-service");
  fireEvent.click(screen.getAllByRole("button", { name: "Delete project" })[0]);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }),
  );

  expect(screen.getByText("payments-service")).toBeTruthy();
  expect(request).not.toHaveBeenCalledWith("/projects/p1", expect.anything());
});

test("a failed project delete says so and keeps the project", async () => {
  failDelete = true;
  show();
  await screen.findByText("payments-service");
  fireEvent.click(screen.getAllByRole("button", { name: "Delete project" })[0]);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }),
  );

  expect(
    await screen.findByText("Couldn't delete that project. Try again."),
  ).toBeTruthy();
  expect(screen.getByText("payments-service")).toBeTruthy();
});

test("deleting the account needs the email typed, then requests it and signs out", async () => {
  show();
  fireEvent.click(
    await screen.findByRole("button", { name: /Delete account/ }),
  );
  const dialog = screen.getByRole("dialog", { name: "Delete your account?" });
  expect(
    within(dialog).getByText(
      "You'll be signed out straight away. Your sign-in, every project, all stored code and all reports are removed when the processing worker next runs, which can take a while. This can't be undone.",
    ),
  ).toBeTruthy();
  const confirm = within(dialog).getByRole("button", {
    name: "Delete account",
  }) as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);

  fireEvent.change(
    within(dialog).getByLabelText(/Type abhijit@example.com to confirm/),
    {
      target: { value: "abhijit@example.com" },
    },
  );
  fireEvent.click(confirm);

  await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  expect(request).toHaveBeenCalledWith("/me/deletion-request", {
    method: "POST",
  });
});

test("a failed account request does not sign the user out", async () => {
  failDelete = true;
  show();
  fireEvent.click(
    await screen.findByRole("button", { name: /Delete account/ }),
  );
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText(/to confirm/), {
    target: { value: "abhijit@example.com" },
  });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Delete account" }),
  );

  expect(
    await screen.findByText("Couldn't delete the account. Try again."),
  ).toBeTruthy();
  expect(signOut).not.toHaveBeenCalled();
});

test("without an email the user types a fixed phrase instead", async () => {
  email = null;
  show();
  fireEvent.click(
    await screen.findByRole("button", { name: /Delete account/ }),
  );
  expect(
    screen.getByLabelText(/Type delete my account to confirm/),
  ).toBeTruthy();
});

test("Sign out signs out", async () => {
  show();
  fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  expect(signOut).toHaveBeenCalledOnce();
});

test("a failed load shows an error with Try again", async () => {
  failMe = true;
  show();
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
});
