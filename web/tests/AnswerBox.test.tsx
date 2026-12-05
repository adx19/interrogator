// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { AnswerBox } from "../components/AnswerBox";

afterEach(cleanup);

function setup(busy = false) {
  const onSubmit = vi.fn();
  render(<AnswerBox busy={busy} onSubmit={onSubmit} />);
  const box = screen.getByLabelText("Your answer");
  return { box, onSubmit };
}

test("Ctrl+Enter submits the answer", () => {
  const { box, onSubmit } = setup();
  fireEvent.change(box, { target: { value: "It checks the TTL." } });
  fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith("It checks the TTL.");
});

test("Cmd+Enter submits on a Mac", () => {
  const { box, onSubmit } = setup();
  fireEvent.change(box, { target: { value: "An answer." } });
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  expect(onSubmit).toHaveBeenCalledOnce();
});

test("plain Enter and Shift+Enter only add a new line", () => {
  const { box, onSubmit } = setup();
  fireEvent.change(box, { target: { value: "An answer." } });
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
  expect(onSubmit).not.toHaveBeenCalled();
});

test("Ctrl+Enter does nothing on an empty or blank answer", () => {
  const { box, onSubmit } = setup();
  fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
  fireEvent.change(box, { target: { value: "   \n " } });
  fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
  expect(onSubmit).not.toHaveBeenCalled();
});

test("Ctrl+Enter does nothing while an answer is being sent", () => {
  const { box, onSubmit } = setup(true);
  fireEvent.change(box, { target: { value: "An answer." } });
  fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
  expect(onSubmit).not.toHaveBeenCalled();
});

test("the screen says how to submit from the keyboard", () => {
  setup();
  expect(screen.getByText("Ctrl + Enter to submit")).toBeTruthy();
});
