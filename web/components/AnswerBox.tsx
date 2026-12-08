"use client";

import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from "react";

import { MESSAGES, useSpokenAnswer } from "../lib/spokenAnswer";
import {
  MAX_ANSWER_CHARS,
  MAX_RECORDING_SECONDS,
  MODEL_DOWNLOAD_MB,
} from "../lib/transcribe/config";
import { appendTranscript } from "../lib/transcribe/text";

const MAX = MAX_ANSWER_CHARS;

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The answer field with its counter; Submit answer sends the text. */
export function AnswerBox({
  busy,
  voice = false,
  onSubmit,
}: {
  busy: boolean;
  voice?: boolean; // voice mode: answers can be spoken as well as typed
  onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const [cut, setCut] = useState(false);

  // A transcript goes after whatever is in the box when it arrives, typed meanwhile or not.
  const current = useRef(text);
  useEffect(() => {
    current.current = text;
  });
  const spoken = useSpokenAnswer((heard) => {
    const added = appendTranscript(current.current, heard, MAX);
    setText(added.text);
    setCut(added.truncated);
  });
  const working =
    spoken.status === "loading" || spoken.status === "transcribing";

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
      {voice && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-3">
            {spoken.supported ? (
              <button
                type="button"
                onClick={spoken.toggle}
                disabled={working}
                className="btn-secondary min-h-11"
              >
                {spoken.status === "recording" ? "Stop recording" : "Record"}
              </button>
            ) : (
              <p className="text-sm text-muted">{MESSAGES.unsupported}</p>
            )}
            <div role="status" className="text-sm text-muted">
              {spoken.status === "recording" &&
                `Recording ${clock(spoken.seconds)} of ${clock(MAX_RECORDING_SECONDS)}`}
              {spoken.status === "transcribing" &&
                `Transcribing… ${clock(spoken.seconds)}`}
              {spoken.status === "loading" && "Getting the speech model ready…"}
            </div>
          </div>
          {spoken.progress !== null && spoken.progress < 100 && (
            <div className="flex max-w-md flex-col gap-1">
              <div
                role="progressbar"
                aria-label="Speech model download"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={spoken.progress}
                className="h-2 overflow-hidden rounded-full bg-raised"
              >
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${spoken.progress}%` }}
                />
              </div>
              <p className="text-[13px] text-muted">
                First use downloads a speech model (about {MODEL_DOWNLOAD_MB}{" "}
                MB). It is kept in your browser afterwards.
              </p>
            </div>
          )}
          {spoken.error && (
            <p role="alert" className="text-sm text-fail">
              {spoken.error}
            </p>
          )}
          {cut && (
            <p className="text-sm text-muted">
              The answer is at the 4,000 character limit, so the end of the
              transcript was left out.
            </p>
          )}
          <p className="text-[13px] text-muted">
            Your voice is turned into text on this device. The audio is not
            uploaded; only the text you submit is sent.
          </p>
        </div>
      )}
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
