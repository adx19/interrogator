// Voice mode, read aloud: a fake speech engine records what the page asks it to say.
import { type Page, expect, test } from "@playwright/test";

import { failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

const QUESTION =
  "How does app/cache.py decide when a cached project list is stale?";
// What the voice says: the screen keeps the question as written.
const SPOKEN =
  "How does cache dot py in app decide when a cached project list is stale?";

/** Installs a fake speechSynthesis; window.__spoken lists what was spoken, in order. */
async function fakeSpeech(page: Page, { supported = true } = {}) {
  await page.addInitScript((on) => {
    const w = window as unknown as Record<string, unknown>;
    w.__spoken = [] as string[];
    if (!on) {
      Object.defineProperty(window, "speechSynthesis", {
        value: undefined,
        configurable: true,
      });
      return;
    }
    w.SpeechSynthesisUtterance = class {
      voice: unknown = null;
      lang = "";
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(public text: string) {}
    };
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: (u: { text: string }) => (w.__spoken as string[]).push(u.text),
        cancel: () => undefined,
        getVoices: () => [],
      },
    });
  }, supported);
}

const spoken = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);

test("off by default: the question is not read, and the switch is off", async ({
  page,
}) => {
  await signIn(page);
  await fakeSpeech(page);
  await fakeBackends(page);
  await page.goto("/interviews/s-active");

  await expect(page.getByRole("heading", { name: QUESTION })).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Voice mode" }),
  ).toHaveAttribute("aria-checked", "false");
  await expect(
    page.getByRole("button", { name: "Replay question" }),
  ).toHaveCount(0);
  expect(await spoken(page)).toEqual([]);
});

test("turned on, the question is read aloud, can be replayed, and the choice is remembered", async ({
  page,
}) => {
  await signIn(page);
  await fakeSpeech(page);
  await fakeBackends(page);
  await page.goto("/interviews/s-active");
  await page.getByRole("switch", { name: "Voice mode" }).click();

  await expect.poll(() => spoken(page)).toEqual([SPOKEN]);
  await page.getByRole("button", { name: "Replay question" }).click();
  await expect.poll(() => spoken(page)).toEqual([SPOKEN, SPOKEN]);

  await page.reload(); // same device: still on, reads again
  await expect(
    page.getByRole("switch", { name: "Voice mode" }),
  ).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => spoken(page)).toEqual([SPOKEN]);
});

test("the bug-fix step stays text only", async ({ page }) => {
  await signIn(page);
  await page.addInitScript(() => localStorage.setItem("voice", "on"));
  await fakeSpeech(page);
  await fakeBackends(page);
  await page.goto("/interviews/s-bugfix");

  await expect(
    page.getByRole("heading", { name: "Fix the bug" }),
  ).toBeAttached();
  await expect(page.getByRole("switch", { name: "Voice mode" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Replay question" }),
  ).toHaveCount(0);
  expect(await spoken(page)).toEqual([]);
});

test("the Start briefing has the switch, and it is the same setting as the room's", async ({
  page,
}) => {
  await signIn(page);
  await fakeSpeech(page);
  await fakeBackends(page);
  await page.goto("/interviews/new?project=p-ready");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(
    page.getByRole("heading", { name: "Before you go in" }),
  ).toBeVisible();

  await page.getByRole("switch", { name: "Voice mode" }).click();
  await expect(
    page.getByRole("switch", { name: "Voice mode" }),
  ).toHaveAttribute("aria-checked", "true");

  await page.goto("/interviews/s-active");
  await expect.poll(() => spoken(page)).toEqual([SPOKEN]);
});

test("a browser without speech says so and stays off", async ({ page }) => {
  await signIn(page);
  await fakeSpeech(page, { supported: false });
  await fakeBackends(page);
  await page.goto("/interviews/s-active");

  await page.getByRole("switch", { name: "Voice mode" }).click();

  await expect(
    page.getByText(
      "This browser can't read questions aloud. You can still read and type.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("switch", { name: "Voice mode" }),
  ).toHaveAttribute("aria-checked", "false");
  await expect(
    page.getByRole("button", { name: "Replay question" }),
  ).toHaveCount(0);
});
