// An accessibility pass with axe (WCAG 2.0 and 2.1, levels A and AA) over every page, in the
// light and the dark theme. A page with any violation fails, and the failure names the rule,
// how bad it is and which elements.
import AxeBuilder from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";

import { failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

const PUBLIC = [
  ["home", "/"],
  ["sign in", "/signin"],
  ["data notice", "/privacy"],
  ["shared report", `/r/${"S".repeat(43)}`],
] as const;

const SIGNED_IN = [
  ["projects", "/projects"],
  ["ingestion (ready)", "/projects/p-ready"],
  ["ingestion (failed)", "/projects/p-failed"],
  ["ingestion (running)", "/projects/p-embedding"],
  ["start: role", "/interviews/new?project=p-ready"],
  ["interviews", "/interviews"],
  ["reports", "/reports"],
  ["usage", "/usage"],
  ["profile", "/profile"],
  ["report (pass)", "/interviews/s-done/report"],
  ["report (waitlist)", "/interviews/s-wait/report"],
  ["report (abandoned)", "/interviews/s-gone/report"],
  ["interview", "/interviews/s-active"],
  ["bug fix", "/interviews/s-bugfix"],
] as const;

async function violations(page: Page): Promise<string[]> {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return result.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help} -> ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(" "))
        .join(" | ")}`,
  );
}

for (const theme of ["light", "dark"] as const) {
  for (const [name, path] of PUBLIC) {
    test(`a11y: ${name} (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
      await fakeBackends(page);
      await page.goto(path);
      await page.waitForLoadState("networkidle");

      expect(await violations(page)).toEqual([]);
    });
  }
  for (const [name, path] of SIGNED_IN) {
    test(`a11y: ${name} (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
      await signIn(page);
      await fakeBackends(page);
      await page.goto(path);
      await page.waitForLoadState("networkidle");

      expect(await violations(page)).toEqual([]);
    });
  }
}

test("a11y: the open dialogs (add project, delete project, leave session)", async ({
  page,
}) => {
  await signIn(page);
  await fakeBackends(page);

  await page.goto("/projects");
  await page.getByRole("button", { name: "+ New project" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await violations(page)).toEqual([]);
  await page.keyboard.press("Escape");

  await page.goto("/projects/p-ready");
  await page.getByRole("button", { name: "Delete project" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await page.goto("/interviews/s-active");
  await page.getByRole("button", { name: "Leave session" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test("a11y: the check really finds problems (an image with no text alternative)", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/privacy");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const img = document.createElement("img");
    img.src = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    document.querySelector("main")?.append(img);
  });

  const found = await violations(page);

  expect(found.some((v) => v.startsWith("image-alt"))).toBe(true);
});
