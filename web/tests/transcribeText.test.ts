import { describe, expect, test } from "vitest";

import {
  appendTranscript,
  cleanTranscript,
  isSilent,
} from "../lib/transcribe/text";

describe("cleanTranscript drops what Whisper invents on silence", () => {
  test.each([
    "",
    "   ",
    " [BLANK_AUDIO]",
    "[blank_audio]",
    " (silence)",
    "[ Silence ]",
    " [MUSIC]",
    "(music)",
    " you",
    " You.",
    " Thank you.",
    ".",
    "...",
    " [BLANK_AUDIO] [BLANK_AUDIO]",
  ])("%j is nothing", (text) => {
    expect(cleanTranscript(text)).toBeNull();
  });

  test.each([
    [" The worker claims a job. ", "The worker claims a job."],
    [
      " Thank you for the question, the index is partial.",
      "Thank you for the question, the index is partial.",
    ],
    [" You can retry safely.", "You can retry safely."],
  ])("%j is kept, trimmed", (text, kept) => {
    expect(cleanTranscript(text)).toBe(kept);
  });
});

describe("isSilent", () => {
  test("zeros are silent", () => {
    expect(isSilent(new Float32Array(16000))).toBe(true);
  });
  test("no samples is silent", () => {
    expect(isSilent(new Float32Array(0))).toBe(true);
  });
  test("faint room noise is silent", () => {
    expect(
      isSilent(
        Float32Array.from({ length: 16000 }, (_, i) => 0.001 * Math.sin(i)),
      ),
    ).toBe(true);
  });
  test("speech level is not silent", () => {
    expect(
      isSilent(
        Float32Array.from({ length: 16000 }, (_, i) => 0.2 * Math.sin(i / 5)),
      ),
    ).toBe(false);
  });
});

describe("appendTranscript", () => {
  test("into an empty box", () => {
    expect(appendTranscript("", "Hello there.", 4000)).toEqual({
      text: "Hello there.",
      truncated: false,
    });
  });
  test("after typed text, with one space", () => {
    expect(appendTranscript("First part.", "Second part.", 4000).text).toBe(
      "First part. Second part.",
    );
  });
  test("no doubled space when the text already ends in one", () => {
    expect(appendTranscript("First part. ", "Second.", 4000).text).toBe(
      "First part. Second.",
    );
  });
  test("after a new line, no extra space", () => {
    expect(appendTranscript("Line one\n", "Line two", 4000).text).toBe(
      "Line one\nLine two",
    );
  });
  test("cut to the limit, and says so", () => {
    const result = appendTranscript("a".repeat(3990), "b".repeat(50), 4000);
    expect(result.text.length).toBe(4000);
    expect(result.truncated).toBe(true);
  });
  test("exactly at the limit is not truncated", () => {
    const result = appendTranscript("a".repeat(3990), "bbbbbbbbb", 4000);
    expect(result.text.length).toBe(4000);
    expect(result.truncated).toBe(false);
  });
  test("a full box takes nothing and says so", () => {
    const result = appendTranscript("a".repeat(4000), "more", 4000);
    expect(result).toEqual({ text: "a".repeat(4000), truncated: true });
  });
});
