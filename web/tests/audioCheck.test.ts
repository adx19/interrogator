import fc from "fast-check";
import { expect, test } from "vitest";

import {
  ADVICE,
  LISTEN_SENTENCE,
  MIC_CHECK_SECONDS,
  MIC_SENTENCE,
  QUIET_READINGS,
  bandFor,
  isBluetoothLabel,
  levelPercent,
  matchScore,
  tooQuiet,
} from "../lib/audioCheck";
import { SILENCE_RMS } from "../lib/transcribe/text";

test("the fixed sentences and the recording limit", () => {
  expect(MIC_SENTENCE).toBe(
    "Postgres uses a unique index to stop two requests creating the same code.",
  );
  expect(LISTEN_SENTENCE.length).toBeGreaterThan(20);
  expect(MIC_CHECK_SECONDS).toBe(8);
});

test("a perfect read scores 100 and a different sentence scores 0", () => {
  expect(matchScore(MIC_SENTENCE, MIC_SENTENCE)).toBe(100);
  expect(matchScore(MIC_SENTENCE, "completely unrelated words here")).toBe(0);
  expect(matchScore(MIC_SENTENCE, "")).toBe(0);
});

test("case, punctuation and word order do not matter, only which words were found", () => {
  expect(
    matchScore(
      MIC_SENTENCE,
      "THE SAME CODE; creating requests two, stop to index unique a uses postgres",
    ),
  ).toBe(100);
});

test("the score is the share of expected words found, rounded", () => {
  // 13 expected words: postgres uses a unique index to stop two requests creating the same code
  // = 13. Heard without "unique", "index", "stop" -> 10 of 13 = 77.
  expect(
    matchScore(
      MIC_SENTENCE,
      "Postgres uses a to two requests creating the same code",
    ),
  ).toBe(Math.round((10 / 13) * 100));
});

test("a repeated word is only credited as often as it was expected", () => {
  expect(matchScore("code code", "code")).toBe(50);
  expect(matchScore("code", "code code code")).toBe(100);
});

test("extra words do not lower the score", () => {
  expect(matchScore(MIC_SENTENCE, `um ${MIC_SENTENCE} and so on`)).toBe(100);
});

test("the score is always between 0 and 100", () => {
  fc.assert(
    fc.property(fc.string(), fc.string(), (a, b) => {
      const score = matchScore(a, b);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }),
  );
});

test("bands: green from 80, amber 50 to 79, red below", () => {
  expect(bandFor(100)).toBe("good");
  expect(bandFor(80)).toBe("good");
  expect(bandFor(79)).toBe("fair");
  expect(bandFor(50)).toBe("fair");
  expect(bandFor(49)).toBe("poor");
  expect(bandFor(0)).toBe("poor");
});

test("each band has one line of advice", () => {
  for (const band of ["good", "fair", "poor"] as const) {
    expect(ADVICE[band].length).toBeGreaterThan(10);
    expect(ADVICE[band]).not.toContain("\n");
  }
  expect(new Set(Object.values(ADVICE)).size).toBe(3);
});

test.each([
  ["Headset Microphone (Realtek)", true],
  ["Headset Earphone (Hands-Free AG Audio)", true],
  ["Bluetooth Headset", true],
  ["Hands-Free HF Audio", true],
  ["AirPods Pro", true],
  ["airpods max", true],
  ["MacBook Pro Microphone", false],
  ["Microphone Array (Realtek Audio)", false],
  ["USB Audio Device", false],
  ["", false],
])("Bluetooth by label: %s -> %s", (label, expected) => {
  expect(isBluetoothLabel(label)).toBe(expected);
});

test("the level is 0 for silence, grows with loudness and stops at 100", () => {
  expect(levelPercent(0)).toBe(0);
  expect(levelPercent(0.05)).toBeGreaterThan(levelPercent(0.01));
  expect(levelPercent(0.01)).toBeGreaterThan(levelPercent(SILENCE_RMS));
  expect(levelPercent(5)).toBe(100);
  fc.assert(
    fc.property(fc.double({ min: 0, max: 10, noNaN: true }), (value) => {
      const p = levelPercent(value);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(100);
    }),
  );
});

test("too quiet only after a run of readings all under the silence threshold", () => {
  const quiet = Array(QUIET_READINGS).fill(SILENCE_RMS / 2);
  expect(tooQuiet(quiet)).toBe(true);
  expect(tooQuiet(quiet.slice(1))).toBe(false); // not enough readings yet
  expect(tooQuiet([])).toBe(false);
  // one loud reading in the recent run clears it
  expect(tooQuiet([...quiet.slice(1), SILENCE_RMS * 2])).toBe(false);
  // earlier loud readings do not matter once the recent run is quiet
  expect(tooQuiet([0.2, 0.2, ...quiet])).toBe(true);
  // exactly at the threshold counts as heard (the app's own rule is "below")
  expect(tooQuiet(Array(QUIET_READINGS).fill(SILENCE_RMS))).toBe(false);
});
