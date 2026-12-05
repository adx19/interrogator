import type { ReactNode } from "react";

import { VERDICT_COLOUR, VERDICT_LABEL, type Verdict } from "../lib/sessions";

/** The predicted outcome, first in the report: the verdict word large, the reason, and an optional side element. */
export function VerdictBanner({
  verdict,
  reason,
  toPass,
  aside,
}: {
  verdict: Verdict;
  reason: string;
  toPass?: string | null;
  aside?: ReactNode;
}) {
  return (
    <section
      aria-labelledby="verdict-title"
      data-verdict={verdict}
      className="card flex flex-wrap items-center gap-8 rounded-[14px] p-8"
    >
      <div className="flex flex-1 basis-[420px] flex-col gap-3">
        <p id="verdict-title" className="text-sm text-muted">
          Predicted outcome
        </p>
        <h2
          className="font-heading text-[56px] leading-none font-bold tracking-tight"
          style={{ color: VERDICT_COLOUR[verdict] }}
        >
          {VERDICT_LABEL[verdict]}
        </h2>
        <p className="text-lg leading-relaxed">{reason}</p>
        {toPass && <p className="leading-relaxed">{toPass}</p>}
        <p className="text-[15px] leading-relaxed text-muted">
          This is a prediction from one practice session, not a real hiring
          result.
        </p>
      </div>
      {aside}
    </section>
  );
}
