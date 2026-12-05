"use client";

import { type FormEvent, type KeyboardEvent, useState } from "react";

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

  function send() {
    if (!text.trim() || busy) return;
    onSubmit(text);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send();
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      send();
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5">
      <label htmlFor="answer" className="text-sm text-muted">
        Your answer
      </label>
      <textarea
        id="answer"
        rows={9}
        maxLength={MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        className="w-full resize-y rounded-card border border-border bg-surface p-4 text-[17px] leading-relaxed text-text focus-visible:border-accent"
      />
      <div className="flex flex-wrap items-center gap-3.5">
        <span className="text-[13px] text-muted" aria-live="polite">
          {text.length.toLocaleString("en-US")} / {MAX.toLocaleString("en-US")}
        </span>
        <span className="text-[13px] text-muted">Ctrl + Enter to submit</span>
        <span className="text-[13px] text-muted">
          Scores are shown in the report at the end, not during the interview.
        </span>
        <button
          type="submit"
          disabled={!text.trim() || busy}
          className="btn-primary ml-auto min-h-12 px-6 text-base"
        >
          Submit answer
        </button>
      </div>
    </form>
  );
}
