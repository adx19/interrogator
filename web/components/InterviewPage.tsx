"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import {
  type AnswerResult,
  MAX_QUESTIONS,
  type Question,
  type Report,
  type SessionState,
  roleLevel,
} from "../lib/sessions";
import { useReadAloud } from "../lib/readAloud";
import { topicLabel } from "../lib/topics";
import { useVoiceMode } from "../lib/voice";
import { AnswerBox } from "./AnswerBox";
import { CodeEditor } from "./CodeEditor";
import { ConfirmDialog } from "./ConfirmDialog";
import { ErrorCard, Skeleton } from "./States";
import { StatusIcon } from "./StatusIcon";
import { VoiceSwitch } from "./VoiceSwitch";

type Turn = {
  key: string;
  meta: string;
  question: string;
  answer: string;
  ack: string;
};

const ACK = "Answer recorded.";
const STEP_MS = 2500;
const message = (caught: unknown) =>
  caught instanceof ApiError
    ? caught.message
    : "Something went wrong. Try again later.";

function meta(question: Pick<Question, "position" | "kind" | "topic">): string {
  if (question.kind === "bugfix")
    return `Question ${question.position} of ${MAX_QUESTIONS} · Bug fix`;
  const about =
    question.kind === "follow_up" ? "Follow-up" : topicLabel(question.topic);
  return `Question ${question.position} of ${MAX_QUESTIONS} · ${about}`;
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
  const [earlier, setEarlier] = useState(false);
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

  // Read the question aloud when voice mode is on. The bug-fix step is text only, and
  // speech stops while an answer is being sent.
  const voice = useVoiceMode();
  const current = session?.question;
  const readAloud = useReadAloud(
    current && current.kind !== "bugfix" && !busy ? current.text : null,
    voice.on,
  );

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

  const position = question?.position ?? turns.length + 1;
  const bugfix = question?.kind === "bugfix";

  return (
    <div
      data-room
      className="theme-dark flex min-h-dvh flex-col bg-focus text-text"
    >
      <header className="flex flex-wrap items-center gap-4 px-5 py-4 md:px-8">
        <span className="min-w-0 truncate text-sm text-muted">
          {session.project_name} · {roleLevel(session.role, session.level)}
        </span>
        {bugfix ? (
          <span className="mx-auto text-sm font-medium">{meta(question)}</span>
        ) : (
          <div
            role="group"
            aria-label={`Progress: question ${position} of ${MAX_QUESTIONS}`}
            className="mx-auto flex gap-1.5"
          >
            {Array.from({ length: MAX_QUESTIONS }, (_, index) => (
              <span
                key={index}
                className={`h-1 w-7 rounded-sm ${
                  index < position - 1
                    ? "bg-accent"
                    : index === position - 1
                      ? "bg-text"
                      : "bg-border"
                }`}
              />
            ))}
          </div>
        )}
        <span
          className="font-mono text-sm text-muted"
          aria-label="Time elapsed"
        >
          {elapsed(session.created_at, now)}
        </span>
        {!bugfix && <VoiceSwitch />}
        {!bugfix && (
          <button
            type="button"
            aria-expanded={earlier}
            onClick={() => setEarlier((open) => !open)}
            className="btn-secondary min-h-10"
          >
            Earlier answers
          </button>
        )}
        <button
          type="button"
          onClick={() => setLeaving(true)}
          className="btn-danger min-h-10"
        >
          Leave session
        </button>
      </header>

      {bugfix ? (
        <>
          <h1 className="sr-only">Fix the bug</h1>
          <div className="mx-5 mt-2 flex flex-wrap items-center gap-3.5 rounded-control border border-waitlist/40 bg-waitlist/10 px-5 py-4 md:mx-8">
            <span className="font-heading text-sm font-semibold text-waitlist">
              Symptom
            </span>
            <span className="text-base">{question.symptom}</span>
            <span className="ml-auto text-sm text-muted">
              Fix the bug in the code below. It is read and judged, not run.
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-4 px-5 pt-4 pb-6 md:px-8">
            {waiting}
            {failure}
            <CodeEditor
              filePath={question.file_path ?? ""}
              initial={question.buggy_code ?? ""}
              busy={busy}
              onSubmit={(code) => void submit(code)}
            />
          </div>
        </>
      ) : (
        <main className="mx-auto flex w-full max-w-[860px] flex-1 flex-col gap-7 px-5 pt-12 pb-10 md:px-8">
          {question && !busy && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm font-medium text-accent">
                  {meta(question)}
                </p>
                {voice.on && readAloud.supported && (
                  <button
                    type="button"
                    onClick={readAloud.replay}
                    className="btn-secondary min-h-10"
                  >
                    Replay question
                  </button>
                )}
              </div>
              <h1 className="font-heading text-[32px] leading-[1.35] font-medium">
                {question.text}
              </h1>
              {question.cited && question.cited.length > 0 && (
                <ul className="flex flex-wrap gap-2">
                  {question.cited.map((c) => (
                    <li
                      key={`${c.file_path}:${c.start_line}`}
                      className="rounded-control border border-border px-2.5 py-1.5 font-mono text-[13px] break-all text-muted"
                    >
                      {c.file_path}:{c.start_line}-{c.end_line}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {waiting}
          {failure}
          {question && !busy && (
            <AnswerBox
              key={question.id}
              busy={busy}
              voice={voice.on}
              onSubmit={(t) => void submit(t)}
            />
          )}
          <p className="mt-auto text-center text-[13px] text-muted">
            One sitting: 30 minutes without activity ends the session.
          </p>
        </main>
      )}

      {earlier && (
        <aside
          aria-label="Earlier answers"
          className="fixed top-0 right-0 z-10 flex h-dvh w-[min(420px,100vw)] flex-col gap-4 overflow-y-auto border-l border-border bg-surface p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-lg font-semibold">
              Earlier answers
            </h2>
            <button
              type="button"
              aria-label="Close earlier answers"
              onClick={() => setEarlier(false)}
              className="btn-icon"
            >
              ×
            </button>
          </div>
          {turns.length === 0 && (
            <p className="text-sm text-muted">Nothing answered yet.</p>
          )}
          {turns.map((turn) => (
            <article key={turn.key} className="flex flex-col gap-2">
              <p className="text-[13px] text-muted">{turn.meta}</p>
              <p className="font-medium">{turn.question}</p>
              <p className="rounded-control bg-surface-2 px-3 py-2 text-sm whitespace-pre-wrap">
                {turn.answer}
              </p>
            </article>
          ))}
        </aside>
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
