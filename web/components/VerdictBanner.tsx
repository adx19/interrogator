import { VERDICT_COLOUR, VERDICT_LABEL, type Verdict } from "../lib/sessions";

const ORDER: Verdict[] = ["fail", "waitlist", "pass"];

/** The predicted outcome first in the report: colour by verdict, pills with the current one filled. */
export function VerdictBanner({
  verdict,
  reason,
}: {
  verdict: Verdict;
  reason: string;
}) {
  return (
    <section
      aria-labelledby="verdict-title"
      data-verdict={verdict}
      style={{ ["--verdict" as string]: VERDICT_COLOUR[verdict] }}
      className="verdict flex flex-col gap-3 rounded-card border p-5"
    >
      <p id="verdict-title" className="text-sm text-muted">
        Predicted outcome
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <h2
          className="flex-1 text-xl font-semibold"
          style={{ color: "var(--verdict)" }}
        >
          {VERDICT_LABEL[verdict]}
        </h2>
        <div className="flex gap-2" aria-label="Possible outcomes">
          {ORDER.map((item) => (
            <span
              key={item}
              aria-current={item === verdict ? "true" : undefined}
              className="pill"
              style={{ ["--pill" as string]: VERDICT_COLOUR[item] }}
            >
              {VERDICT_LABEL[item]}
            </span>
          ))}
        </div>
      </div>
      <p>{reason}</p>
      <p className="text-sm text-muted">
        This is a prediction from one practice session, not a real hiring
        result.
      </p>
    </section>
  );
}
