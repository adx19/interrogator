"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import {
  type AnswerResult,
  MAX_FOLLOW_UPS,
  MAX_QUESTIONS,
  type Question,
  type Report,
  type SessionState,
  roleLevel,
} from "../lib/sessions";
import { topicLabel } from "../lib/topics";
import { AnswerBox } from "./AnswerBox";
import { CodeEditor } from "./CodeEditor";
import { ConfirmDialog } from "./ConfirmDialog";
import { ErrorCard, Skeleton } from "./States";
import { type IconStatus, StatusIcon } from "./StatusIcon";

type Turn = {
  key: string;
  meta: string;
  question: string;
  answer: string;
  ack: string;
};

const ACK = "Answer recorded.";
const STEP_MS = 2500;
const TOPIC_ICON: Record<string, IconStatus> = {
  done: "ready",
  current: "progress",
  waiting: "waiting",
};

const message = (caught: unknown) =>
  caught instanceof ApiError
    ? caught.message
    : "Something went wrong. Try again later.";

function meta(question: Pick<Question, "position" | "kind" | "topic">): string {
  if (question.kind === "bugfix")
    return `Question ${question.position} of ${MAX_QUESTIONS} · Bug fixing`;
  const about =
    question.kind === "follow_up" ? "Follow-up" : topicLabel(question.topic);
  return `Interviewer · Question ${question.position} of ${MAX_QUESTIONS} · ${about}`;
}

function elapsed(since: string, now: number): string {
  const seconds = Math.max(
    0,
    Math.floor((now - new Date(since).getTime()) / 1000),
  );
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function InterviewPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [session, setSession] = useState<SessionState | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const toReport = useCallback(
    () => router.replace(`/interviews/${id}/report`),
    [id, router],
  );

  const refresh = useCallback(async () => {
    const state = await api.request<SessionState>(`/sessions/${id}`);
    if (state.status !== "active") return toReport();
    setSession(state);
    return state;
  }, [id, toReport]);

  const resume = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.request<AnswerResult>(
        `/sessions/${id}/continue`,
        { method: "POST" },
      );
      if (result.complete) return toReport();
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }, [id, refresh, toReport]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const state = await refresh();
        if (!state || cancelled) return;
        const report = await api.request<Report>(`/sessions/${id}/report`);
        if (cancelled) return;
        setTurns(
          report.answers.map((a) => ({
            key: `q${a.position}`,
            meta: meta(a as Pick<Question, "position" | "kind" | "topic">),
            question: a.question,
            answer: a.answer,
            ack: ACK,
          })),
        );
        if (!state.question) await resume(); // no current question: ask the API to go on
      } catch (caught) {
        if (!cancelled) setError(message(caught));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, refresh, resume]);

  // The elapsed timer.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Warn before leaving the page while the session is running.
  const active = session?.status === "active";
  useEffect(() => {
    if (!active) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);

  // The waiting card moves through its steps while the API works.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(
      () => setStep((n) => Math.min(n + 1, 3)),
      STEP_MS,
    );
    return () => {
      clearInterval(timer);
      setStep(0);
    };
  }, [busy]);

  async function submit(text: string) {
    const question = session?.question;
    if (!question) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.request<AnswerResult>(
        `/sessions/${id}/answers`,
        {
          method: "POST",
          body: { question_id: question.id, text },
        },
      );
      setTurns((list) => [
        ...list,
        {
          key: question.id,
          meta: meta(question),
          question: question.text,
          answer: text,
          ack: result.acknowledgement,
        },
      ]);
      if (result.complete) return toReport();
      await refresh();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    try {
      await api.request(`/sessions/${id}/abandon`, { method: "POST" });
      toReport();
    } catch (caught) {
      setError(message(caught));
      setLeaving(false);
    }
  }

  if (!session)
    return error ? <ErrorCard message={error} /> : <Skeleton rows={6} />;

  const question = session.question;
  const file = question?.cited?.[0]?.file_path ?? "your code";
  const steps = [
    "Reading your answer",
    `Checking it against ${file}`,
    "Scoring against the rubric",
    "Writing the next question",
  ];

  const waiting = busy && (
    <div role="status" className="card flex flex-col gap-2 p-4">
      <ol className="flex flex-col gap-2">
        {steps.map((label, index) => (
          <li key={label} className="flex items-center gap-2">
            <StatusIcon
              status={
                index < step ? "ready" : index === step ? "progress" : "waiting"
              }
            />
            <span className={index <= step ? "" : "text-muted"}>{label}</span>
          </li>
        ))}
      </ol>
      <p className="text-sm text-muted">
        The first request after a quiet spell can take up to a minute.
      </p>
    </div>
  );

  const failure = error && !busy && (
    <div
      role="alert"
      className="card flex flex-wrap items-center gap-3 border-failed/60 p-4"
    >
      <p className="flex-1">{error}</p>
      <button
        type="button"
        onClick={() => void resume()}
        className="btn-secondary"
      >
        Try again
      </button>
    </div>
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3">
        <h1 className="min-w-0 truncate text-lg font-semibold">
          {session.project_name}
        </h1>
        <span className="tag">{roleLevel(session.role, session.level)}</span>
        <span
          className="font-mono text-sm text-muted"
          aria-label="Time elapsed"
        >
          {elapsed(session.created_at, now)}
        </span>
        <button
          type="button"
          onClick={() => setLeaving(true)}
          className="btn-danger ml-auto"
        >
          Leave session
        </button>
      </header>

      {question?.kind === "bugfix" ? (
        <div className="grid flex-1 gap-5 p-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
          <div className="flex flex-col gap-4">
            <p className="text-sm text-muted">{meta(question)}</p>
            <h2 className="text-lg font-semibold">Fix the bug</h2>
            <div className="card flex flex-col gap-1 p-4">
              <p className="text-sm font-semibold text-band-mid">Symptom</p>
              <p>{question.symptom}</p>
            </div>
            <p className="text-muted">
              Find the cause and fix it in the editor. Your fix is read and
              judged, not run. Change as little as you need to.
            </p>
            {waiting}
            {failure}
          </div>
          <CodeEditor
            filePath={question.file_path ?? ""}
            initial={question.buggy_code ?? ""}
            busy={busy}
            onSubmit={(code) => void submit(code)}
          />
        </div>
      ) : (
        <div className="grid flex-1 gap-5 p-5 lg:grid-cols-[1fr_18rem]">
          <section
            aria-label="Conversation"
            className="flex min-w-0 flex-col gap-4"
          >
            {turns.map((turn) => (
              <div key={turn.key} className="flex flex-col gap-3">
                <article className="card flex flex-col gap-1 p-4">
                  <p className="text-sm text-muted">{turn.meta}</p>
                  <p>{turn.question}</p>
                </article>
                <p className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-card border border-accent/40 bg-accent/15 px-4 py-3">
                  {turn.answer}
                </p>
                <p className="text-sm text-muted">{turn.ack}</p>
              </div>
            ))}
            {question && !busy && (
              <article
                className="card flex flex-col gap-1 p-4"
                aria-label="Current question"
              >
                <p className="text-sm text-muted">{meta(question)}</p>
                <p>{question.text}</p>
              </article>
            )}
            {waiting}
            {failure}
            {question && !busy && (
              <AnswerBox
                key={question.id}
                busy={busy}
                onSubmit={(t) => void submit(t)}
              />
            )}
          </section>

          <aside className="flex flex-col gap-5">
            <section
              aria-labelledby="topics"
              className="card flex flex-col gap-2 p-4"
            >
              <h2 id="topics" className="text-sm font-semibold">
                Topics
              </h2>
              <ul className="flex flex-col gap-2">
                {session.topics.map((topic) => (
                  <li
                    key={topic.id}
                    className="flex items-center gap-2 text-sm"
                  >
                    <StatusIcon status={TOPIC_ICON[topic.state]} />
                    <span
                      className={topic.state === "waiting" ? "text-muted" : ""}
                    >
                      {topicLabel(topic.id)}
                      {topic.state === "current" && question?.follow_up
                        ? ` · Follow-up ${question.follow_up} of ${MAX_FOLLOW_UPS}`
                        : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
            {question?.cited && question.cited.length > 0 && (
              <section
                aria-labelledby="about"
                className="card flex flex-col gap-2 p-4"
              >
                <h2 id="about" className="text-sm font-semibold">
                  This question is about
                </h2>
                <ul className="flex flex-col gap-1 font-mono text-xs">
                  {question.cited.map((c) => (
                    <li
                      key={`${c.file_path}:${c.start_line}`}
                      className="break-all"
                    >
                      {c.file_path}:{c.start_line}-{c.end_line}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <p className="text-sm text-muted">
              One sitting: 30 minutes without activity ends the session.
            </p>
          </aside>
        </div>
      )}

      <ConfirmDialog
        open={leaving}
        title="Leave this session?"
        body="The session ends now and gets no verdict. Your answered questions stay in its report."
        confirmLabel="Leave session"
        busy={false}
        onConfirm={() => void leave()}
        onCancel={() => setLeaving(false)}
      />
    </div>
  );
}
