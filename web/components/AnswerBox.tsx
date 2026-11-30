"use client";

import { type FormEvent, useState } from "react";

const MAX = 4000;

/** The answer field with its counter; Submit answer sends the text. */
export function AnswerBox({
  busy,
  onSubmit,
}: {
  busy: boolean;
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    onSubmit(text);
  }

  return (
    <form onSubmit={submit} className="card flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor="answer" className="text-sm font-semibold">
          Your answer
        </label>
        <span className="font-mono text-xs text-muted" aria-live="polite">
          {text.length} / {MAX.toLocaleString("en-US")}
        </span>
      </div>
      <textarea
        id="answer"
        rows={6}
        maxLength={MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="input min-h-36 resize-y py-2"
      />
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-sm text-muted">
          Scores are shown in the report at the end, not during the interview.
        </p>
        <button
          type="submit"
          disabled={!text.trim() || busy}
          className="btn-primary"
        >
          Submit answer
        </button>
      </div>
    </form>
  );
}
