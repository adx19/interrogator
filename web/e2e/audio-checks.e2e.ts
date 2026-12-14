// The audio checks on the Start briefing. The page's own code runs for real; only what a
// test machine lacks is faked: speech output, the microphones (with a level we control),
// MediaRecorder, audio decoding and the speech worker.
import AxeBuilder from "@axe-core/playwright";
import { type Page, expect, test } from "@playwright/test";

import { failOnConsoleErrors, fakeBackends, signIn } from "./fakes";

failOnConsoleErrors();

const SENTENCE =
  "Postgres uses a unique index to stop two requests creating the same code.";

type Fake = {
  mic?: "ok" | "denied";
  heard?: string;
};

async function fakeAudio(page: Page, options: Fake = {}) {
  await page.addInitScript((o) => {
    const w = window as unknown as Record<string, unknown>;
    w.__spoken = [] as string[];
    w.__asked = [] as unknown[];
    w.__micStops = 0;
    w.__level = 0.05; // what the fake microphone "hears"
    w.__heard =
      o.heard ??
      "Postgres uses a unique index to stop two requests creating the same code.";
    w.SpeechSynthesisUtterance = class {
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
    const devices = [
      { deviceId: "mac", label: "MacBook Pro Microphone", kind: "audioinput" },
      {
        deviceId: "bt",
        label: "Headset (Hands-Free AG Audio)",
        kind: "audioinput",
      },
      { deviceId: "spk", label: "Speakers", kind: "audiooutput" },
    ];
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        enumerateDevices: async () => devices,
        getUserMedia: async (constraints: {
          audio?: { deviceId?: { exact?: string; ideal?: string } } | boolean;
        }) => {
          (w.__asked as unknown[]).push(constraints);
          if (o.mic === "denied")
            throw new DOMException("no", "NotAllowedError");
          const wanted =
            typeof constraints.audio === "object"
              ? (constraints.audio.deviceId?.exact ??
                constraints.audio.deviceId?.ideal)
              : undefined;
          const id = wanted ?? "mac";
          const track = {
            label: devices.find((d) => d.deviceId === id)?.label ?? "",
            stop: () => ((w.__micStops as number) += 1),
            getSettings: () => ({ deviceId: id }),
          };
          return { getTracks: () => [track], getAudioTracks: () => [track] };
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
      resume() {
        return Promise.resolve();
      }
      createMediaStreamSource() {
        return { connect: () => undefined };
      }
      createAnalyser() {
        return {
          fftSize: 1024,
          getFloatTimeDomainData: (buffer: Float32Array) =>
            buffer.fill(w.__level as number),
        };
      }
      decodeAudioData() {
        const data = Float32Array.from(
          { length: 16000 },
          (_, i) => 0.3 * Math.sin(i / 5),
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
        if (m.type === "load") this.say({ type: "ready" }, 50);
        else this.say({ type: "result", id: m.id, text: w.__heard }, 100);
      }
      terminate() {}
    };
  }, options);
}

async function briefing(page: Page, options: Fake = {}, voiceOn = true) {
  await signIn(page);
  if (voiceOn)
    await page.addInitScript(() => localStorage.setItem("voice", "on"));
  await fakeAudio(page, options);
  await fakeBackends(page);
  await page.goto("/interviews/new?project=p-ready");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(
    page.getByRole("heading", { name: "Before you go in" }),
  ).toBeVisible();
}

const spoken = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken);
const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __asked: unknown[] }).__asked);
const micStops = (page: Page) =>
  page.evaluate(() => (window as unknown as { __micStops: number }).__micStops);
const setLevel = (page: Page, level: number) =>
  page.evaluate(
    (value) => ((window as unknown as { __level: number }).__level = value),
    level,
  );

test("the listening check is there with Voice mode off, speaks the sentence and can be finished", async ({
  page,
}) => {
  await briefing(page, {}, false);

  await expect(
    page.getByRole("heading", { name: "Listening check" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Microphone check" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "I heard it" })).toBeDisabled();

  await page.getByRole("button", { name: "Play test sentence" }).click();
  expect(await spoken(page)).toEqual([
    "This is a test of the interviewer's voice. If you can hear it clearly, choose I heard it.",
  ]);
  await page.getByRole("button", { name: "Play again" }).click();
  expect(await spoken(page)).toHaveLength(2);
  await page.getByRole("button", { name: "I heard it" }).click();
  await expect(page.getByText("Listening check done.")).toBeVisible();
});

test("Can't hear it? shows three tips, and the check can be skipped", async ({
  page,
}) => {
  await briefing(page, {}, false);

  await page.getByRole("button", { name: "Can't hear it?" }).click();
  const tips = page
    .getByRole("heading", { name: "Listening check" })
    .locator("xpath=..")
    .getByRole("listitem");
  await expect(tips).toHaveCount(3);
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByText("Listening check skipped.")).toBeVisible();
});

test("the microphone check needs Voice mode, and neither check blocks entering", async ({
  page,
}) => {
  await briefing(page, {}, false);
  await expect(
    page.getByRole("heading", { name: "Microphone check" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Enter the interview" }),
  ).toBeEnabled();

  await page.getByRole("switch", { name: "Voice mode" }).click();
  await expect(
    page.getByRole("heading", { name: "Microphone check" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Enter the interview" }),
  ).toBeEnabled();
});

test("choose a microphone, watch the level, hear a Bluetooth warning, remember the choice", async ({
  page,
}) => {
  await briefing(page);
  await page.getByRole("button", { name: "Check microphone" }).click();

  const picker = page.getByRole("combobox", { name: "Microphone" });
  await expect(picker.getByRole("option")).toHaveText([
    "MacBook Pro Microphone",
    "Headset (Hands-Free AG Audio)",
  ]); // outputs are not listed
  const meter = page.getByRole("meter", { name: "Microphone level" });
  await expect
    .poll(async () => Number(await meter.getAttribute("aria-valuenow")))
    .toBeGreaterThan(20); // the fake hears 0.05

  const warning =
    "Bluetooth headset mics switch to low call quality and transcribe badly. Use your laptop or a wired mic for best results.";
  await expect(page.getByText(warning)).toHaveCount(0);
  await picker.selectOption("bt");
  await expect(page.getByText(warning)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("mic"))).toBe("bt");
  expect(await asked(page)).toEqual([
    { audio: true },
    { audio: { deviceId: { exact: "bt" } } },
  ]);
});

test("Too quiet shows when the level stays under the threshold, and goes when it rises", async ({
  page,
}) => {
  await briefing(page);
  await setLevel(page, 0.0005);
  await page.getByRole("button", { name: "Check microphone" }).click();

  const quiet = page.getByText(
    "Too quiet. Speak up, move closer or raise the input volume.",
  );
  await expect(quiet).toBeVisible({ timeout: 6000 });
  await setLevel(page, 0.05);
  await expect(quiet).toHaveCount(0);
});

test("read the sentence: the transcript, a green match and advice, and the microphone is released", async ({
  page,
}) => {
  await briefing(page);
  await page.getByRole("button", { name: "Check microphone" }).click();
  await expect(page.getByText(SENTENCE, { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Record the sentence" }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  const result = page.getByRole("region", { name: "Check result" });
  await expect(result).toBeVisible();
  await expect(result).toHaveAttribute("data-band", "good");
  await expect(result.getByText("Match: 100%")).toBeVisible();
  await expect(
    result.getByText("Your microphone works well for spoken answers."),
  ).toBeVisible();
  await expect(page.getByRole("meter")).toHaveCount(0);
  expect(await micStops(page)).toBeGreaterThanOrEqual(2); // the meter's and the recorder's
});

test("a poor read is red, with advice", async ({ page }) => {
  await briefing(page, { heard: "something else entirely" });
  await page.getByRole("button", { name: "Check microphone" }).click();
  await page.getByRole("button", { name: "Record the sentence" }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  const result = page.getByRole("region", { name: "Check result" });
  await expect(result).toHaveAttribute("data-band", "poor");
  await expect(result.getByText("Match: 0%")).toBeVisible();
});

test("a blocked microphone is explained in plain words", async ({ page }) => {
  await briefing(page, { mic: "denied" });
  await page.getByRole("button", { name: "Check microphone" }).click();

  await expect(
    page.getByText(
      "Microphone access is blocked. Allow it in your browser's site settings, or type your answer.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
});

test("Stop checking lets the microphone go without running the test", async ({
  page,
}) => {
  await briefing(page);
  await page.getByRole("button", { name: "Check microphone" }).click();
  await expect(page.getByRole("meter")).toBeVisible();
  await page.getByRole("button", { name: "Stop checking" }).click();

  await expect(page.getByRole("meter")).toHaveCount(0);
  expect(await micStops(page)).toBeGreaterThanOrEqual(1);
});

test("the microphone chosen here is the one a real recording asks for", async ({
  page,
}) => {
  await briefing(page);
  await page.getByRole("button", { name: "Check microphone" }).click();
  await page.getByRole("combobox", { name: "Microphone" }).selectOption("bt");
  await page.getByRole("button", { name: "Stop checking" }).click();

  await page.goto("/interviews/s-active");
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Stop recording" }),
  ).toBeVisible();
  expect((await asked(page)).at(-1)).toEqual({
    audio: { deviceId: { ideal: "bt" } },
  });
});

test("keyboard only: the listening check can be played and finished", async ({
  page,
}) => {
  await briefing(page, {}, false);
  await page.getByRole("button", { name: "Play test sentence" }).focus();
  await page.keyboard.press("Enter");
  // The same button is now "Play again", and still has focus; the next stop is I heard it.
  await expect(page.getByRole("button", { name: "Play again" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "I heard it" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Listening check done.")).toBeVisible();
});

test("every control in the checks is at least 40px tall", async ({ page }) => {
  await briefing(page);
  await page.getByRole("button", { name: "Check microphone" }).click();
  await page.getByRole("button", { name: "Play test sentence" }).click();
  const section = page.getByRole("region", { name: "Check your audio" });
  const heights = await section
    .locator("button, select")
    .evaluateAll((els) =>
      els.map((el) => [
        el.textContent?.trim(),
        el.getBoundingClientRect().height,
      ]),
    );
  expect(heights.length).toBeGreaterThan(5);
  for (const [name, height] of heights)
    expect.soft(height, String(name)).toBeGreaterThanOrEqual(39.5);
});

for (const theme of ["light", "dark"] as const) {
  test(`axe: the briefing with both checks open (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await briefing(page);
    await page.getByRole("button", { name: "Play test sentence" }).click();
    await page.getByRole("button", { name: "Can't hear it?" }).click();
    await page.getByRole("button", { name: "Check microphone" }).click();
    await page.getByRole("combobox", { name: "Microphone" }).selectOption("bt");
    await expect(page.getByText(/Bluetooth headset mics switch/)).toBeVisible();

    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(
      result.violations.map(
        (v) =>
          `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
      ),
    ).toEqual([]);
  });
}

// Screenshots for review: only when SCREENSHOT_DIR is set, and in Chromium.
for (const theme of ["light", "dark"] as const) {
  test(`screenshot: the briefing with both checks (${theme})`, async ({
    page,
    browserName,
  }) => {
    test.skip(!process.env.SCREENSHOT_DIR || browserName !== "chromium");
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await briefing(page);
    await page.getByRole("button", { name: "Play test sentence" }).click();
    await page.getByRole("button", { name: "I heard it" }).click();
    await page.getByRole("button", { name: "Check microphone" }).click();
    await page.getByRole("combobox", { name: "Microphone" }).selectOption("bt");
    await expect(page.getByRole("meter")).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({
      path: `${process.env.SCREENSHOT_DIR}/audio-checks-${theme}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Record the sentence" }).click();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Check result" }),
    ).toBeVisible();
    await page.screenshot({
      path: `${process.env.SCREENSHOT_DIR}/audio-checks-${theme}-result.png`,
      fullPage: true,
    });
  });
}
