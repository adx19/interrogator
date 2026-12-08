// Sharing a report by link: the owner makes and turns off the link on the report page;
// anyone opens it signed out, in the light theme, without the owner's account around it.
import { expect, test } from "@playwright/test";

import {
  SHARE_TOKEN,
  SHOTS,
  allowConsoleError,
  failOnConsoleErrors,
  fakeBackends,
  signIn,
} from "./fakes";

failOnConsoleErrors();

test("the owner makes a link, sees it once, and turns it off", async ({
  page,
}) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/interviews/s-wait/report");

  await page.getByRole("button", { name: "Share" }).click();
  const link = page.getByLabel("Share link");
  await expect(link).toHaveValue(new RegExp(`/r#${SHARE_TOKEN}$`));
  await page.screenshot({ path: `${SHOTS}/share-link.png` });

  await page.reload();
  await expect(page.getByText(/can't be shown again/)).toBeVisible();
  await expect(page.getByLabel("Share link")).toHaveCount(0);

  await page.getByRole("button", { name: "Turn off link" }).click();
  await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
});

test("an unfinished report has no Share button", async ({ page }) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/interviews/s-gone/report"); // abandoned

  await expect(page.getByRole("heading", { name: "Report" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Share" })).toHaveCount(0);
});

test("a signed-out visitor reads the shared report in the light theme, with no account around it", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" }); // the visitor's system is dark
  await fakeBackends(page); // no sign-in
  const response = await page.goto(`/r#${SHARE_TOKEN}`);

  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(
    page.getByRole("heading", { name: "Shared practice report" }),
  ).toBeVisible();
  await expect(page.getByText("Waitlist", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Why is the cache cleared on write?"),
  ).toBeVisible();
  await expect(page.getByText("Practise weak topics")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Projects" })).toHaveCount(0);
  // Light colours on a dark system: the page's own background is the light token.
  const background = await page
    .locator(".theme-light")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(background).toBe("rgb(245, 246, 247)");
  await page.screenshot({ path: `${SHOTS}/shared-report.png`, fullPage: true });
});

test("the token never reaches a server address: the page asks for /shared with a header", async ({
  page,
}) => {
  await fakeBackends(page);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(`/r#${SHARE_TOKEN}`);
  await expect(page.getByText("Waitlist", { exact: true })).toBeVisible(); // loaded

  expect(requests.filter((url) => url.includes(SHARE_TOKEN))).toEqual([]);
  expect(requests.some((url) => url.endsWith("/shared"))).toBe(true);
});

test("a turned off link says so plainly", async ({ page }) => {
  allowConsoleError(/status of 404/);
  await fakeBackends(page);
  await page.goto(`/r#${"x".repeat(43)}`);

  await expect(
    page.getByText("This link does not exist or was turned off."),
  ).toBeVisible();
});
