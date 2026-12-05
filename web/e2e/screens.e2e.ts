// One test per restyled screen and theme: the layout of the approved mock-up, the theme's
// colours, and a screenshot in test-results/screens (for looking at, not compared byte by byte).
import { type Page, expect, test } from "@playwright/test";

import { SHOTS, failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

const BG = { light: "rgb(245, 246, 247)", dark: "rgb(16, 18, 20)" };
const FOCUS_BG = "rgb(11, 13, 15)"; // the interview room, in both themes
const ACCENT = { light: "rgb(15, 118, 110)", dark: "rgb(45, 212, 191)" };

const css = (page: Page, selector: string, property: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), property);
const bodyBg = (page: Page) => css(page, "body", "background-color");
const noSideScroll = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} theme`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
      await fakeBackends(page);
    });

    test("sign in", async ({ page }) => {
      await page.goto("/signin");
      await expect(
        page.getByRole("heading", { name: "Sign in to Interrogator" }),
      ).toBeVisible();
      expect(await bodyBg(page)).toBe(BG[theme]);
      const button = page.getByRole("button", { name: "Continue with email" });
      expect(
        await button.evaluate((e) => getComputedStyle(e).backgroundColor),
      ).toBe(ACCENT[theme]);
      expect(await css(page, "h1", "font-family")).toContain("Space Grotesk");
      await noSideScroll(page);
      await page.screenshot({
        path: `${SHOTS}/signin-${theme}.png`,
        fullPage: true,
      });
    });

    test("projects: a page title and a grid of cards", async ({ page }) => {
      await signIn(page);
      await page.goto("/projects");
      const title = page.getByRole("heading", { level: 1, name: "Projects" });
      await expect(title).toBeVisible();
      expect(await title.evaluate((e) => getComputedStyle(e).fontSize)).toBe(
        "30px",
      );
      const first = await page
        .getByRole("button", { name: /notes-app/ })
        .boundingBox();
      const second = await page
        .getByRole("button", { name: /portfolio/ })
        .boundingBox();
      expect(first && second && Math.abs(first.y - second.y) < 4).toBe(true); // side by side
      expect(first && second && first.x !== second.x).toBe(true);
      expect(await bodyBg(page)).toBe(BG[theme]);
      await noSideScroll(page);
      await page.screenshot({
        path: `${SHOTS}/projects-${theme}.png`,
        fullPage: true,
      });
    });

    test("add project: a centred dialog", async ({ page }) => {
      await signIn(page);
      await page.goto("/projects");
      await page.getByRole("button", { name: "+ New project" }).first().click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      const viewport = page.viewportSize()!;
      expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(
        8,
      );
      expect(box.width).toBeLessThanOrEqual(600);
      await page.screenshot({ path: `${SHOTS}/add-project-${theme}.png` });
    });

    test("start interview: role and level pickers", async ({ page }) => {
      await signIn(page);
      await page.goto("/interviews/new?project=p-ready");
      const title = page.getByRole("heading", { level: 1 });
      await expect(title).toBeVisible();
      expect(await title.evaluate((e) => getComputedStyle(e).fontSize)).toBe(
        "30px",
      );
      await expect(
        page.getByRole("button", { name: "Start interview" }),
      ).toBeVisible();
      expect(await bodyBg(page)).toBe(BG[theme]);
      await noSideScroll(page);
      await page.screenshot({
        path: `${SHOTS}/start-${theme}.png`,
        fullPage: true,
      });
    });

    test("job status", async ({ page }) => {
      await signIn(page);
      await page.goto("/projects/p-embedding");
      const title = page.getByRole("heading", { level: 1 });
      await expect(title).toBeVisible();
      expect(await title.evaluate((e) => getComputedStyle(e).fontSize)).toBe(
        "30px",
      );
      await noSideScroll(page);
      await page.screenshot({
        path: `${SHOTS}/status-${theme}.png`,
        fullPage: true,
      });
    });

    test("interview: always dark, no nav, one question at a time", async ({
      page,
    }) => {
      await signIn(page);
      await page.goto("/interviews/s-active");
      const question = page.getByRole("heading", { level: 1 });
      await expect(question).toContainText("How does app/cache.py decide");
      expect(await question.evaluate((e) => getComputedStyle(e).fontSize)).toBe(
        "32px",
      );
      await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(
        0,
      );
      await expect(
        page.getByRole("group", { name: "Progress: question 2 of 8" }),
      ).toBeVisible();
      expect(await css(page, "[data-room]", "background-color")).toBe(FOCUS_BG);
      await expect(page.getByText("It locks the row and counts")).toBeHidden(); // earlier answers wait in the drawer
      await page.getByRole("button", { name: "Earlier answers" }).click();
      await expect(page.getByText("It locks the row and counts")).toBeVisible();
      await noSideScroll(page);
      await page.screenshot({
        path: `${SHOTS}/interview-${theme}.png`,
        fullPage: true,
      });
    });

    test("bug fix: always dark, symptom banner, editor", async ({ page }) => {
      await signIn(page);
      await page.goto("/interviews/s-bugfix");
      await expect(page.getByText("Symptom", { exact: true })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(
        0,
      );
      expect(await css(page, "[data-room]", "background-color")).toBe(FOCUS_BG);
      await expect(
        page.getByLabel("Code editor for app/limits.py"),
      ).toBeVisible();
      await noSideScroll(page);
      await page.screenshot({
        path: `${SHOTS}/bugfix-${theme}.png`,
        fullPage: true,
      });
    });

    test("report: verdict first, bars side by side", async ({ page }) => {
      await signIn(page);
      await page.goto("/interviews/s-done/report");
      const verdict = page.getByRole("region", { name: "Predicted outcome" });
      await expect(verdict).toBeVisible();
      const word = verdict.getByRole("heading", { level: 2 });
      expect(await word.evaluate((e) => getComputedStyle(e).fontSize)).toBe(
        "56px",
      );
      const topic = await page
        .getByRole("heading", { name: "By topic" })
        .boundingBox();
      const dimension = await page
        .getByRole("heading", { name: "By dimension" })
        .boundingBox();
      const top = (await verdict.boundingBox())!;
      expect(top.y).toBeLessThan(topic!.y);
      expect(Math.abs(topic!.y - dimension!.y)).toBeLessThan(4); // two columns
      await noSideScroll(page);
      await page.screenshot({
        path: `${SHOTS}/report-${theme}.png`,
        fullPage: true,
      });
    });
  });
}

test("the interview room uses dark values for every colour, even on a light page", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/interviews/s-bugfix");

  const reset = page.getByRole("button", { name: "Reset" });
  await expect(reset).toBeVisible();
  // Reset is a secondary button: its background is the dark surface-2, not the light one.
  expect(await reset.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(
    "rgb(30, 34, 38)",
  );
  expect(await css(page, "[data-room] header span", "color")).toBe(
    "rgb(155, 164, 172)",
  );
});

// Every page that uses the title bar keeps its title, its content and its right-hand action
// in one container: the same left edge, and the action on the same right edge as the content.
const edges = async (locator: ReturnType<Page["locator"]>) => {
  const box = (await locator.first().boundingBox())!;
  return { left: Math.round(box.x), right: Math.round(box.x + box.width) };
};

const PAGES: {
  name: string;
  path: string;
  content: (page: Page) => ReturnType<Page["locator"]>;
  action?: (page: Page) => ReturnType<Page["locator"]>;
}[] = [
  {
    name: "ingestion",
    path: "/projects/p-embedding",
    content: (page) => page.getByRole("list", { name: "Ingestion steps" }),
    action: (page) => page.getByRole("button", { name: "Delete project" }),
  },
  {
    name: "projects",
    path: "/projects",
    content: (page) => page.locator("main ul").first(),
    action: (page) => page.getByRole("button", { name: "+ New project" }),
  },
  {
    name: "start interview",
    path: "/interviews/new?project=p-ready",
    content: (page) => page.getByRole("group", { name: /Which role/ }),
  },
  {
    name: "interviews",
    path: "/interviews",
    content: (page) => page.locator("main ul, main ol, main table").first(),
  },
  {
    name: "usage",
    path: "/usage",
    content: (page) => page.locator("main h2").first(),
  },
  {
    name: "report",
    path: "/interviews/s-done/report",
    content: (page) => page.getByRole("region", { name: "Predicted outcome" }),
  },
];

for (const { name, path, content, action } of PAGES) {
  test(`layout: ${name} shares one left edge`, async ({ page }) => {
    await signIn(page);
    await fakeBackends(page);
    await page.goto(path);
    const title = await edges(page.getByRole("heading", { level: 1 }));
    const body = await edges(content(page));
    expect(body.left).toBe(title.left);
    if (action) expect((await edges(action(page))).right).toBe(body.right);
  });
}
