// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";

import { ConfirmDialog } from "../components/ConfirmDialog";

beforeAll(() => {
  // jsdom has no modal dialogs: model showModal and close with the open attribute.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(cleanup);

function show(props: { confirmText?: string; busy?: boolean } = {}) {
  const onConfirm = vi.fn();
  render(
    <ConfirmDialog
      open
      title="Delete my account?"
      body="This can't be undone."
      confirmLabel="Delete account"
      busy={props.busy ?? false}
      confirmText={props.confirmText}
      onConfirm={onConfirm}
      onCancel={() => undefined}
    />,
  );
  return {
    onConfirm,
    confirm: screen.getByRole("button", {
      name: "Delete account",
    }) as HTMLButtonElement,
  };
}

test("without a confirm text the button works at once", () => {
  const { confirm, onConfirm } = show();
  expect(confirm.disabled).toBe(false);
  fireEvent.click(confirm);
  expect(onConfirm).toHaveBeenCalledOnce();
});

test("with a confirm text the button waits until it is typed", () => {
  const { confirm, onConfirm } = show({ confirmText: "abhijit@example.com" });
  const box = screen.getByLabelText(/Type abhijit@example.com to confirm/);

  expect(confirm.disabled).toBe(true);
  fireEvent.change(box, { target: { value: "abhijit@example.co" } });
  expect(confirm.disabled).toBe(true);
  fireEvent.change(box, { target: { value: "abhijit@example.com" } });
  expect(confirm.disabled).toBe(false);
  fireEvent.click(confirm);
  expect(onConfirm).toHaveBeenCalledOnce();
});

test("capital letters and spaces around the text do not matter", () => {
  const { confirm } = show({ confirmText: "abhijit@example.com" });
  fireEvent.change(screen.getByLabelText(/to confirm/), {
    target: { value: "  Abhijit@Example.COM " },
  });
  expect(confirm.disabled).toBe(false);
});

test("a busy dialog cannot be confirmed again", () => {
  const { confirm } = show({ confirmText: "x", busy: true });
  fireEvent.change(screen.getByLabelText(/to confirm/), {
    target: { value: "x" },
  });
  expect(confirm.disabled).toBe(true);
});
