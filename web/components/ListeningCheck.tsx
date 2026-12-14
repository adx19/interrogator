"use client";

import { useState } from "react";

import { LISTEN_SENTENCE } from "../lib/audioCheck";
import { useReadAloud } from "../lib/readAloud";

const TIPS = [
  "Turn up the volume on your device and in this browser tab.",
  "Check that the right output is chosen, speakers or headphones.",
  "Try another browser.",
];

type Phase = "open" | "done" | "skipped";

/** Plays a fixed sentence with the same read-aloud code as the interview, so the person
 * knows they will hear the questions. Always shown, never required. */
export function ListeningCheck() {
  const { supported, speaking, replay } = useReadAloud(LISTEN_SENTENCE, false);
  const [phase, setPhase] = useState<Phase>("open");
  const [played, setPlayed] = useState(false);
  const [tips, setTips] = useState(false);

  const message =
    phase === "done"
      ? "Listening check done."
      : phase === "skipped"
        ? "Listening check skipped."
        : "";

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-heading text-[17px] font-semibold">
        Listening check
      </h3>
      {!supported ? (
        <p className="text-muted">
          This browser can&apos;t read aloud, so this check can&apos;t be done.
          You can still read and type your answers.
        </p>
      ) : (
        <>
          {phase === "open" && (
            <>
              <p className="text-muted">
                Play a short sentence to be sure you can hear the interviewer.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    replay();
                    setPlayed(true);
                  }}
                  className="btn-secondary min-h-10"
                >
                  {played ? "Play again" : "Play test sentence"}
                </button>
                <button
                  type="button"
                  disabled={!played}
                  onClick={() => setPhase("done")}
                  className="btn-primary min-h-10"
                >
                  I heard it
                </button>
                <button
                  type="button"
                  onClick={() => setPhase("skipped")}
                  className="flex min-h-10 items-center px-2 text-muted hover:text-text"
                >
                  Skip
                </button>
                {speaking && (
                  <span className="text-sm text-muted">Playing…</span>
                )}
              </div>
              <div>
                <button
                  type="button"
                  aria-expanded={tips}
                  onClick={() => setTips(!tips)}
                  className="flex min-h-10 items-center text-accent underline-offset-2 hover:underline"
                >
                  Can&apos;t hear it?
                </button>
                {tips && (
                  <ul className="mt-1 list-disc pl-5 text-muted">
                    {TIPS.map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <p role="status" className="text-muted">
              {message}
            </p>
            {phase !== "open" && (
              <button
                type="button"
                onClick={() => {
                  setPhase("open");
                  setPlayed(false);
                }}
                className="btn-secondary min-h-10"
              >
                {phase === "done" ? "Check again" : "Check now"}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
