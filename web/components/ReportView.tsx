import Link from "next/link";
import type { ReactNode } from "react";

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

function Metric({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="card flex flex-col gap-1 p-4"
    >
      <p className="text-sm text-muted">{label}</p>
      {children}
    </div>
  );
}

function Donut({ percent }: { percent: number }) {
  const circumference = 2 * Math.PI * 22;
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
      <circle
        cx="28"
        cy="28"
        r="22"
        fill="none"
        stroke="var(--border)"
        strokeWidth="6"
      />
      <circle
        cx="28"
        cy="28"
        r="22"
        fill="none"
        stroke={bandColour(percent)}
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={`${(percent / 100) * circumference} ${circumference}`}
        transform="rotate(-90 28 28)"
      />
    </svg>
  );
}

function Bar({
  label,
  value,
  text,
}: {
  label: string;
  value: number;
  text: string;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3">
      <span className="truncate">{label}</span>
      <span className="h-2 overflow-hidden rounded-full bg-raised">
        <span
          className="block h-full rounded-full"
          style={{
            width: `${Math.max(0, Math.min(100, value))}%`,
            background: bandColour(value),
          }}
        />
      </span>
      <span className="w-20 whitespace-nowrap text-right font-mono text-sm">
        {text}
      </span>
    </li>
  );
}

/** The report body, read only from the saved scores the API returns. */
export function ReportView({
  report,
  session,
}: {
  report: Report;
  session: SessionState;
}) {
  const topics = Object.entries(report.topics).sort((a, b) => b[1] - a[1]);
  const average =
    DIMENSIONS.reduce((sum, d) => sum + report.dimensions[d], 0) /
    DIMENSIONS.length;
  const abandoned = report.status === "abandoned";

  return (
    <div className="flex max-w-4xl flex-col gap-6 p-5">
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
          />
        )
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Overall">
          <div className="flex items-center gap-3">
            <Donut percent={report.overall} />
            <div>
              <p
                className="text-xl font-semibold"
                style={{ color: bandColour(report.overall) }}
              >
                {pct(report.overall)}
              </p>
              <p className="text-sm text-muted">
                {average.toFixed(1)} of 4 on average
              </p>
            </div>
          </div>
        </Metric>
        <Metric label="Questions">
          <p className="text-xl font-semibold">{report.answers.length}</p>
        </Metric>
        <Metric label="Strongest topic">
          <p className="font-semibold">
            {topics.length ? topicLabel(topics[0][0]) : "None yet"}
          </p>
        </Metric>
        <Metric label="Weakest topic">
          <p className="font-semibold">
            {topics.length
              ? topicLabel(topics[topics.length - 1][0])
              : "None yet"}
          </p>
        </Metric>
      </div>

      <section
        aria-labelledby="by-topic"
        className="card flex flex-col gap-3 p-4"
      >
        <h2 id="by-topic" className="font-semibold">
          By topic
        </h2>
        <ul className="flex flex-col gap-2">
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
        className="card flex flex-col gap-3 p-4"
      >
        <h2 id="by-dimension" className="font-semibold">
          By dimension
        </h2>
        <p className="text-sm text-muted">
          Each answer is scored 0 to 4 on every dimension when you submit it.
          This report reads those same scores.
        </p>
        <ul className="flex flex-col gap-2">
          {DIMENSIONS.map((d) => (
            <Bar
              key={d}
              label={DIMENSION_LABELS[d]}
              value={(report.dimensions[d] / 4) * 100}
              text={`${report.dimensions[d].toFixed(1)} of 4`}
            />
          ))}
        </ul>
      </section>

      <section aria-labelledby="answers" className="flex flex-col gap-2">
        <h2 id="answers" className="font-semibold">
          Answers
        </h2>
        {report.answers.map((answer) => {
          const value = answerPercent(answer);
          return (
            <details key={answer.position} className="card">
              <summary className="flex min-h-12 cursor-pointer flex-wrap items-center gap-3 px-4 py-2">
                <span className="text-sm text-muted">
                  Q{answer.position} · {topicLabel(answer.topic)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {answer.question}
                </span>
                <span
                  className="font-mono text-sm"
                  style={{ color: bandColour(value) }}
                >
                  {pct(value)}
                </span>
              </summary>
              <div className="flex flex-col gap-3 border-t border-border px-4 py-3">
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
                    Flagged: a quote could not be matched to your answer, so
                    treat this score with care.
                  </p>
                )}
              </div>
            </details>
          );
        })}
      </section>

      <div>
        <Link
          href={`/interviews/new?project=${session.project_id}`}
          className="btn-primary"
        >
          Practise weak topics
        </Link>
      </div>
    </div>
  );
}
