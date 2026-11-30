"use client";

import { type KeyboardEvent, useRef, useState } from "react";

const MAX = 20000;
const INDENT = "    ";

/** A plain monospaced editor: line numbers, Tab inserts spaces (Escape, then Tab, moves
 * on), Reset brings back the starting code. The code is only sent, never run. */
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
  const gutter = useRef<HTMLDivElement>(null);
  const lines = code.split("\n").length;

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
    <section aria-label="Editor" className="card flex min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-sm">
          {filePath}
        </span>
        <button
          type="button"
          onClick={() => setCode(initial)}
          className="btn-secondary"
        >
          Reset
        </button>
        <button
          type="button"
          disabled={busy || !code.trim()}
          onClick={() => onSubmit(code)}
          className="btn-primary"
        >
          Submit fix
        </button>
      </header>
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
          className="min-w-0 flex-1 resize-none bg-bg px-3 py-3 text-text outline-none focus-visible:outline-2 focus-visible:outline-accent"
        />
      </div>
      <p
        id="editor-help"
        className="border-t border-border px-3 py-2 text-xs text-muted"
      >
        Tab inserts spaces. Press Esc, then Tab, to move on. Up to 20,000
        characters.
      </p>
    </section>
  );
}
