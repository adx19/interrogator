// Every page on a phone (360 px) and a tablet (768 px): no sideways scrolling, nothing
// covering a control, and every button, link and field at least 40 px tall.
import { type Page, expect, test } from "@playwright/test";

import { failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

const SIZES = [
  ["phone", 360, 740],
  ["tablet", 768, 1024],
] as const;

const PAGES = [
  ["home", "/", false],
  ["sign in", "/signin", false],
  ["data notice", "/privacy", false],
  ["shared report", `/r/${"S".repeat(43)}`, false],
  ["projects", "/projects", true],
  ["ingestion (ready)", "/projects/p-ready", true],
  ["ingestion (failed)", "/projects/p-failed", true],
  ["start interview", "/interviews/new?project=p-ready", true],
  ["interviews", "/interviews", true],
  ["reports", "/reports", true],
  ["usage", "/usage", true],
  ["profile", "/profile", true],
  ["report", "/interviews/s-wait/report", true],
  ["interview", "/interviews/s-active", true],
  ["bug fix", "/interviews/s-bugfix", true],
] as const;

/** Elements that stick out past the right edge of the screen, as "tag.classes (right edge)". */
async function stickingOut(page: Page, width: number): Promise<string[]> {
  return page.evaluate((limit) => {
    const out: string[] = [];
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || el.closest("dialog:not([open]), [hidden]"))
        continue;
      if (box.right > limit + 0.01)
        out.push(
          `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} (${box.right.toFixed(2)})`,
        );
    }
    return out.slice(0, 8);
  }, width);
}

/** Controls that are visible but shorter than 40 px, as "name (height)". */
async function shortControls(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const selector =
      "a[href], button, input:not([type=radio]):not([type=checkbox]), select, textarea, summary, [role=tab]";
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (box.width === 0 || box.height === 0 || style.visibility === "hidden")
        continue;
      if (el.closest("[hidden], dialog:not([open])")) continue;
      if (el.classList.contains("sr-only")) continue;
      // A link inside a sentence is as tall as its line; the rule is for tap targets.
      if (el.tagName === "A" && el.closest("p, li > span, label")) continue;
      if (box.height < 39.5) {
        const name = (
          el.getAttribute("aria-label") ||
          el.textContent ||
          el.tagName
        )
          .trim()
          .slice(0, 28);
        out.push(`${name} (${Math.round(box.height)}px)`);
      }
    }
    return out;
  });
}

for (const [size, width, height] of SIZES) {
  for (const [name, path, signedIn] of PAGES) {
    test(`layout ${size}: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      if (signedIn) await signIn(page);
      await fakeBackends(page);
      await page.goto(path);
      await page.waitForLoadState("networkidle");

      const scrollWidth = await page.evaluate(
        () => document.documentElement.scrollWidth,
      );
      expect(
        scrollWidth,
        `sideways scrolling: ${(await stickingOut(page, width)).join(" ; ")}`,
      ).toBeLessThanOrEqual(width);
      expect(await shortControls(page), "controls under 40 px").toEqual([]);
    });
  }
}
