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

test("Profile shows the stats, the projects and the disabled deletes", async ({
  page,
}) => {
  await page.goto("/profile");

  await expect(
    page.getByRole("group", { name: "Interviews done" }).getByText("7"),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Latest verdict" }).getByText("Waitlist"),
  ).toBeVisible();
  await expect(page.getByText("298 code chunks · 3 interviews")).toBeVisible();
  for (const button of await page
    .getByRole("button", { name: "Delete project" })
    .all())
    await expect(button).toBeDisabled();
  await expect(
    page.getByRole("button", { name: /Delete account/ }),
  ).toBeDisabled();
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
