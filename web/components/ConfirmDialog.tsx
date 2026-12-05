"use client";

import { useEffect, useId, useRef, useState } from "react";

/** A modal confirm with a destructive action; Escape or Cancel closes it. With confirmText,
 * the action stays off until that text is typed (capitals and edge spaces do not matter). */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  busy,
  confirmText,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  busy: boolean;
  confirmText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [typed, setTyped] = useState("");
  const matches =
    confirmText === undefined ||
    typed.trim().toLowerCase() === confirmText.trim().toLowerCase();

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      onClose={() => {
        setTyped(""); // closing, however it happens, forgets what was typed
        onCancel();
      }}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      className="confirm"
    >
      <h2 id={`${id}-title`} className="text-md font-semibold">
        {title}
      </h2>
      <p id={`${id}-body`} className="mt-2 text-muted">
        {body}
      </p>
      {confirmText !== undefined && (
        <label className="mt-4 flex flex-col gap-1.5 text-sm">
          Type {confirmText} to confirm
          <input
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="input"
          />
        </label>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="btn-secondary"
          autoFocus
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy || !matches}
          className="btn-danger"
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
