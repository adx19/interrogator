// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { AnswerBox } from "../components/AnswerBox";
import { CodeEditor } from "../components/CodeEditor";

afterEach(cleanup);

test("the answer box limits answers to 4,000 characters and counts them", () => {
  const onSubmit = vi.fn();
  render(<AnswerBox busy={false} onSubmit={onSubmit} />);
  const box = screen.getByLabelText("Your answer") as HTMLTextAreaElement;
  const submit = screen.getByRole("button", {
    name: "Submit answer",
  }) as HTMLButtonElement;

  expect(box.maxLength).toBe(4000);
  expect(submit.disabled).toBe(true);
  fireEvent.change(box, { target: { value: "It locks the row." } });
  expect(screen.getByText("17 / 4,000")).toBeTruthy();
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);
  expect(onSubmit).toHaveBeenCalledWith("It locks the row.");
});

test("an answer of only spaces can't be sent", () => {
  render(<AnswerBox busy={false} onSubmit={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Your answer"), {
    target: { value: "   " },
  });

  expect(
    (screen.getByRole("button", { name: "Submit answer" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

const BUGGY = "def ok(x):\n    return x > 0";

function renderEditor(onSubmit = vi.fn()) {
  render(
    <CodeEditor
      filePath="app/ok.py"
      initial={BUGGY}
      busy={false}
      onSubmit={onSubmit}
    />,
  );
  return {
    editor: screen.getByLabelText(
      "Code editor for app/ok.py",
    ) as HTMLTextAreaElement,
    onSubmit,
  };
}

test("the editor starts with the buggy code, 20,000 characters at most", () => {
  const { editor } = renderEditor();

  expect(editor.value).toBe(BUGGY);
  expect(editor.maxLength).toBe(20000);
  expect(screen.getByText("app/ok.py")).toBeTruthy();
  expect(screen.getAllByTestId("line-number")).toHaveLength(2);
});

test("Tab inserts four spaces at the cursor instead of leaving the editor", () => {
  const { editor } = renderEditor();
  editor.setSelectionRange(0, 0);

  const notPrevented = fireEvent.keyDown(editor, { key: "Tab" });

  expect(notPrevented).toBe(false);
  expect(editor.value).toBe(`    ${BUGGY}`);
  expect(editor.selectionStart).toBe(4);
});

test("Escape, then Tab, leaves the editor (keyboard users are never trapped)", () => {
  const { editor } = renderEditor();
  fireEvent.keyDown(editor, { key: "Escape" });

  expect(fireEvent.keyDown(editor, { key: "Tab" })).toBe(true);
  expect(editor.value).toBe(BUGGY);
});

test("Reset brings back the buggy code; Submit fix sends the edited code", () => {
  const { editor, onSubmit } = renderEditor();
  fireEvent.change(editor, {
    target: { value: "def ok(x):\n    return x >= 0" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(editor.value).toBe(BUGGY);

  fireEvent.change(editor, { target: { value: "fixed" } });
  fireEvent.click(screen.getByRole("button", { name: "Submit fix" }));
  expect(onSubmit).toHaveBeenCalledWith("fixed");
});
