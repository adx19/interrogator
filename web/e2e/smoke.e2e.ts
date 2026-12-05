import { expect, test } from "@playwright/test";

import {
  SHOTS,
  failOnConsoleErrors,
  fakeBackends,
  signIn,
  tabTo,
} from "./fakes";

failOnConsoleErrors();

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
  await expect(page.getByText("1 of 2 interviews left today")).toBeVisible();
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

test("projects on a phone wrap the top bar above the list", async ({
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
  await fakeBackends(page, { projects: [] });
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

  await tabTo(page, "button", "+ New project");
  await page.keyboard.press("Enter");
  await tabTo(page, "checkbox", "I understand and accept");
  await page.keyboard.press("Space");
  await tabTo(page, "button", "Upload");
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
