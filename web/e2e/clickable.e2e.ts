// Nothing may sit on top of a page's buttons and links: at the centre of every visible
// control, the element the browser would click must be the control itself (or inside it).
import { type Page, expect, test } from "@playwright/test";

import { failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

/** The controls that something else covers, as "name -> covered by". */
async function covered(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const blocked: string[] = [];
    const controls = document.querySelectorAll<HTMLElement>(
      "a[href], button, input, select, textarea, summary, [role=radio]",
    );
    for (const el of controls) {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (
        box.width === 0 ||
        box.height === 0 ||
        style.visibility === "hidden" ||
        el.closest("[hidden], dialog:not([open])")
      )
        continue;
      el.scrollIntoView({ block: "center" });
      const rect = el.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const top = document.elementFromPoint(x, y);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) {
        const name = (
          el.getAttribute("aria-label") ||
          el.textContent ||
          el.tagName
        )
          .trim()
          .slice(0, 30);
        blocked.push(
          `${name} -> ${top.tagName.toLowerCase()}.${top.className}`,
        );
      }
    }
    return blocked;
  });
}

const PAGES = [
  { name: "ingestion (ready)", path: "/projects/p-ready" },
  { name: "ingestion (failed)", path: "/projects/p-failed" },
  { name: "ingestion (running)", path: "/projects/p-embedding" },
  { name: "ingestion (queued)", path: "/projects/p-queued" },
  { name: "projects", path: "/projects" },
  { name: "start interview", path: "/interviews/new?project=p-ready" },
  { name: "interviews", path: "/interviews" },
  { name: "reports", path: "/reports" },
  { name: "usage", path: "/usage" },
  { name: "profile", path: "/profile" },
  { name: "report", path: "/interviews/s-done/report" },
  { name: "interview", path: "/interviews/s-active" },
  { name: "bug fix", path: "/interviews/s-bugfix" },
];

for (const { name, path } of PAGES) {
  test(`nothing covers the controls on ${name}`, async ({ page }) => {
    await signIn(page);
    await fakeBackends(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");

    expect(await covered(page)).toEqual([]);
  });
}

// A modal <dialog> that is still open makes the whole page behind it unclickable, even when
// it can't be seen (the previous page can stay mounted but hidden). So after a dialog's
// action navigates away, no modal dialog may remain.
const noModal = (page: Page) =>
  expect(page.locator("dialog:modal")).toHaveCount(0);

test("after adding a project, the Ingestion page is clickable", async ({
  page,
}) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/projects");

  await page.getByRole("button", { name: "+ New project" }).first().click();
  await page
    .getByLabel("Repository URL")
    .fill("https://github.com/octo/notes-app");
  await page.getByLabel("I understand and accept").check();
  await page.getByRole("button", { name: "Upload" }).click();

  await expect(page).toHaveURL(/\/projects\/p-queued$/);
  await expect(page.getByRole("heading", { name: "Ingestion" })).toBeVisible();
  await noModal(page);
  expect(await covered(page)).toEqual([]);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Projects" })
    .click();
  await expect(page).toHaveURL(/\/projects$/);
});

test("after deleting a project from its Ingestion page, Projects is clickable", async ({
  page,
}) => {
  await signIn(page);
  await fakeBackends(page);
  await page.goto("/projects/p-ready");

  await page.getByRole("button", { name: "Delete project" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete", exact: true })
    .click();

  await expect(page).toHaveURL(/\/projects$/);
  await noModal(page);
  expect(await covered(page)).toEqual([]);
  await page.getByRole("button", { name: "+ New project" }).first().click();
  await expect(page.getByRole("dialog", { name: "New project" })).toBeVisible();
});

for (const [name, id] of [
  ["ready", "p-ready"],
  ["failed", "p-failed"],
] as const) {
  test(`the Ingestion page (${name}) really responds to clicks`, async ({
    page,
  }) => {
    await signIn(page);
    await fakeBackends(page);
    await page.goto(`/projects/${id}`);
    await expect(
      page.getByRole("heading", { name: "Ingestion" }),
    ).toBeVisible();

    // The top nav.
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Projects" })
      .click();
    await expect(page).toHaveURL(/\/projects$/);
    await page.goBack();

    // Delete project opens its dialog, and Cancel closes it again.
    await page.getByRole("button", { name: "Delete project" }).click();
    await expect(
      page.getByRole("dialog", { name: "Delete this project?" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await noModal(page);

    // The page's own action.
    if (id === "p-ready") {
      await page.getByRole("link", { name: "Start interview" }).click();
      await expect(page).toHaveURL(/\/interviews\/new\?project=p-ready$/);
    } else {
      await page.getByRole("link", { name: "Upload a zip instead" }).click();
      await expect(page).toHaveURL(/\/projects\?new=zip/);
    }
  });
}
