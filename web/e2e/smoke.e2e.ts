import { type Page, type Route, expect, test } from "@playwright/test";

// The API and Supabase are faked by route interception; nothing leaves the machine.
const API = "http://api.test";
const SUPABASE = "https://test-project.supabase.co";
const SHOTS = "test-results/screens";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-allow-methods": "GET, POST, DELETE",
};

const minutesAgo = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();

const project = (
  id: string,
  name: string,
  status: string,
  extra: object = {},
) => ({
  id,
  name,
  source_type: "github",
  source_url: `https://github.com/octo/${name}`,
  commit_sha: null,
  status,
  error: null,
  files_kept: 0,
  files_skipped: 0,
  secret_files_skipped: 0,
  secrets_redacted: 0,
  created_at: minutesAgo(1),
  chunks: 0,
  ...extra,
});

const PROJECTS = [
  project("p-ready", "shop-api", "ready", {
    commit_sha: "0123456789abcdef0123456789abcdef01234567",
    files_kept: 54,
    files_skipped: 7,
    secret_files_skipped: 1,
    secrets_redacted: 3,
    chunks: 298,
    created_at: "2026-11-28T09:00:00+00:00",
  }),
  project("p-embedding", "portfolio", "embedding", {
    commit_sha: "89abcdef0123456789abcdef0123456789abcdef",
    files_kept: 12,
    files_skipped: 2,
  }),
  project("p-failed", "old-blog", "failed", {
    error: "This repository was not found or is private.",
    created_at: "2026-11-27T09:00:00+00:00",
  }),
  project("p-queued", "notes-app", "queued", {
    source_type: "zip",
    source_url: null,
    created_at: minutesAgo(10),
  }),
];

async function fakeBackends(page: Page, projects: object[] = PROJECTS) {
  await page.route(`${SUPABASE}/**`, (route) =>
    route.fulfill({ status: 200, headers: CORS, json: {} }),
  );
  await page.route(`${API}/**`, async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname;
    const reply = (json: unknown, status = 200) =>
      route.fulfill({ status, headers: CORS, json });
    if (path === "/usage")
      return reply({
        sessions_today: 1,
        sessions_limit: 2,
        llm_calls_today: 12,
        llm_calls_limit: 400,
        reset_at: "2026-12-01T08:00:00+00:00",
      });
    if (path === "/projects") return reply(projects);
    const found = projects.find(
      (p) => path === `/projects/${(p as { id: string }).id}`,
    );
    if (found)
      return request.method() === "DELETE"
        ? route.fulfill({ status: 204, headers: CORS })
        : reply(found);
    return reply({ code: "not_found", message: "Not found." }, 404);
  });
}

async function signIn(page: Page) {
  await page.addInitScript(() => {
    const now = Math.floor(Date.now() / 1000);
    localStorage.setItem(
      "sb-test-project-auth-token",
      JSON.stringify({
        access_token: "test-token",
        refresh_token: "test-refresh",
        token_type: "bearer",
        expires_in: 3600,
        expires_at: now + 3600,
        user: {
          id: "user-1",
          aud: "authenticated",
          role: "authenticated",
          email: "dev@example.com",
          app_metadata: {},
          user_metadata: {},
          created_at: "2026-11-30T00:00:00Z",
        },
      }),
    );
  });
}

let errors: string[] = [];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
});

test.afterEach(() => {
  expect(errors, "console errors").toEqual([]);
});

test("signed-out visitors land on the sign-in page", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/projects");

  await expect(
    page.getByRole("heading", { name: "Sign in to Interrogator" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/signin$/);
  await expect(
    page.getByRole("button", { name: "Continue with GitHub" }),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/signin.png`, fullPage: true });
});

test("projects are grouped by status with a detail panel", async ({ page }) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/projects");

  await expect(page.getByRole("heading", { name: "Processing" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ready" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Failed" })).toBeVisible();
  await expect(page.getByText("Today: 1 of 2 sessions")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/projects.png`, fullPage: true });

  await page.getByRole("button", { name: /shop-api/ }).click();
  const panel = page.getByRole("complementary", { name: "shop-api details" });
  await expect(
    panel.getByText("Ready · built from commit 0123456"),
  ).toBeVisible();
  await expect(panel.getByText("298 chunks, 54 files")).toBeVisible();
  await expect(panel.getByText("3 keys, 1 secret file skipped")).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/projects-detail.png`,
    fullPage: true,
  });

  await page.getByRole("button", { name: "Ready", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Processing" })).toBeHidden();
});

test("projects on a phone stack the sidebar above the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/projects");

  await expect(page.getByRole("heading", { name: "Ready" })).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/projects-phone.png`,
    fullPage: true,
  });
});

test("no projects shows the empty state", async ({ page }) => {
  await signIn(page);
  await fakeBackends(page, []);
  await page.goto("/projects");

  await expect(
    page.getByRole("heading", { name: "No projects yet" }),
  ).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/projects-empty.png`,
    fullPage: true,
  });
});

test("the new project sheet has both sources and the consent notice", async ({
  page,
}) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: "+ New project" }).first().click();

  const sheet = page.getByRole("dialog", { name: "New project" });
  await expect(sheet.getByLabel("Repository URL")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Upload" })).toBeDisabled();
  await page.screenshot({ path: `${SHOTS}/new-project-github.png` });

  await sheet.getByRole("radio", { name: "Zip upload" }).check();
  await expect(sheet.getByText("Click or drop a .zip file")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/new-project-zip.png` });
});

test("keyboard alone reaches the consent checkbox and the Upload button", async ({
  page,
}) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/projects");
  await expect(page.getByRole("heading", { name: "Ready" })).toBeVisible();

  const focusOn = async (name: string, role: "button" | "checkbox") => {
    const target = page.getByRole(role, { name, exact: true }).first();
    for (let i = 0; i < 40; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    throw new Error(`Tab never reached ${name}`);
  };

  await focusOn("+ New project", "button");
  await page.keyboard.press("Enter");
  await focusOn("I understand and accept", "checkbox");
  await page.keyboard.press("Space");
  await focusOn("Upload", "button");
  await expect(page.getByRole("button", { name: "Upload" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Upload" })).toBeFocused();
});

for (const [id, shot, text] of [
  ["p-ready", "status-ready", "Ready for interviews"],
  ["p-embedding", "status-in-progress", "In progress"],
  ["p-failed", "status-failed", "This repository was not found or is private."],
  ["p-queued", "status-worker-offline", "Ingestion is waiting."],
] as const) {
  test(`project status page: ${shot}`, async ({ page }) => {
    await signIn(page);
    await fakeBackends(page);
    await page.goto(`/projects/${id}`);

    await expect(
      page.getByRole("heading", { name: "Ingestion" }),
    ).toBeVisible();
    await expect(page.getByText(text, { exact: false }).first()).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/${shot}.png`, fullPage: true });
  });
}

test("delete asks for confirmation", async ({ page }) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/projects/p-ready");
  await page.getByRole("button", { name: "Delete project" }).click();

  const dialog = page.getByRole("dialog", { name: "Delete this project?" });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/delete-confirm.png` });
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/projects$/);
});

for (const path of [
  "/interviews",
  "/interviews/new?project=p-ready",
  "/reports",
  "/usage",
]) {
  test(`placeholder page loads: ${path}`, async ({ page }) => {
    await signIn(page);
    await fakeBackends(page);
    await page.goto(path);

    await expect(
      page.getByRole("heading", { name: "Coming in the next update" }),
    ).toBeVisible();
  });
}
