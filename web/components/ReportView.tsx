import Link from "next/link";

import { bandColour } from "../lib/projectView";
import {
  DIMENSIONS,
  DIMENSION_LABELS,
  type Report,
  type SessionState,
  answerPercent,
} from "../lib/sessions";
import { topicLabel } from "../lib/topics";
import { VerdictBanner } from "./VerdictBanner";

const pct = (value: number) => `${Math.round(value)}%`;

export function Donut({ percent }: { percent: number }) {
  const circumference = 2 * Math.PI * 58;
  return (
    <div
      role="group"
      aria-label="Overall"
      className="flex flex-col items-center gap-2"
    >
      <svg width="140" height="140" viewBox="0 0 140 140" aria-hidden="true">
        <circle
          cx="70"
          cy="70"
          r="58"
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth="14"
        />
        <circle
          cx="70"
          cy="70"
          r="58"
          fill="none"
          stroke={bandColour(percent)}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${(percent / 100) * circumference} ${circumference}`}
          transform="rotate(-90 70 70)"
        />
        <text
          x="70"
          y="79"
          textAnchor="middle"
          fontFamily="var(--font-space-grotesk)"
          fontWeight="700"
          fontSize="30"
          fill="var(--text)"
        >
          {pct(percent)}
        </text>
      </svg>
      <span className="text-[13px] text-muted">Overall, role-weighted</span>
    </div>
  );
}

export function Bar({
  label,
  value,
  text,
  colour,
}: {
  label: string;
  value: number;
  text: string;
  colour?: string;
}) {
  return (
    <li className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm sm:grid-cols-[minmax(0,9.5rem)_1fr_auto]">
      <span className="col-span-2 truncate sm:col-span-1">{label}</span>
      <span className="h-2 overflow-hidden rounded-full bg-surface-2">
        <span
          className="block h-full rounded-full"
          style={{
            width: `${Math.max(0, Math.min(100, value))}%`,
            background: colour ?? bandColour(value),
          }}
        />
      </span>
      <span className="w-16 whitespace-nowrap text-right">{text}</span>
    </li>
  );
}

/** The report body, read only from the saved scores the API returns. */
export function ReportView({
  report,
  session,
}: {
  report: Report;
  session?: SessionState; // absent on a shared report: no way back into the owner's account
}) {
  const topics = Object.entries(report.topics).sort((a, b) => b[1] - a[1]);
  const abandoned = report.status === "abandoned";

  return (
    <div className="mx-auto flex max-w-[1120px] flex-col gap-6 px-5 pt-2 pb-14 md:px-10">
      {abandoned ? (
        <p role="status" className="notice">
          This session was closed after 30 minutes without activity. Your
          answered questions are scored below.
        </p>
      ) : (
        report.verdict &&
        report.verdict_reason && (
          <VerdictBanner
            verdict={report.verdict}
            reason={report.verdict_reason}
            toPass={report.to_pass}
            aside={<Donut percent={report.overall} />}
          />
        )
      )}
      {abandoned && <Donut percent={report.overall} />}

      <div className="grid gap-4 md:grid-cols-2">
        <section
          aria-labelledby="by-topic"
          className="card flex flex-col gap-3.5 p-6"
        >
          <h2 id="by-topic" className="font-heading text-lg font-semibold">
            By topic
          </h2>
          <ul className="flex flex-col gap-2.5">
            {topics.map(([id, value]) => (
              <Bar
                key={id}
                label={topicLabel(id)}
                value={value}
                text={pct(value)}
              />
            ))}
            {report.bugfix !== null && (
              <Bar
                label="Bug fixing"
                value={report.bugfix}
                text={pct(report.bugfix)}
              />
            )}
          </ul>
        </section>

        <section
          aria-labelledby="by-dimension"
          className="card flex flex-col gap-3.5 p-6"
        >
          <h2 id="by-dimension" className="font-heading text-lg font-semibold">
            By dimension
          </h2>
          <ul className="flex flex-col gap-2.5">
            {DIMENSIONS.map((d) => (
              <Bar
                key={d}
                label={DIMENSION_LABELS[d]}
                value={(report.dimensions[d] / 4) * 100}
                text={`${report.dimensions[d].toFixed(1)}/4`}
                colour="var(--text)"
              />
            ))}
          </ul>
          <p className="text-[13px] leading-normal text-muted">
            Scored when each answer was submitted. This report reads those same
            scores.
          </p>
        </section>
      </div>

      <section aria-labelledby="answers" className="card overflow-hidden">
        <h2
          id="answers"
          className="border-b border-border px-6 py-4 font-heading text-lg font-semibold"
        >
          Answers
        </h2>
        {report.answers.map((answer) => {
          const value = answerPercent(answer);
          return (
            <details
              key={answer.position}
              className="border-b border-border last:border-b-0"
            >
              <summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-3 px-6 py-3">
                <span className="text-sm text-muted">
                  Q{answer.position} · {topicLabel(answer.topic)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {answer.question}
                </span>
                <span
                  className="font-heading text-[15px] font-semibold"
                  style={{ color: bandColour(value) }}
                >
                  {pct(value)}
                </span>
              </summary>
              <div className="flex flex-col gap-3 border-t border-border bg-bg px-6 py-4">
                <div className="flex flex-wrap gap-2">
                  {DIMENSIONS.map((d) => (
                    <span key={d} className="tag">
                      {DIMENSION_LABELS[d]} {answer.scores[d].score}
                    </span>
                  ))}
                </div>
                {DIMENSIONS.map((d) => (
                  <div key={d} className="flex flex-col gap-1">
                    <p className="text-sm">
                      <span className="text-muted">
                        {DIMENSION_LABELS[d]}:{" "}
                      </span>
                      {answer.scores[d].reason}
                    </p>
                    {answer.scores[d].quote && (
                      <blockquote className="whitespace-pre-wrap rounded-control border-l-2 border-accent bg-raised px-3 py-2 font-mono text-sm">
                        {answer.scores[d].quote}
                      </blockquote>
                    )}
                  </div>
                ))}
                {answer.flagged && (
                  <p className="text-sm text-progress">
                    Flagged: a quote could not be matched to{" "}
                    {session ? "your" : "the"} answer, so treat this score with
                    care.
                  </p>
                )}
              </div>
            </details>
          );
        })}
      </section>

      {session && (
        <div>
          <Link
            href={`/interviews/new?project=${session.project_id}`}
            className="btn-primary min-h-12 px-6"
          >
            Practise weak topics
          </Link>
        </div>
      )}
    </div>
  );
}
