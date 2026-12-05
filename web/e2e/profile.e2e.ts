import { expect, test } from "@playwright/test";

import { SHOTS, failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await fakeBackends(page);
});

test("the account menu leads to Profile", async ({ page }) => {
  await page.goto("/projects");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("link", { name: "Profile" }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Abhijit P" }),
  ).toBeVisible();
});

test("Profile shows the stats and the projects", async ({ page }) => {
  await page.goto("/profile");

  await expect(
    page.getByRole("group", { name: "Interviews done" }).getByText("7"),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Latest verdict" }).getByText("Waitlist"),
  ).toBeVisible();
  await expect(page.getByText("298 code chunks · 3 interviews")).toBeVisible();
});

test("deleting a project from Profile asks first and then removes it", async ({
  page,
}) => {
  await page.goto("/profile");
  await page.getByRole("button", { name: "Delete project" }).first().click();

  const dialog = page.getByRole("dialog", { name: "Delete this project?" });
  await expect(dialog).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/profile-delete-project.png` });
  const sent = page.waitForRequest(
    (r) => r.method() === "DELETE" && /\/projects\//.test(r.url()),
  );
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();

  expect((await sent).url()).toMatch(/\/projects\/p-ready$/);
  await expect(page.getByText("shop-api")).toHaveCount(0);
});

test("deleting the account needs the email, then asks the API and signs out", async ({
  page,
}) => {
  await page.goto("/profile");
  await page.getByRole("button", { name: /Delete account/ }).click();

  const dialog = page.getByRole("dialog", { name: "Delete your account?" });
  const confirm = dialog.getByRole("button", { name: "Delete account" });
  await expect(confirm).toBeDisabled();
  await dialog
    .getByLabel(/Type dev@example.com to confirm/)
    .fill("dev@example.com");
  await page.screenshot({ path: `${SHOTS}/profile-delete-account.png` });
  const sent = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/me/deletion-request"),
  );
  await confirm.click();

  await sent;
  await expect(page).toHaveURL(/\/signin$/);
});

for (const theme of ["light", "dark"] as const) {
  test(`choosing ${theme} applies it at once, keeps it after a reload and saves it to the account`, async ({
    page,
  }) => {
    await page.emulateMedia({
      colorScheme: theme === "light" ? "dark" : "light",
    }); // the opposite of the device
    await page.goto("/profile");
    await expect(page.getByRole("radio", { name: "System" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    const saved = page.waitForRequest(
      (r) => r.method() === "PATCH" && r.url().endsWith("/me/preferences"),
    );
    await page
      .getByRole("radio", { name: theme === "light" ? "Light" : "Dark" })
      .click();

    expect((await saved).postDataJSON()).toEqual({ theme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.screenshot({
      path: `${SHOTS}/profile-${theme}.png`,
      fullPage: true,
    });
  });
}

test("Profile keeps the one-container layout", async ({ page }) => {
  await page.goto("/profile");
  const left = async (locator: ReturnType<typeof page.locator>) =>
    Math.round((await locator.first().boundingBox())!.x);

  const account = await left(page.getByRole("region", { name: "Account" }));
  expect(await left(page.getByRole("group", { name: "Interviews done" }))).toBe(
    account,
  );
  expect(await left(page.getByRole("region", { name: "Preferences" }))).toBe(
    account,
  );
  expect(await left(page.getByRole("region", { name: "Your data" }))).toBe(
    account,
  );
});
