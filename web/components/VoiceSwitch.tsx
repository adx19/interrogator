"use client";

import { useState } from "react";

import { canReadAloud, useVoiceMode } from "../lib/voice";

/** The Voice mode switch: questions are read aloud when it is on. Remembered per device. */
export function VoiceSwitch() {
  const { on, set } = useVoiceMode();
  const [unsupported, setUnsupported] = useState(false);

  function toggle() {
    if (!on && !canReadAloud()) {
      setUnsupported(true); // say so, and stay off
      return;
    }
    set(!on);
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Voice mode"
        onClick={toggle}
        className="btn-secondary min-h-10 gap-2"
      >
        <span
          aria-hidden="true"
          className={`inline-block h-4 w-7 rounded-full p-0.5 transition-colors ${on ? "bg-accent" : "bg-border"}`}
        >
          <span
            className={`block size-3 rounded-full bg-text transition-transform ${on ? "translate-x-3" : ""}`}
          />
        </span>
        Voice mode
      </button>
      {unsupported && (
        <p role="status" className="text-sm text-muted">
          This browser can&apos;t read questions aloud. You can still read and
          type.
        </p>
      )}
    </div>
  );
}
