// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

type State = {
  status: "idle" | "recording" | "loading" | "transcribing";
  seconds: number;
  progress: number | null;
  error: string | null;
  supported: boolean;
  toggle: ReturnType<typeof vi.fn>;
};
let state: State;
let sendText: (text: string) => void = () => {};

vi.mock("../lib/spokenAnswer", async () => {
  const real = await vi.importActual<typeof import("../lib/spokenAnswer")>(
    "../lib/spokenAnswer",
  );
  return {
    ...real,
    useSpokenAnswer: (onText: (text: string) => void) => {
      sendText = onText;
      return state;
    },
  };
});

import { AnswerBox } from "../components/AnswerBox";

beforeEach(() => {
  state = {
    status: "idle",
    seconds: 0,
    progress: null,
    error: null,
    supported: true,
    toggle: vi.fn(),
  };
});
afterEach(cleanup);

function setup(voice = true) {
  const onSubmit = vi.fn();
  const view = render(
    <AnswerBox busy={false} voice={voice} onSubmit={onSubmit} />,
  );
  return {
    onSubmit,
    view,
    box: screen.getByLabelText("Your answer") as HTMLTextAreaElement,
  };
}

const record = () => screen.queryByRole("button", { name: "Record" });

test("with voice mode off there is no Record button", () => {
  setup(false);
  expect(record()).toBeNull();
});

test("with voice mode on, Record starts a recording and says the audio stays on this device", () => {
  setup();
  expect(record()).not.toBeNull();
  expect(screen.queryByText(/turned into text on this device/)).not.toBeNull();

  fireEvent.click(record() as HTMLElement);

  expect(state.toggle).toHaveBeenCalledOnce();
});

test("while recording, the button says Stop and the time counts", () => {
  state.status = "recording";
  state.seconds = 12;
  setup();

  expect(
    screen.queryByRole("button", { name: "Stop recording" }),
  ).not.toBeNull();
  expect(screen.queryByText("Recording 0:12 of 3:00")).not.toBeNull();
});

test("while transcribing, it says so with the elapsed time, and typing and Submit still work", () => {
  state.status = "transcribing";
  state.seconds = 7;
  const { box, onSubmit } = setup();

  expect(screen.queryByText("Transcribing… 0:07")).not.toBeNull();
  expect((record() as HTMLButtonElement | null)?.disabled).toBe(true);
  expect(box.disabled).toBe(false);
  fireEvent.change(box, { target: { value: "I typed this meanwhile." } });
  const submit = screen.getByRole("button", {
    name: "Submit answer",
  }) as HTMLButtonElement;
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);

  expect(onSubmit).toHaveBeenCalledExactlyOnceWith("I typed this meanwhile.");
});

test("the transcript is added to the box for editing and is not submitted", () => {
  const { box, onSubmit } = setup();
  fireEvent.change(box, { target: { value: "My start." } });

  act(() => sendText("And what I said."));

  expect(box.value).toBe("My start. And what I said.");
  expect(onSubmit).not.toHaveBeenCalled();
});

test("what is typed while transcribing is kept, and the transcript goes after it", () => {
  state.status = "transcribing";
  const { box } = setup();
  fireEvent.change(box, { target: { value: "typed meanwhile" } });

  act(() => sendText("spoken words"));

  expect(box.value).toBe("typed meanwhile spoken words");
});

test("a transcript that would pass 4,000 characters is cut, and says so", () => {
  const { box } = setup();
  fireEvent.change(box, { target: { value: "a".repeat(3990) } });

  act(() => sendText("b".repeat(50)));

  expect(box.value.length).toBe(4000);
  expect(screen.queryByText(/4,000 character limit/)).not.toBeNull();
});

test("while the model downloads, a progress bar and the first-use note show", () => {
  state.status = "loading";
  state.progress = 40;
  setup();

  const bar = screen.queryByRole("progressbar");
  expect(bar?.getAttribute("aria-valuenow")).toBe("40");
  expect(
    screen.queryByText(/downloads a speech model \(about 79 MB\)/),
  ).not.toBeNull();
  expect(screen.queryByText(/kept in your browser afterwards/)).not.toBeNull();
});

test("no download note once the model is there", () => {
  state.status = "transcribing";
  state.progress = 100;
  setup();

  expect(screen.queryByText(/downloads a speech model/)).toBeNull();
});

test("an error is shown as an alert and typing is still possible", () => {
  state.error = "No microphone was found. Connect one, or type your answer.";
  const { box } = setup();

  expect(screen.queryByRole("alert")?.textContent).toBe(state.error);
  expect(box.disabled).toBe(false);
});

test("a browser that cannot record shows the reason instead of a Record button", () => {
  state.supported = false;
  setup();

  expect(record()).toBeNull();
  expect(
    screen.queryByText(
      "This browser can't record audio here. You can still type your answer.",
    ),
  ).not.toBeNull();
});
