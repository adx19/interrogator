import {
  SAMPLE_OVERALL,
  SAMPLE_REASON,
  SAMPLE_TOPICS,
  SAMPLE_VERDICT,
} from "../lib/homeSample";
import { Bar, Donut } from "./ReportView";
import { VerdictBanner } from "./VerdictBanner";

/** A small report for the Home page, made of the real report parts with sample data. */
export function SampleReport() {
  return (
    <div aria-label="Sample report" className="flex flex-col gap-4">
      <VerdictBanner
        verdict={SAMPLE_VERDICT}
        reason={SAMPLE_REASON}
        aside={<Donut percent={SAMPLE_OVERALL} />}
      />
      <div className="card flex flex-col gap-3.5 p-6">
        <p className="font-heading text-lg font-semibold">By topic</p>
        <ul className="flex flex-col gap-2.5">
          {SAMPLE_TOPICS.map(({ label, percent }) => (
            <Bar
              key={label}
              label={label}
              value={percent}
              text={`${percent}%`}
            />
          ))}
        </ul>
      </div>
      <p className="text-[13px] text-muted">Sample data, not a real result.</p>
    </div>
  );
}
