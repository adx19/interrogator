// Every page that loads data shows a loading state while it waits, an error with a message
// (never a trace) when the API fails, and an empty state when there is nothing to show.
import { type Page, expect, test } from "@playwright/test";

import {
  allowConsoleError,
  failOnConsoleErrors,
  fakeBackends,
  signIn,
} from "./fakes";

failOnConsoleErrors();

const API = "http://api.test";
const DATA_PAGES = [
  ["projects", "/projects"],
  ["ingestion", "/projects/p-ready"],
  ["start interview", "/interviews/new?project=p-ready"],
  ["interviews", "/interviews"],
  ["reports", "/reports"],
  ["usage", "/usage"],
  ["profile", "/profile"],
  ["report", "/interviews/s-done/report"],
  ["interview", "/interviews/s-active"],
] as const;

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await fakeBackends(page);
});

/** Answers every API call with this (registered last, so it wins over the fakes). */
async function apiAnswers(page: Page, status: number, body: object) {
  await page.route(`${API}/**`, (route) => {
    if (route.request().method() === "OPTIONS")
      return route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "authorization, content-type",
          "access-control-allow-methods": "GET, POST, PATCH, DELETE",
        },
      });
    return route.fulfill({
      status,
      headers: { "access-control-allow-origin": "*" },
      json: body,
    });
  });
}

for (const [name, path] of DATA_PAGES) {
  test(`loading: ${name} shows a loading state while it waits`, async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`${API}/**`, async (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      await held;
      return route.fallback();
    });

    await page.goto(path);

    await expect(
      page.getByRole("status", { name: "Loading" }).first(),
    ).toBeVisible();
    release();
  });

  test(`error: ${name} shows a plain message and no trace when the API fails`, async ({
    page,
  }) => {
    allowConsoleError(/status of 500/); // Chrome itself logs the faked 500
    await apiAnswers(page, 500, {
      code: "internal",
      message: "Something went wrong. Try again later.",
    });

    await page.goto(path);

    // (Next adds its own empty alert for route changes: take the one with text.)
    const alert = page.getByRole("alert").filter({ hasText: /\S/ }).first();
    await expect(alert).toBeVisible();
    const text = (await alert.textContent()) ?? "";
    expect(text.length).toBeGreaterThan(5);
    expect(text).not.toMatch(
      /Traceback|at \w+\.|node_modules|stack|500|undefined|\[object/i,
    );
  });
}

test("error: a failed page can be tried again and then shows its data", async ({
  page,
}) => {
  allowConsoleError(/status of 500/);
  let failing = true;
  await page.route(`${API}/projects`, (route) => {
    if (route.request().method() === "OPTIONS" || !failing)
      return route.fallback();
    return route.fulfill({
      status: 500,
      headers: { "access-control-allow-origin": "*" },
      json: {
        code: "internal",
        message: "Something went wrong. Try again later.",
      },
    });
  });

  await page.goto("/projects");
  await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toBeVisible();
  failing = false;
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(page.getByRole("heading", { name: "Ready" })).toBeVisible();
});

test("empty: Projects, Interviews, Reports and Profile say so and point the way", async ({
  page,
}) => {
  await page.route(`${API}/projects`, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 200,
          headers: { "access-control-allow-origin": "*" },
          json: [],
        })
      : route.fallback(),
  );
  await page.route(`${API}/sessions`, (route) =>
    route.request().method() === "GET"
      ? route.fulfill({
          status: 200,
          headers: { "access-control-allow-origin": "*" },
          json: [],
        })
      : route.fallback(),
  );

  await page.goto("/projects");
  await expect(
    page.getByRole("heading", { name: "No projects yet" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "+ New project" }).first(),
  ).toBeVisible();

  await page.goto("/interviews");
  await expect(
    page.getByRole("heading", { name: "No interviews yet" }),
  ).toBeVisible();

  await page.goto("/reports");
  await expect(
    page.getByRole("heading", { name: "No reports yet" }),
  ).toBeVisible();

  await page.goto("/profile");
  await expect(page.getByText("No projects yet.")).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Interviews done" }),
  ).toBeVisible();
});
