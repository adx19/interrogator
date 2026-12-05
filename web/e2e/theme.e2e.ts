import { expect, test } from "@playwright/test";

import { allowConsoleError, failOnConsoleErrors, fakeBackends } from "./fakes";

failOnConsoleErrors();

const DARK_BG = "rgb(16, 18, 20)";
const LIGHT_BG = "rgb(245, 246, 247)";

const theme = (page: import("@playwright/test").Page) =>
  page.evaluate(() => document.documentElement.dataset.theme);
const bodyBg = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test("a saved theme is applied before any script bundle runs (no flash)", async ({
  page,
}) => {
  await fakeBackends(page);
  allowConsoleError(/Failed to load resource/); // the blocked scripts
  // Stop every Next script from loading: only the inline head script can set the theme.
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/signin");

  expect(await theme(page)).toBe("light");
  expect(await bodyBg(page)).toBe(LIGHT_BG);
});

test("a saved dark choice beats a light device", async ({ page }) => {
  await fakeBackends(page);
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/signin");

  await expect.poll(() => theme(page)).toBe("dark");
  expect(await bodyBg(page)).toBe(DARK_BG);
});

test("with nothing saved the page follows the device, and follows a change", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/signin");
  await expect.poll(() => theme(page)).toBe("light");

  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => theme(page)).toBe("dark");
  expect(await bodyBg(page)).toBe(DARK_BG);
});
