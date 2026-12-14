import { SAMPLE_OVERALL, SAMPLE_VERDICT } from "../lib/homeSample";
import { VERDICT_COLOUR, VERDICT_LABEL } from "../lib/sessions";

/** The hero's product preview: the interview room with a sample question, and a verdict
 * chip. Plain markup with sample data, not a picture. */
export function HeroPreview() {
  return (
    <div className="relative min-w-0 flex-1 basis-[460px] pt-4">
      <div
        aria-label="Example question"
        className="theme-dark flex flex-col gap-4 rounded-card border border-accent/30 bg-surface-2 p-7 text-text shadow-2xl"
      >
        <div className="flex justify-between gap-3 text-[13px] text-muted">
          <span>Backend · Junior</span>
          <span>Question 3 of 8</span>
        </div>
        <p className="font-heading text-[23px] leading-snug font-medium [overflow-wrap:anywhere]">
          Why does{" "}
          <code className="font-mono text-base text-accent sm:text-xl">
            create_project
          </code>{" "}
          call{" "}
          <code className="font-mono text-base text-accent sm:text-xl">
            check_daily_limit
          </code>{" "}
          before it writes anything?
        </p>
        <p className="border-t border-border pt-3.5 font-mono text-[13px] text-muted">
          api/routes.py · lines 40 to 72
        </p>
        <p className="rounded-control border border-border bg-surface px-4 py-3.5 text-[15px] text-muted">
          Your answer…
        </p>
      </div>
      <p
        className="absolute top-0 right-4 inline-flex min-h-8 items-center gap-2 rounded-control border border-border bg-surface px-3 text-[13px] font-semibold shadow-lg"
        style={{ color: VERDICT_COLOUR[SAMPLE_VERDICT] }}
      >
        <span
          aria-hidden="true"
          className="size-2 rounded-full"
          style={{ background: VERDICT_COLOUR[SAMPLE_VERDICT] }}
        />
        {VERDICT_LABEL[SAMPLE_VERDICT]}, {SAMPLE_OVERALL}%
      </p>
    </div>
  );
}
