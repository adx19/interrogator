// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ListeningCheck } from "../components/ListeningCheck";
import { LISTEN_SENTENCE } from "../lib/audioCheck";
import { toSpeakable } from "../lib/speakable";

class FakeUtterance {
  voice: unknown = null;
  lang = "";
  rate = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public text: string) {}
}

function install() {
  const spoken: FakeUtterance[] = [];
  vi.stubGlobal("speechSynthesis", {
    speak: (u: FakeUtterance) => spoken.push(u),
    cancel: () => undefined,
    getVoices: () => [{ lang: "en-GB", name: "Daniel" }],
  });
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  return spoken;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const play = () => screen.queryByRole("button", { name: "Play test sentence" });

test("it is a labelled check with a Play test sentence button", () => {
  install();
  render(<ListeningCheck />);

  expect(
    screen.queryByRole("heading", { name: "Listening check" }),
  ).not.toBeNull();
  expect(play()).not.toBeNull();
  const button = play() as HTMLButtonElement;
  expect(button.disabled).toBe(false);
});

test("playing speaks the fixed sentence through the same read-aloud code", () => {
  const spoken = install();
  render(<ListeningCheck />);

  fireEvent.click(play()!);

  expect(spoken.map((u) => u.text)).toEqual([toSpeakable(LISTEN_SENTENCE)]);
  expect(spoken[0].lang).toBe("en-GB"); // the browser's own English voice
});

test("after playing, the button says Play again and I heard it unlocks", () => {
  const spoken = install();
  render(<ListeningCheck />);
  const heard = () =>
    screen.queryByRole("button", { name: "I heard it" }) as HTMLButtonElement;

  expect(heard()?.disabled).toBe(true); // nothing was played yet
  fireEvent.click(play()!);
  expect(play()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Play again" }));
  expect(spoken).toHaveLength(2);
  expect(heard().disabled).toBe(false);
});

test("I heard it marks the check done and offers to do it again", () => {
  install();
  render(<ListeningCheck />);
  fireEvent.click(play()!);
  fireEvent.click(screen.getByRole("button", { name: "I heard it" }));

  expect(
    within(screen.getByRole("status")).queryByText("Listening check done."),
  ).not.toBeNull();
  expect(screen.queryByRole("button", { name: "I heard it" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  expect(play()).not.toBeNull();
});

test("Can't hear it? opens three short tips and closes again", () => {
  install();
  render(<ListeningCheck />);
  const toggle = screen.queryByRole("button", { name: "Can't hear it?" });

  expect(toggle).not.toBeNull();
  expect(toggle!.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  fireEvent.click(toggle!);
  expect(toggle!.getAttribute("aria-expanded")).toBe("true");
  const tips = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(tips).toEqual([
    "Turn up the volume on your device and in this browser tab.",
    "Check that the right output is chosen, speakers or headphones.",
    "Try another browser.",
  ]);
  fireEvent.click(toggle!);
  expect(screen.queryAllByRole("listitem")).toHaveLength(0);
});

test("the check can be skipped, and picked up again later", () => {
  install();
  render(<ListeningCheck />);
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));

  expect(
    within(screen.getByRole("status")).queryByText("Listening check skipped."),
  ).not.toBeNull();
  expect(play()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check now" }));
  expect(play()).not.toBeNull();
});

test("without speech support it says so plainly and offers no Play button", () => {
  vi.stubGlobal("speechSynthesis", undefined);
  render(<ListeningCheck />);

  expect(
    screen.queryByText(
      "This browser can't read aloud, so this check can't be done. You can still read and type your answers.",
    ),
  ).not.toBeNull();
  expect(play()).toBeNull();
});

test("leaving the page stops the speech", () => {
  install();
  const cancel = vi.fn();
  vi.stubGlobal("speechSynthesis", {
    speak: () => undefined,
    cancel,
    getVoices: () => [],
  });
  const { unmount } = render(<ListeningCheck />);
  fireEvent.click(play()!);
  cancel.mockClear();
  unmount();

  expect(cancel).toHaveBeenCalled();
});
