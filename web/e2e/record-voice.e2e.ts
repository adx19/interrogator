// Spoken answers: the page's own code runs for real; only the things a test machine lacks
// are faked: the microphone, MediaRecorder, audio decoding and the speech worker (which
// answers with the same messages as the real one).
import { type Page, expect, test } from "@playwright/test";

import { failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

type Fake = {
  mic?: "ok" | "denied" | "none";
  noRecorder?: boolean;
  silent?: boolean;
  heard?: string;
  loadFails?: boolean;
  transcribeMs?: number;
};

async function fakeVoice(page: Page, options: Fake = {}) {
  await page.addInitScript((o) => {
    const w = window as unknown as Record<string, unknown>;
    w.__cancelled = 0;
    w.__micStops = 0;
    w.__heard = o.heard ?? "It avoids duplicates in post-gress.";
    w.SpeechSynthesisUtterance = class {
      constructor(public text: string) {}
    };
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: () => undefined,
        cancel: () => ((w.__cancelled as number) += 1),
        getVoices: () => [],
      },
    });
    if (o.noRecorder) {
      Object.defineProperty(navigator, "mediaDevices", {
        value: undefined,
        configurable: true,
      });
      return;
    }
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => {
          if (o.mic === "denied")
            throw new DOMException("no", "NotAllowedError");
          if (o.mic === "none") throw new DOMException("none", "NotFoundError");
          return {
            getTracks: () => [{ stop: () => ((w.__micStops as number) += 1) }],
          };
        },
      },
    });
    w.MediaRecorder = class {
      mimeType = "audio/webm";
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {}
      stop() {
        setTimeout(() => {
          this.ondataavailable?.({ data: new Blob(["audio"]) });
          this.onstop?.();
        }, 0);
      }
    };
    w.AudioContext = class {
      decodeAudioData() {
        const length = 16000;
        const data = Float32Array.from({ length }, (_, i) =>
          o.silent ? 0 : 0.3 * Math.sin(i / 5),
        );
        return Promise.resolve({
          numberOfChannels: 1,
          sampleRate: 16000,
          getChannelData: () => data,
        });
      }
      close() {
        return Promise.resolve();
      }
    };
    w.Worker = class {
      private listeners: ((e: { data: unknown }) => void)[] = [];
      addEventListener(type: string, fn: (e: { data: unknown }) => void) {
        if (type === "message") this.listeners.push(fn);
      }
      private say(data: unknown, after = 0) {
        setTimeout(() => this.listeners.forEach((fn) => fn({ data })), after);
      }
      postMessage(m: { type: string; id?: number }) {
        if (m.type === "load") {
          if (o.loadFails)
            return this.say(
              { type: "error", stage: "load", message: "offline" },
              200,
            );
          this.say({ type: "progress", percent: 35 }, 100);
          this.say({ type: "progress", percent: 100 }, 900);
          this.say({ type: "ready" }, 950);
        } else {
          this.say(
            { type: "result", id: m.id, text: w.__heard },
            o.transcribeMs ?? 1500,
          );
        }
      }
      terminate() {}
    };
  }, options);
}

async function room(page: Page, options: Fake = {}, voiceOn = true) {
  await signIn(page);
  if (voiceOn)
    await page.addInitScript(() => localStorage.setItem("voice", "on"));
  await fakeVoice(page, options);
  await fakeBackends(page);
  await page.goto("/interviews/s-active");
  await expect(page.getByLabel("Your answer")).toBeVisible();
}

const record = (page: Page) =>
  page.getByRole("button", { name: "Record", exact: true });
const stop = (page: Page) =>
  page.getByRole("button", { name: "Stop recording" });

test("without voice mode there is no Record button", async ({ page }) => {
  await room(page, {}, false);
  await expect(record(page)).toHaveCount(0);
});

test("record, stop, transcribe: the text lands in the box, glossary applied, nothing submitted", async ({
  page,
}) => {
  const answers: string[] = [];
  page.on(
    "request",
    (r) =>
      r.method() === "POST" &&
      r.url().endsWith("/answers") &&
      answers.push(r.url()),
  );
  await room(page);

  const before = await page.evaluate(
    () => (window as never as { __cancelled: number }).__cancelled,
  );
  await record(page).click();
  await expect(page.getByText(/^Recording 0:0\d of 3:00$/)).toBeVisible();
  const after = await page.evaluate(
    () => (window as never as { __cancelled: number }).__cancelled,
  );
  expect(after).toBeGreaterThan(before); // the spoken question was stopped when recording began
  await stop(page).click();

  await expect(page.getByText(/^Transcribing… 0:0\d$/)).toBeVisible();
  await expect(page.getByLabel("Your answer")).toHaveValue(
    "It avoids duplicates in Postgres.",
  );
  await expect(page.getByText(/^Transcribing/)).toHaveCount(0);
  expect(answers).toEqual([]); // never submitted for the user
  expect(
    await page.evaluate(
      () => (window as never as { __micStops: number }).__micStops,
    ),
  ).toBe(1);
});

test("while it transcribes, typing and Submit still work", async ({ page }) => {
  await room(page, { transcribeMs: 4000 });
  await record(page).click();
  await stop(page).click();
  await expect(page.getByText(/^Transcribing…/)).toBeVisible();

  await page.getByLabel("Your answer").fill("typed meanwhile");
  await expect(
    page.getByRole("button", { name: "Submit answer" }),
  ).toBeEnabled();
  await expect(record(page)).toBeDisabled();
});

test("recording again adds to the box", async ({ page }) => {
  await room(page, { transcribeMs: 300 });
  await record(page).click();
  await stop(page).click();
  await expect(page.getByLabel("Your answer")).toHaveValue(
    "It avoids duplicates in Postgres.",
  );

  await record(page).click();
  await stop(page).click();

  await expect(page.getByLabel("Your answer")).toHaveValue(
    "It avoids duplicates in Postgres. It avoids duplicates in Postgres.",
  );
});

test("the first use shows the download progress and the cache note", async ({
  page,
}) => {
  await room(page, { transcribeMs: 300 });
  await record(page).click();

  await expect(
    page.getByRole("progressbar", { name: "Speech model download" }),
  ).toBeVisible();
  await expect(page.getByText(/kept in your browser afterwards/)).toBeVisible();
  await stop(page).click();
  await expect(page.getByLabel("Your answer")).toHaveValue(/Postgres/);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

test("a blocked microphone is said in plain words and typing works", async ({
  page,
}) => {
  await room(page, { mic: "denied" });
  await record(page).click();

  await expect(page.locator("p[role=alert]")).toHaveText(
    "Microphone access is blocked. Allow it in your browser's site settings, or type your answer.",
  );
  await page.getByLabel("Your answer").fill("typed");
  await expect(
    page.getByRole("button", { name: "Submit answer" }),
  ).toBeEnabled();
});

test("no microphone is said in plain words", async ({ page }) => {
  await room(page, { mic: "none" });
  await record(page).click();

  await expect(page.locator("p[role=alert]")).toHaveText(
    "No microphone was found. Connect one, or type your answer.",
  );
});

test("a silent recording adds nothing and says so", async ({ page }) => {
  await room(page, { silent: true });
  await record(page).click();
  await stop(page).click();

  await expect(page.locator("p[role=alert]")).toHaveText(
    /^No speech was heard/,
  );
  await expect(page.getByLabel("Your answer")).toHaveValue("");
});

test("an invented transcript on silence is dropped", async ({ page }) => {
  await room(page, { heard: " [BLANK_AUDIO]", transcribeMs: 300 });
  await record(page).click();
  await stop(page).click();

  await expect(page.locator("p[role=alert]")).toHaveText(
    /^No speech was heard/,
  );
  await expect(page.getByLabel("Your answer")).toHaveValue("");
});

test("a failed model download is said in plain words", async ({ page }) => {
  await room(page, { loadFails: true });
  await record(page).click();
  await stop(page).click();

  await expect(page.locator("p[role=alert]")).toHaveText(
    /The speech model could not be downloaded/,
  );
  await expect(page.getByLabel("Your answer")).toHaveValue("");
});

test("a browser too old to record says so and keeps typing", async ({
  page,
}) => {
  await room(page, { noRecorder: true });

  await expect(
    page.getByText(
      "This browser can't record audio here. You can still type your answer.",
    ),
  ).toBeVisible();
  await expect(record(page)).toHaveCount(0);
  await expect(page.getByLabel("Your answer")).toBeEditable();
});
