import { expect, test } from "@playwright/test";

import { SHOTS, failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

test("signed-out visitors see Home, and Log in leads to sign-in", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/");

  await expect(
    page.getByRole("heading", { level: 1, name: /Sit the interview/ }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.screenshot({ path: `${SHOTS}/home.png`, fullPage: true });
  await page.getByRole("banner").getByRole("link", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/signin$/);
});

test("signed-in users go from Home to Projects", async ({ page }) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/");

  await expect(page).toHaveURL(/\/projects$/);
});

test("the signed-in shell shows the nav, the counter and the account menu", async ({
  page,
}) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/projects");

  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link", { name: "Projects" })).toBeVisible();
  await expect(nav.getByRole("link")).toHaveText([
    "Projects",
    "Interviews",
    "Reports",
  ]);
  await expect(nav.getByRole("link", { name: "Usage" })).toHaveCount(0);
  await expect(page.getByText("1 of 2 interviews left today")).toBeVisible();

  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("link", { name: "Profile" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/shell-menu.png` });
});

test("the shell and Home follow a saved theme", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  await fakeBackends(page);
  await page.goto("/");

  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.screenshot({ path: `${SHOTS}/home-light.png`, fullPage: true });
});

test("the logo on the sign-in page leads to Home for a signed-out visitor", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/signin");

  await page.getByRole("link", { name: "Interrogator" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { level: 1, name: /Sit the interview/ }),
  ).toBeVisible();
});

test("the logo in the top bar goes to Home, which sends a signed-in user to Projects", async ({
  page,
}) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/profile");

  await page.getByRole("link", { name: "Interrogator" }).click();

  await expect(page).toHaveURL(/\/projects$/);
});

test("Home leads to the data notice, which a signed-out visitor can read", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/");

  await page.getByRole("link", { name: "Read the data notice" }).click();

  await expect(page).toHaveURL(/\/privacy$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Data notice" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "removed when the processing worker next runs, which can take a while",
    ),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/privacy.png`, fullPage: true });
  await page
    .getByRole("contentinfo")
    .getByRole("link", { name: "Data notice" })
    .click();
  await expect(page).toHaveURL(/\/privacy$/);
  await page.getByRole("link", { name: "Interrogator" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("the sign-in page links its data notice", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/signin");

  await page.getByRole("link", { name: "data notice" }).click();

  await expect(page).toHaveURL(/\/privacy$/);
});
