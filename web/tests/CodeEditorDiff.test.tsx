// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { CodeEditor } from "../components/CodeEditor";

afterEach(cleanup);

const CODE =
  "def can_create(today, total):\n    if today < 5:\n        return True\n    return False";

function show(onSubmit = vi.fn()) {
  render(
    <CodeEditor
      filePath="app/limits.py"
      initial={CODE}
      busy={false}
      onSubmit={onSubmit}
    />,
  );
  const editor = () =>
    screen.getByLabelText(
      "Code editor for app/limits.py",
    ) as HTMLTextAreaElement;
  const tab = (name: string) => screen.getByRole("tab", { name });
  const rows = () =>
    screen
      .queryAllByTestId("diff-row")
      .map(
        (r) =>
          `${r.getAttribute("data-type")}: ${r.querySelector("[data-text]")?.textContent}`,
      );
  return { onSubmit, editor, tab, rows };
}

test("it opens on Edit, with nothing changed yet", () => {
  const { editor, tab } = show();

  expect(tab("Edit").getAttribute("aria-selected")).toBe("true");
  expect(tab("Your changes").getAttribute("aria-selected")).toBe("false");
  expect(editor().value).toBe(CODE);
  expect(screen.getByText("No changes yet")).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Your changes" })).toBeNull();
});

test("Your changes shows the edit line by line, and the count", () => {
  const { editor, tab, rows } = show();
  fireEvent.change(editor(), {
    target: { value: CODE.replace("today < 5", "today <= 5") },
  });

  expect(screen.getByText("1 line changed")).toBeTruthy();
  fireEvent.click(tab("Your changes"));

  expect(tab("Your changes").getAttribute("aria-selected")).toBe("true");
  const region = screen.getByRole("region", { name: "Your changes" });
  expect(within(region).getAllByTestId("diff-row")).toHaveLength(5);
  expect(rows()).toContain("remove:     if today < 5:");
  expect(rows()).toContain("add:     if today <= 5:");
  expect(rows().filter((r) => r.startsWith("same:"))).toHaveLength(3);
  expect(screen.queryByLabelText("Code editor for app/limits.py")).toBeNull();
});

test("going back to Edit keeps what was typed", () => {
  const { editor, tab } = show();
  fireEvent.change(editor(), { target: { value: "x = 1" } });
  fireEvent.click(tab("Your changes"));

  fireEvent.click(tab("Edit"));

  expect(editor().value).toBe("x = 1");
});

test("Reset brings the original code back, in either view", () => {
  const { editor, tab, rows } = show();
  fireEvent.change(editor(), { target: { value: "x = 1" } });
  fireEvent.click(tab("Your changes"));

  fireEvent.click(screen.getByRole("button", { name: "Reset" }));

  expect(screen.getByText("No changes yet")).toBeTruthy();
  expect(rows().every((r) => r.startsWith("same:"))).toBe(true);
  fireEvent.click(tab("Edit"));
  expect(editor().value).toBe(CODE);
});

test("a fully deleted file shows every line removed, and can't be submitted", () => {
  const { editor, tab, rows } = show();
  fireEvent.change(editor(), { target: { value: "" } });
  fireEvent.click(tab("Your changes"));

  expect(rows()).toHaveLength(4);
  expect(rows().every((r) => r.startsWith("remove:"))).toBe(true);
  expect(screen.getByText("4 lines changed")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Submit fix" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

test("Submit fix sends the edited code from the changes view too", () => {
  const { editor, tab, onSubmit } = show();
  fireEvent.change(editor(), {
    target: { value: "def can_create(today, total):\n    return today < 5" },
  });
  fireEvent.click(tab("Your changes"));

  fireEvent.click(screen.getByRole("button", { name: "Submit fix" }));

  expect(onSubmit).toHaveBeenCalledExactlyOnceWith(
    "def can_create(today, total):\n    return today < 5",
  );
});

test("each diff row shows its line numbers and a sign", () => {
  const { editor, tab } = show();
  fireEvent.change(editor(), {
    target: { value: CODE.replace("return True", "return False") },
  });
  fireEvent.click(tab("Your changes"));

  const removed = screen
    .getAllByTestId("diff-row")
    .find((r) => r.getAttribute("data-type") === "remove")!;
  expect(within(removed).getByText("3")).toBeTruthy();
  expect(within(removed).getByText("−")).toBeTruthy();
  const added = screen
    .getAllByTestId("diff-row")
    .find((r) => r.getAttribute("data-type") === "add")!;
  expect(within(added).getByText("+")).toBeTruthy();
});
