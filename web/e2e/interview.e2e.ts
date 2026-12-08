import { expect, test } from "@playwright/test";

import {
  SHOTS,
  allowConsoleError,
  failOnConsoleErrors,
  fakeBackends,
  signIn,
  tabTo,
} from "./fakes";

failOnConsoleErrors();

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("interviews lists every session with its status, score and verdict", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/interviews");

  await expect(page.getByRole("heading", { name: "Interviews" })).toBeVisible();
  await expect(page.getByText("Backend · Mid")).toHaveCount(3);
  await expect(page.getByText("78%")).toBeVisible();
  await expect(page.getByText("Pass", { exact: true })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/interviews.png`, fullPage: true });
});

test("reports lists only completed sessions", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/reports");

  await expect(page.getByRole("link", { name: /shop-api/ })).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/reports.png`, fullPage: true });
});

test("usage shows the limit cards, the reset time and recent sessions", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/usage");

  await expect(page.getByText("Interviews left today: 1 of 2")).toBeVisible();
  await expect(page.getByText("New projects left today: 2 of 5")).toBeVisible();
  await expect(page.getByText("Project places left: 1 of 5")).toBeVisible();
  await expect(
    page.getByText("Shared AI calls left today: 263 of 400"),
  ).toBeVisible();
  await expect(
    page.getByText(/^Resets \d{1,2}:\d{2} (am|pm) on \d{1,2} \w{3}$/),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Your recent sessions" }),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/usage.png`, fullPage: true });
});

test("the project panel lists the project's sessions", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/projects");
  await page.getByRole("button", { name: /shop-api/ }).click();

  const panel = page.getByRole("complementary", { name: "shop-api details" });
  await expect(panel.getByRole("link", { name: /Backend · Mid/ })).toHaveCount(
    3,
  );
});

test("start interview: role, level, briefing, then enter", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/interviews/new?project=p-ready");

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Which role are you interviewing for?",
    }),
  ).toBeVisible();
  // The profile's defaults (Backend, Junior) are already chosen.
  await expect(page.getByRole("radio", { name: /Backend/ })).toBeChecked();
  await page.getByRole("radio", { name: /Frontend/ }).check();
  await page.screenshot({ path: `${SHOTS}/start-role.png`, fullPage: true });
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByRole("radio", { name: /Junior/ })).toBeChecked();
  await page.getByRole("radio", { name: /^Mid/ }).check();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("radio", { name: /Frontend/ })).toBeChecked(); // Back keeps it
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("radio", { name: /^Mid/ })).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();

  await expect(page.getByText("Frontend · Mid · shop-api")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Before you go in" }),
  ).toBeVisible();
  await expect(
    page.getByRole("main").getByText("1 of 2 interviews left today"),
  ).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/start-interview.png`,
    fullPage: true,
  });

  const sent = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/sessions"),
  );
  await page.getByRole("button", { name: "Enter the interview" }).click();
  expect((await sent).postDataJSON()).toMatchObject({
    role: "frontend",
    level: "mid",
  });
  await expect(page).toHaveURL(/\/interviews\/s-active$/);
});

test("start interview: the daily limit shows the notice", async ({ page }) => {
  await fakeBackends(page, { sessionsToday: 2 });
  await page.goto("/interviews/new?project=p-ready");

  await expect(page.getByText("You've used today's 2 sessions")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Review last report" }),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/start-limit.png`, fullPage: true });
});

test("interview: chat, panel, keyboard to Submit answer, and the leave warning", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-active");

  await expect(page.getByText("Question 2 of 8 · Caching")).toBeVisible();
  await expect(page.getByText("app/cache.py:12-40")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/interview.png`, fullPage: true });

  const warns = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(warns).toBe(true);

  await tabTo(page, "textbox", "Your answer");
  await page.keyboard.type("It checks the timestamp against the TTL.");
  await tabTo(page, "button", "Submit answer");
  await expect(
    page.getByRole("button", { name: "Submit answer" }),
  ).toBeEnabled();
});

test("interview: Ctrl+Enter submits the answer", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-active");
  await page
    .getByLabel("Your answer")
    .fill("It checks the timestamp against the TTL.");

  const sent = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      request.url().endsWith("/sessions/s-active/answers"),
  );
  await page.keyboard.press("Control+Enter");
  expect((await sent).postDataJSON()).toMatchObject({
    text: "It checks the timestamp against the TTL.",
  });
});

test("interview: leaving asks for confirmation", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-active");
  await page.getByRole("button", { name: "Leave session" }).click();

  await expect(
    page.getByRole("dialog", { name: "Leave this session?" }),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/interview-leave.png` });
});

test("interview: a busy interviewer shows the message and Try again", async ({
  page,
}) => {
  allowConsoleError(/status of 503/); // Chrome itself logs the faked 503
  await fakeBackends(page);
  await page.goto("/interviews/s-busy");

  await expect(
    page.getByText("The interviewer is busy. Try again in a minute."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/interview-busy.png`,
    fullPage: true,
  });
});

test("bug fix: symptom, editor and keyboard to Submit fix", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-bugfix");

  await expect(page.getByText("Question 8 of 8 · Bug fix")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Fix the bug" }),
  ).toBeVisible();
  const editor = page.getByLabel("Code editor for app/limits.py");
  await expect(editor).toHaveValue(/if today < 5:/);
  await page.screenshot({ path: `${SHOTS}/bugfix.png`, fullPage: true });

  await tabTo(page, "button", "Submit fix");
  await expect(page.getByRole("button", { name: "Submit fix" })).toBeFocused();
});

test("report: verdict, metrics, bars and answers", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-done/report");

  await expect(
    page.getByRole("region", { name: "Predicted outcome" }),
  ).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Overall" }).getByText("78%"),
  ).toBeVisible();
  await page.getByText("Q2 · Caching").click();
  await expect(page.getByText(/Flagged/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/report.png`, fullPage: true });
});

test("report: an abandoned session has no verdict", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-gone/report");

  await expect(
    page.getByText(/This session was closed after 30 minutes/),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Predicted outcome" }),
  ).toHaveCount(0);
  await page.screenshot({
    path: `${SHOTS}/report-abandoned.png`,
    fullPage: true,
  });
});

test("bug fix: Edit, Your changes with the diff, Reset, and Submit fix", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-bugfix");
  const editor = page.getByLabel("Code editor for app/limits.py");
  await expect(page.getByText("No changes yet")).toBeVisible();

  await editor.fill(
    "def can_create(today, total):\n    if today <= 5:\n        return True\n    return False",
  );
  await expect(page.getByText("1 line changed")).toBeVisible();
  await page.getByRole("tab", { name: "Your changes" }).click();

  const region = page.getByRole("region", { name: "Your changes" });
  await expect(region.locator('[data-type="remove"]')).toHaveCount(1);
  await expect(region.locator('[data-type="add"]')).toHaveCount(1);
  await expect(region.locator('[data-type="remove"]')).toContainText(
    "if today < 5:",
  );
  await expect(region.locator('[data-type="add"]')).toContainText(
    "if today <= 5:",
  );
  await expect(editor).toHaveCount(0);
  // Code must read as typed: "<=" is two characters, not one "≤" glyph.
  await expect(region).toHaveCSS("font-variant-ligatures", "none");
  await page.screenshot({ path: `${SHOTS}/bugfix-diff.png`, fullPage: true });

  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByText("No changes yet")).toBeVisible();
  await expect(region.locator('[data-type="remove"]')).toHaveCount(0);
  await page.getByRole("tab", { name: "Edit" }).click();
  await expect(editor).toHaveValue(/if today < 5:/);
  await expect(editor).toHaveCSS("font-variant-ligatures", "none");

  await editor.fill("def can_create(today, total):\n    return today < 5");
  await page.getByRole("tab", { name: "Your changes" }).click();
  const sent = page.waitForRequest(
    (r) =>
      r.method() === "POST" && r.url().endsWith("/sessions/s-bugfix/answers"),
  );
  await page.getByRole("button", { name: "Submit fix" }).click();
  expect((await sent).postDataJSON()).toMatchObject({
    text: "def can_create(today, total):\n    return today < 5",
  });
});

test("bug fix: deleting all the code shows it removed and Submit fix is off", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-bugfix");

  await page.getByLabel("Code editor for app/limits.py").fill("");
  await page.getByRole("tab", { name: "Your changes" }).click();

  await expect(page.getByText("4 lines changed")).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Your changes" })
      .locator('[data-type="remove"]'),
  ).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Submit fix" })).toBeDisabled();
});

test("report: a waitlist says what would move it to Pass", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/interviews/s-wait/report");

  const verdict = page.getByRole("region", { name: "Predicted outcome" });
  await expect(
    verdict.getByRole("heading", { name: "Waitlist" }),
  ).toBeVisible();
  await expect(
    verdict.getByText(
      "To move to Pass: raise your overall score to 75% or higher (now 68%) and raise Caching to 55% or higher (now 45%).",
    ),
  ).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/report-waitlist.png`,
    fullPage: true,
  });
});

test("report: a pass has no move to Pass line, and neither does an abandoned session", async ({
  page,
}) => {
  await fakeBackends(page);
  for (const id of ["s-done", "s-gone"]) {
    await page.goto(`/interviews/${id}/report`);
    await expect(page.getByRole("heading", { name: "By topic" })).toBeVisible();
    await expect(page.getByText(/To move to Pass/)).toHaveCount(0);
  }
});

test("the nav leads to the Interviews and Reports lists", async ({ page }) => {
  await fakeBackends(page);
  await page.goto("/projects");
  const nav = page.getByRole("navigation", { name: "Main" });

  await nav.getByRole("link", { name: "Interviews" }).click();
  await expect(page).toHaveURL(/\/interviews$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Interviews" }),
  ).toBeVisible();
  // Every session: running, finished and abandoned.
  await expect(page.getByText("In progress")).toBeVisible();
  await expect(page.getByText("Abandoned")).toBeVisible();

  await nav.getByRole("link", { name: "Reports" }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Reports" }),
  ).toBeVisible();
  // Finished sessions only.
  const rows = page.locator("main ul a:visible");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Completed");
  await expect(
    page.getByText("Abandoned").filter({ visible: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("In progress").filter({ visible: true }),
  ).toHaveCount(0);
});

test("a project card shows the result of its last finished interview", async ({
  page,
}) => {
  await fakeBackends(page);
  await page.goto("/projects");

  await expect(page.getByRole("button", { name: /shop-api/ })).toContainText(
    "Last: Pass, 78%",
  );
  await expect(
    page.getByRole("button", { name: /portfolio/ }),
  ).not.toContainText("Last:");
  await page.screenshot({
    path: `${SHOTS}/projects-last-result.png`,
    fullPage: true,
  });
});
