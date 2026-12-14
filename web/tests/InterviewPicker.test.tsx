// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { InterviewPicker } from "../components/InterviewPicker";
import { MAX_QUESTIONS, type Level, type Role } from "../lib/sessions";

afterEach(cleanup);

function show(
  props: {
    sessionsLeft?: number;
    busy?: boolean;
    defaultRole?: Role | null;
    defaultLevel?: Level | null;
  } = {},
) {
  const onStart = vi.fn();
  const onBack = vi.fn();
  render(
    <InterviewPicker
      projectName="payments-service"
      sessionsLeft={props.sessionsLeft ?? 2}
      busy={props.busy ?? false}
      defaultRole={props.defaultRole ?? null}
      defaultLevel={props.defaultLevel ?? null}
      onStart={onStart}
      onBack={onBack}
    />,
  );
  return { onStart, onBack };
}

const next = () =>
  screen.getByRole("button", { name: "Next" }) as HTMLButtonElement;
const back = () => screen.getByRole("button", { name: "Back" });
const stepper = () => screen.getByRole("list", { name: "Steps" });
const pick = (name: RegExp) =>
  fireEvent.click(screen.getByRole("radio", { name }));

test("it starts on the Role step and Next waits for a role", () => {
  show();

  expect(
    screen.getByRole("heading", {
      level: 1,
      name: "Which role are you interviewing for?",
    }),
  ).toBeTruthy();
  expect(screen.getAllByRole("radio")).toHaveLength(4);
  expect(next().disabled).toBe(true);
  pick(/Full-stack/);
  expect(next().disabled).toBe(false);
});

test("role cards show the tag and the role's topics", () => {
  show();
  const card = screen
    .getByRole("radio", { name: /Backend/ })
    .closest("label") as HTMLElement;
  expect(card.textContent).toContain("API");
  expect(card.textContent).toContain(
    "API design, Data and indexing, Caching, Concurrency and background jobs, Failure handling",
  );
});

test("role, then level, then the briefing, then the interview starts", () => {
  const { onStart } = show();

  pick(/Backend/);
  fireEvent.click(next());
  expect(screen.getByRole("heading", { level: 1, name: "Level" })).toBeTruthy();
  expect(next().disabled).toBe(true);
  pick(/Junior/);
  fireEvent.click(next());

  expect(screen.getByText("Backend · Junior · payments-service")).toBeTruthy();
  expect(
    screen.getByRole("heading", { level: 1, name: "Before you go in" }),
  ).toBeTruthy();
  // the 8 in MAX_QUESTIONS includes the bug fix
  expect(
    screen.getByText(`${MAX_QUESTIONS - 1} questions, then one bug fix`),
  ).toBeTruthy();
  expect(MAX_QUESTIONS - 1).toBe(7);
  expect(screen.getByText("One sitting")).toBeTruthy();
  expect(screen.getByText("No feedback until the end")).toBeTruthy();
  expect(screen.getByText("2 of 2 interviews left today")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Enter the interview" }));
  expect(onStart).toHaveBeenCalledExactlyOnceWith("backend", "junior");
});

test("Back keeps the choices", () => {
  show();
  pick(/Frontend/);
  fireEvent.click(next());
  pick(/Senior/);

  fireEvent.click(back());
  expect(
    (screen.getByRole("radio", { name: /Frontend/ }) as HTMLInputElement)
      .checked,
  ).toBe(true);
  fireEvent.click(next());
  expect(
    (screen.getByRole("radio", { name: /Senior/ }) as HTMLInputElement).checked,
  ).toBe(true);
});

test("Change level goes back to the level with the choice kept", () => {
  show();
  pick(/Backend/);
  fireEvent.click(next());
  pick(/Mid/);
  fireEvent.click(next());

  fireEvent.click(screen.getByRole("button", { name: "Change level" }));

  expect(screen.getByRole("heading", { level: 1, name: "Level" })).toBeTruthy();
  expect(
    (screen.getByRole("radio", { name: /Mid/ }) as HTMLInputElement).checked,
  ).toBe(true);
});

test("the profile defaults are already chosen", () => {
  show({ defaultRole: "devops", defaultLevel: "senior" });

  expect(
    (screen.getByRole("radio", { name: /DevOps/ }) as HTMLInputElement).checked,
  ).toBe(true);
  expect(next().disabled).toBe(false);
  fireEvent.click(next());
  expect(
    (screen.getByRole("radio", { name: /Senior/ }) as HTMLInputElement).checked,
  ).toBe(true);
});

test("Back on the first step leaves for the project list", () => {
  const { onBack } = show();
  fireEvent.click(
    screen.getByRole("button", { name: /Back to payments-service/ }),
  );
  expect(onBack).toHaveBeenCalledOnce();
});

test("the step list shows the current step and the finished ones", () => {
  show();
  expect(
    within(stepper())
      .getByText("Role")
      .closest("li")
      ?.getAttribute("aria-current"),
  ).toBe("step");

  pick(/Backend/);
  fireEvent.click(next());

  const role = within(stepper()).getByText("Role").closest("li") as HTMLElement;
  expect(role.getAttribute("aria-current")).toBeNull();
  expect(within(role).getByText("(done)")).toBeTruthy();
  expect(
    within(stepper())
      .getByText("Level")
      .closest("li")
      ?.getAttribute("aria-current"),
  ).toBe("step");
});

test("no interviews left, or busy, stops Enter the interview", () => {
  for (const props of [{ sessionsLeft: 0 }, { busy: true }]) {
    cleanup();
    show({ ...props, defaultRole: "backend", defaultLevel: "mid" });
    fireEvent.click(next());
    fireEvent.click(next());
    expect(
      (
        screen.getByRole("button", {
          name: "Enter the interview",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  }
});

test("the Voice mode line on the briefing says answers can be typed or spoken", () => {
  show({ defaultRole: "backend", defaultLevel: "mid" });
  fireEvent.click(next());
  fireEvent.click(next());

  const text = screen.getByLabelText("Voice mode").closest("div")?.parentElement
    ?.textContent as string;

  expect(text).toContain(
    "Questions are read aloud with your browser's own voices.",
  );
  expect(text).toContain("You can type your answers or record them");
  expect(text).not.toContain("still type");
  expect(text).toContain("Off unless you turn it on.");
});

function toBriefing() {
  show({ defaultRole: "backend", defaultLevel: "mid" });
  fireEvent.click(next());
  fireEvent.click(next());
}
const heading = (name: string) => screen.queryByRole("heading", { name });

test("the listening check is on the briefing even with Voice mode off", () => {
  localStorage.clear();
  toBriefing();

  expect(heading("Check your audio")).not.toBeNull();
  expect(heading("Listening check")).not.toBeNull();
  expect(heading("Microphone check")).toBeNull();
});

test("the microphone check appears only when Voice mode is on", () => {
  localStorage.setItem("voice", "on");
  toBriefing();

  expect(heading("Listening check")).not.toBeNull();
  expect(heading("Microphone check")).not.toBeNull();
  localStorage.clear();
});

test("turning Voice mode on from the briefing adds the microphone check", () => {
  localStorage.clear();
  vi.stubGlobal("speechSynthesis", {
    speak: () => undefined,
    cancel: () => undefined,
    getVoices: () => [],
  });
  toBriefing();
  expect(heading("Microphone check")).toBeNull();

  fireEvent.click(screen.getByRole("switch", { name: "Voice mode" }));

  expect(heading("Microphone check")).not.toBeNull();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("neither check stands in the way of entering the interview", () => {
  localStorage.setItem("voice", "on");
  const { onStart } = show({ defaultRole: "backend", defaultLevel: "mid" });
  fireEvent.click(next());
  fireEvent.click(next());

  const enter = screen.getByRole("button", {
    name: "Enter the interview",
  }) as HTMLButtonElement;
  expect(enter.disabled).toBe(false);
  fireEvent.click(enter);
  expect(onStart).toHaveBeenCalledExactlyOnceWith("backend", "mid");
  localStorage.clear();
});
