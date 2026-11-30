// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { InterviewPicker } from "../components/InterviewPicker";

afterEach(cleanup);

const startButton = () =>
  screen.getByRole("button", { name: "Start interview" }) as HTMLButtonElement;

test("Start waits for a role and a level, then sends both", () => {
  const onStart = vi.fn();
  render(<InterviewPicker sessionsLeft={2} busy={false} onStart={onStart} />);

  expect(startButton().disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: /Full-stack/ }));
  expect(startButton().disabled).toBe(true);
  fireEvent.click(screen.getByRole("radio", { name: /Mid/ }));
  expect(startButton().disabled).toBe(false);

  expect(
    screen.getByText("Full-stack · Mid · 8 questions and 1 bug-fix task"),
  ).toBeTruthy();
  fireEvent.click(startButton());
  expect(onStart).toHaveBeenCalledWith("fullstack", "mid");
});

test("role cards show the tag and the role's topics", () => {
  render(<InterviewPicker sessionsLeft={1} busy={false} onStart={vi.fn()} />);

  const backend = screen.getByRole("radio", { name: /Backend/ });
  const card = backend.closest("label") as HTMLElement;
  expect(card.textContent).toContain("API");
  expect(card.textContent).toContain(
    "API design, Data and indexing, Caching, Concurrency and background jobs, Failure handling",
  );
  expect(screen.getAllByRole("radio")).toHaveLength(8);
  expect(screen.getByText(/1 of 2 sessions left today\./)).toBeTruthy();
});

test("no sessions left disables Start", () => {
  render(<InterviewPicker sessionsLeft={0} busy={false} onStart={vi.fn()} />);
  fireEvent.click(screen.getByRole("radio", { name: /Backend/ }));
  fireEvent.click(screen.getByRole("radio", { name: /Junior/ }));

  expect(startButton().disabled).toBe(true);
});
