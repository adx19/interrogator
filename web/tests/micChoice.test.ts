// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { audioConstraints, getSavedMic, saveMic } from "../lib/micChoice";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

test("nothing saved: ask for the default microphone", () => {
  expect(getSavedMic()).toBeNull();
  expect(audioConstraints()).toEqual({ audio: true });
});

test("a saved choice is remembered and used, preferred but not required", () => {
  saveMic("mic-2");
  expect(getSavedMic()).toBe("mic-2");
  expect(localStorage.getItem("mic")).toBe("mic-2");
  // ideal, not exact: a microphone that was unplugged falls back to the default
  expect(audioConstraints()).toEqual({
    audio: { deviceId: { ideal: "mic-2" } },
  });
});

test("saving null clears the choice", () => {
  saveMic("mic-2");
  saveMic(null);
  expect(getSavedMic()).toBeNull();
  expect(audioConstraints()).toEqual({ audio: true });
});

test("blocked storage does not break anything", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  expect(getSavedMic()).toBeNull();
  expect(() => saveMic("x")).not.toThrow();
  expect(audioConstraints()).toEqual({ audio: true });
});
