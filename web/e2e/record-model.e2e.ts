// The real thing, end to end, with nothing faked in the page: Chromium's fake microphone
// plays a WAV file, the real MediaRecorder records it, and the real worker downloads the
// real Whisper model and transcribes it. Slow and needs the network, so it only runs on
// request:
//   RUN_MODEL_TESTS=1 MODEL_TEST_WAV=C:/path/to/clip.wav pnpm -C web exec playwright test record-model
// The clip should be about 12 seconds of someone saying: "The worker claims a job with
// select for update skip locked, so two workers never take the same row."
import { expect, test } from "@playwright/test";

import { fakeBackends, signIn } from "./fakes";

const wav = process.env.MODEL_TEST_WAV ?? "";

test.skip(
  process.env.RUN_MODEL_TESTS !== "1" || wav === "",
  "set RUN_MODEL_TESTS=1 and MODEL_TEST_WAV to run the real-model test",
);
test.skip(
  ({ browserName }) => browserName !== "chromium",
  "fake microphone flags are Chromium only",
);

test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${wav}`,
    ],
  },
});

test("a spoken answer is transcribed by the real model", async ({ page }) => {
  test.setTimeout(240_000);
  const hosts = new Set<string>();
  page.on("request", (r) => hosts.add(new URL(r.url()).hostname));
  await signIn(page);
  await page.addInitScript(() => localStorage.setItem("voice", "on"));
  await fakeBackends(page);
  await page.goto("/interviews/s-active");

  await page.getByRole("button", { name: "Record", exact: true }).click();
  await page.waitForTimeout(14_000); // the whole clip
  await page.getByRole("button", { name: "Stop recording" }).click();

  const box = page.getByLabel("Your answer");
  await expect(box).toHaveValue(/skip locked/i, { timeout: 200_000 });
  await expect(box).toHaveValue(/two workers/i);
  expect([...hosts].filter((h) => h.includes("jsdelivr"))).toEqual([]); // the runtime is ours
  expect(
    hosts.has("huggingface.co") ||
      hosts.has("cdn-lfs.huggingface.co") ||
      [...hosts].some(
        (h) => h.endsWith("huggingface.co") || h.endsWith("hf.co"),
      ),
  ).toBe(true);
});
