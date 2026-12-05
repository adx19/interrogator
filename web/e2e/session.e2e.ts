// A whole interview against the faked API (the interviewer and the judge are not called):
// answering to the end, a refresh in the middle, leaving, and answers that are not allowed.
import { expect, test } from "@playwright/test";

import { SHOTS, failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await fakeBackends(page);
});

async function answer(page: import("@playwright/test").Page, text: string) {
  await page.getByLabel("Your answer").fill(text);
  await page.keyboard.press("Control+Enter");
}

test("a whole session: eight answers lead to the report", async ({ page }) => {
  await page.goto("/interviews/s-live");

  for (let n = 1; n <= 8; n++) {
    await expect(
      page.getByText(new RegExp(`^Question ${n} of 8`)),
    ).toBeVisible();
    await expect(
      page.getByRole("group", { name: `Progress: question ${n} of 8` }),
    ).toBeVisible();
    await answer(page, `My answer to question ${n}.`);
  }

  await expect(page).toHaveURL(/\/interviews\/s-live\/report$/);
  await expect(
    page.getByRole("region", { name: "Predicted outcome" }),
  ).toBeVisible();
  await expect(page.getByText("Q8 ·")).toBeVisible();
});

test("a refresh in the middle picks up at the same question with the earlier answers kept", async ({
  page,
}) => {
  await page.goto("/interviews/s-live");
  for (let n = 1; n <= 3; n++) {
    await expect(
      page.getByText(new RegExp(`^Question ${n} of 8`)),
    ).toBeVisible();
    await answer(page, `Answer number ${n}.`);
  }
  await expect(page.getByText(/^Question 4 of 8/)).toBeVisible();

  await page.reload();

  await expect(page.getByText(/^Question 4 of 8/)).toBeVisible();
  await expect(page.getByLabel("Your answer")).toHaveValue(""); // the unsent text is not kept
  await page.getByRole("button", { name: "Earlier answers" }).click();
  for (let n = 1; n <= 3; n++)
    await expect(page.getByText(`Answer number ${n}.`)).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/session-refreshed.png`,
    fullPage: true,
  });
});

test("leaving asks first, can be cancelled, and then ends the session with no verdict", async ({
  page,
}) => {
  await page.goto("/interviews/s-live");
  await answer(page, "One answer before leaving.");
  await expect(page.getByText(/^Question 2 of 8/)).toBeVisible();

  await page.getByRole("button", { name: "Leave session" }).click();
  const dialog = page.getByRole("dialog", { name: "Leave this session?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/interviews\/s-live$/); // still here

  await page.getByRole("button", { name: "Leave session" }).click();
  const abandoned = page.waitForRequest((r) =>
    r.url().endsWith("/sessions/s-live/abandon"),
  );
  await dialog.getByRole("button", { name: "Leave session" }).click();

  await abandoned;
  await expect(page).toHaveURL(/\/interviews\/s-live\/report$/);
  await expect(
    page.getByRole("region", { name: "Predicted outcome" }),
  ).toHaveCount(0);
  await expect(page.getByText(/This session was closed/)).toBeVisible();
});

test("an empty or blank answer cannot be sent", async ({ page }) => {
  await page.goto("/interviews/s-live");
  const submit = page.getByRole("button", { name: "Submit answer" });
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/answers"))
      posts.push(r.url());
  });

  await expect(submit).toBeDisabled();
  await page.getByLabel("Your answer").focus();
  await page.keyboard.press("Control+Enter");
  await page.getByLabel("Your answer").fill("   \n  ");
  await expect(submit).toBeDisabled();
  await page.keyboard.press("Control+Enter");

  await page.waitForTimeout(300);
  expect(posts).toEqual([]);
  await expect(page.getByText(/^Question 1 of 8/)).toBeVisible();
});

test("the 4,000 character limit stops the answer box", async ({ page }) => {
  await page.goto("/interviews/s-live");
  await page.getByLabel("Your answer").fill("x".repeat(4100));

  await expect(page.getByText("4,000 / 4,000")).toBeVisible();
});
