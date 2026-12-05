"use client";

import { type KeyboardEvent, useMemo, useRef, useState } from "react";

import { lineDiff } from "../lib/lineDiff";

const MAX = 20000;
const INDENT = "    ";

/** A plain monospaced editor: line numbers, Tab inserts spaces (Escape, then Tab, moves
 * on), Reset brings back the starting code, and Your changes shows what was edited, line by
 * line. The code is only sent, never run. */
export function CodeEditor({
  filePath,
  initial,
  busy,
  onSubmit,
}: {
  filePath: string;
  initial: string;
  busy: boolean;
  onSubmit: (code: string) => void;
}) {
  const [code, setCode] = useState(initial);
  const [tabLeaves, setTabLeaves] = useState(false);
  const [view, setView] = useState<"edit" | "changes">("edit");
  const gutter = useRef<HTMLDivElement>(null);
  const lines = code.split("\n").length;
  const diff = useMemo(() => lineDiff(initial, code), [initial, code]);

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      setTabLeaves(true);
      return;
    }
    if (event.key !== "Tab" || tabLeaves || event.shiftKey) return;
    event.preventDefault();
    const box = event.currentTarget;
    const { selectionStart: start, selectionEnd: end } = box;
    if (code.length - (end - start) + INDENT.length > MAX) return;
    const next = code.slice(0, start) + INDENT + code.slice(end);
    box.value = next; // keep the cursor right after the inserted spaces
    box.setSelectionRange(start + INDENT.length, start + INDENT.length);
    setCode(next);
  }

  return (
    <section aria-label="Editor" className="card flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-3.5 py-2.5">
        <span className="font-mono text-sm font-medium">{filePath}</span>
        <div
          role="tablist"
          aria-label="View"
          className="ml-2 flex gap-1 rounded-control border border-border bg-bg p-[3px]"
        >
          {(
            [
              ["edit", "Edit"],
              ["changes", "Your changes"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={view === id}
              onClick={() => setView(id)}
              className="min-h-10 rounded-control px-3.5 text-[13px] font-medium text-muted aria-selected:bg-surface-2 aria-selected:font-semibold aria-selected:text-text"
            >
              {label}
            </button>
          ))}
        </div>
        <span className="text-[13px] text-muted">
          {diff.changed === 0
            ? "No changes yet"
            : `${diff.changed} ${diff.changed === 1 ? "line" : "lines"} changed`}
        </span>
        <button
          type="button"
          onClick={() => setCode(initial)}
          className="btn-secondary ml-auto min-h-10"
        >
          Reset
        </button>
        <button
          type="button"
          disabled={busy || !code.trim()}
          onClick={() => onSubmit(code)}
          className="btn-primary min-h-10"
        >
          Submit fix
        </button>
      </header>
      {view === "edit" ? (
        <>
          <div className="flex min-h-80 flex-1 overflow-hidden font-mono text-sm leading-6">
            <div
              ref={gutter}
              aria-hidden="true"
              className="select-none overflow-hidden border-r border-border bg-bg px-3 py-3 text-right text-muted"
            >
              {Array.from({ length: lines }, (_, i) => (
                <div key={i} data-testid="line-number">
                  {i + 1}
                </div>
              ))}
            </div>
            <textarea
              aria-label={`Code editor for ${filePath}`}
              aria-describedby="editor-help"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              maxLength={MAX}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              onKeyDown={onKeyDown}
              onBlur={() => setTabLeaves(false)}
              onScroll={(event) => {
                if (gutter.current)
                  gutter.current.scrollTop = event.currentTarget.scrollTop;
              }}
              className="min-w-0 flex-1 resize-none bg-bg px-3 py-3 text-text [font-variant-ligatures:none] outline-none focus-visible:outline-2 focus-visible:outline-accent"
            />
          </div>
          <p
            id="editor-help"
            className="border-t border-border px-3 py-2 text-xs text-muted"
          >
            Tab inserts spaces. Press Esc, then Tab, to move on. Up to 20,000
            characters.
          </p>
        </>
      ) : (
        <div
          role="region"
          aria-label="Your changes"
          className="min-h-80 flex-1 overflow-auto bg-bg py-3.5 font-mono text-sm leading-[26px] [font-variant-ligatures:none]"
        >
          {diff.rows.map((row, index) => (
            <div
              key={index}
              data-testid="diff-row"
              data-type={row.type}
              className={`grid grid-cols-[3rem_1.5rem_minmax(0,1fr)] whitespace-pre ${
                row.type === "remove"
                  ? "bg-fail/15 text-fail"
                  : row.type === "add"
                    ? "bg-pass/15 text-pass"
                    : "text-muted"
              }`}
            >
              <span className="pr-2.5 text-right opacity-80">
                {row.newLine ?? row.oldLine}
              </span>
              <span aria-hidden="true">
                {row.type === "remove" ? "−" : row.type === "add" ? "+" : ""}
              </span>
              <span
                data-text
                className={row.type === "same" ? "text-text" : undefined}
              >
                {row.text}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
