// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { VoiceSwitch } from "../components/VoiceSwitch";
import { useReadAloud } from "../lib/readAloud";
import { useVoiceMode } from "../lib/voice";

class FakeUtterance {
  voice: unknown = null;
  lang = "";
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public text: string) {}
}

type Fake = {
  spoken: FakeUtterance[];
  cancelled: number;
  speak: (u: FakeUtterance) => void;
  cancel: () => void;
  getVoices: () => { lang: string; name: string }[];
};

function install(voices: { lang: string; name: string }[] = []): Fake {
  const fake: Fake = {
    spoken: [],
    cancelled: 0,
    speak(u) {
      fake.spoken.push(u);
    },
    cancel() {
      fake.cancelled += 1;
    },
    getVoices: () => voices,
  };
  vi.stubGlobal("speechSynthesis", fake);
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  return fake;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const texts = (fake: Fake) => fake.spoken.map((u) => u.text);

test("reads a question aloud when voice is on", () => {
  const fake = install();
  renderHook(() => useReadAloud("Why is the cache cleared?", true));

  expect(texts(fake)).toEqual(["Why is the cache cleared?"]);
  expect(fake.spoken[0].rate).toBe(1);
});

test("says nothing when voice is off", () => {
  const fake = install();
  renderHook(() => useReadAloud("Why is the cache cleared?", false));

  expect(fake.spoken).toEqual([]);
});

test("prefers an English voice", () => {
  const fake = install([
    { lang: "de-DE", name: "Anna" },
    { lang: "en-GB", name: "Daniel" },
  ]);
  renderHook(() => useReadAloud("Hello", true));

  expect(fake.spoken[0].voice).toEqual({ lang: "en-GB", name: "Daniel" });
  expect(fake.spoken[0].lang).toBe("en-GB");
});

test("with no English voice it still speaks, asking for English", () => {
  const fake = install([{ lang: "de-DE", name: "Anna" }]);
  renderHook(() => useReadAloud("Hello", true));

  expect(fake.spoken[0].voice).toBeNull();
  expect(fake.spoken[0].lang).toBe("en-US");
});

test("a new question stops the old one and reads the new one", () => {
  const fake = install();
  const { rerender } = renderHook(({ text }) => useReadAloud(text, true), {
    initialProps: { text: "First question" },
  });
  const before = fake.cancelled;

  rerender({ text: "Second question" });

  expect(fake.cancelled).toBeGreaterThan(before);
  expect(texts(fake)).toEqual(["First question", "Second question"]);
});

test("replay reads the same question again", () => {
  const fake = install();
  const { result } = renderHook(() => useReadAloud("Same question", true));

  act(() => result.current.replay());

  expect(texts(fake)).toEqual(["Same question", "Same question"]);
});

test("stop cancels speech, as starting to record will", () => {
  const fake = install();
  const { result } = renderHook(() => useReadAloud("A question", true));
  const before = fake.cancelled;

  act(() => result.current.stop());

  expect(fake.cancelled).toBeGreaterThan(before);
});

test("turning voice off stops speech", () => {
  const fake = install();
  const { rerender } = renderHook(({ on }) => useReadAloud("A question", on), {
    initialProps: { on: true },
  });
  const before = fake.cancelled;

  rerender({ on: false });

  expect(fake.cancelled).toBeGreaterThan(before);
  expect(fake.spoken).toHaveLength(1);
});

test("leaving the page stops speech", () => {
  const fake = install();
  const { unmount } = renderHook(() => useReadAloud("A question", true));
  const before = fake.cancelled;

  unmount();

  expect(fake.cancelled).toBeGreaterThan(before);
});

test("speaking state follows the utterance", () => {
  const fake = install();
  const { result } = renderHook(() => useReadAloud("A question", true));
  expect(result.current.speaking).toBe(true);

  act(() => fake.spoken[0].onend?.());

  expect(result.current.speaking).toBe(false);
});

test("with no speech support nothing is spoken, nothing throws, and it says unsupported", () => {
  vi.stubGlobal("speechSynthesis", undefined);
  const { result } = renderHook(() => useReadAloud("A question", true));

  expect(result.current.supported).toBe(false);
  act(() => {
    result.current.replay();
    result.current.stop();
  });
});

test("voice mode is off by default and remembered on this device", () => {
  install();
  const first = renderHook(() => useVoiceMode());
  expect(first.result.current.on).toBe(false);

  act(() => first.result.current.set(true));
  expect(localStorage.getItem("voice")).toBe("on");
  first.unmount();

  const second = renderHook(() => useVoiceMode());
  expect(second.result.current.on).toBe(true);
});

test("two switches on one page stay in step", () => {
  install();
  render(
    <>
      <VoiceSwitch />
      <VoiceSwitch />
    </>,
  );
  const [a, b] = screen.getAllByRole("switch");

  fireEvent.click(a);

  expect(a.getAttribute("aria-checked")).toBe("true");
  expect(b.getAttribute("aria-checked")).toBe("true");
});

test("the switch says once that this browser can't read aloud, and stays off", () => {
  vi.stubGlobal("speechSynthesis", undefined);
  render(<VoiceSwitch />);
  const toggle = screen.getByRole("switch", { name: "Voice mode" });

  fireEvent.click(toggle);

  screen.getByText(
    "This browser can't read questions aloud. You can still read and type.",
  );
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(localStorage.getItem("voice")).toBeNull();
});

test("speaks code names as plain words, and replay does the same", () => {
  const fake = install();
  const { result } = renderHook(() =>
    useReadAloud(
      "Why does self._items.move_to_end run in linkly/cache.py?",
      true,
    ),
  );
  act(() => result.current.replay());

  const spoken =
    "Why does self items move to end run in cache dot py in linkly?";
  expect(texts(fake)).toEqual([spoken, spoken]);
});
