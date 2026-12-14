"use client";

import { useState } from "react";

import {
  LEVELS,
  MAX_QUESTIONS,
  type Level,
  ROLES,
  type Role,
  levelName,
  roleName,
} from "../lib/sessions";
import { useVoiceMode } from "../lib/voice";
import { ListeningCheck } from "./ListeningCheck";
import { MicCheck } from "./MicCheck";
import { VoiceSwitch } from "./VoiceSwitch";

const STEPS = ["Role", "Level", "Briefing"] as const;

const BRIEFING = [
  {
    title: `${MAX_QUESTIONS - 1} questions, then one bug fix`, // the 8 includes the bug fix
    text: "One question at a time, about your own files. A weak answer gets a follow-up on the same code.",
    icon: (
      <>
        <rect x="3" y="4" width="16" height="14" rx="2" />
        <path d="M7 9h8M7 13h5" />
      </>
    ),
  },
  {
    title: "One sitting",
    text: "Like a real interview. 30 minutes without activity ends the session.",
    icon: (
      <>
        <circle cx="11" cy="11" r="8" />
        <path d="M11 6.5V11l3 2" />
      </>
    ),
  },
  {
    title: "No feedback until the end",
    text: "The interviewer stays neutral. Your scores and verdict appear in the report.",
    icon: <path d="M4 11.5l4.5 4.5L18 6.5" />,
  },
];

/** Role, then level, then a briefing. Back keeps the choices; the profile's defaults start chosen. */
export function InterviewPicker({
  projectName,
  sessionsLeft,
  busy,
  defaultRole = null,
  defaultLevel = null,
  onStart,
  onBack,
}: {
  projectName: string;
  sessionsLeft: number;
  busy: boolean;
  defaultRole?: Role | null;
  defaultLevel?: Level | null;
  onStart: (role: Role, level: Level) => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState(0);
  const [role, setRole] = useState<Role | null>(defaultRole);
  const [level, setLevel] = useState<Level | null>(defaultLevel);
  const voice = useVoiceMode();

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-7 px-5 pt-6 pb-14">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <button
          type="button"
          onClick={onBack}
          className="flex min-h-11 items-center text-muted hover:text-text"
        >
          ← Back to {projectName}
        </button>
        <ol
          aria-label="Steps"
          className="ml-auto flex items-center gap-2.5 text-sm"
        >
          {STEPS.map((name, index) => (
            <li
              key={name}
              aria-current={index === step ? "step" : undefined}
              className={`flex items-center gap-2 ${
                index === step ? "font-semibold text-text" : "text-muted"
              }`}
            >
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className="mr-1.5 h-px w-8 bg-border"
                />
              )}
              {index < step ? (
                <span
                  aria-hidden="true"
                  className="flex size-[22px] items-center justify-center rounded-full bg-accent text-on-accent"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 12 12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M2.5 6.2l2.2 2.2L9.5 3.6" />
                  </svg>
                </span>
              ) : (
                <span
                  aria-hidden="true"
                  className={`size-[22px] rounded-full border-2 ${
                    index === step ? "border-accent" : "border-border"
                  }`}
                />
              )}
              {name}
              {index < step && <span className="sr-only">(done)</span>}
            </li>
          ))}
        </ol>
      </div>

      {step === 0 && (
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">Role</legend>
          <h1 className="text-[34px] leading-tight font-bold">
            Which role are you interviewing for?
          </h1>
          <p className="text-lg text-muted">
            The role sets the topics. Questions always come from your own code.
          </p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {ROLES.map((item) => (
              <label key={item.id} className="pick">
                <input
                  type="radio"
                  name="role"
                  value={item.id}
                  checked={role === item.id}
                  onChange={() => setRole(item.id)}
                />
                <span className="tag w-fit font-mono">{item.tag}</span>
                <span className="font-semibold">{item.name}</span>
                <span className="text-sm text-muted">{item.topics}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {step === 1 && (
        <fieldset className="flex flex-col gap-3">
          <legend className="sr-only">Level</legend>
          <h1 className="text-[34px] leading-tight font-bold">Level</h1>
          <p className="text-lg text-muted">
            The level sets how deep the questions and the bug-fix task go.
          </p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {LEVELS.map((item) => (
              <label key={item.id} className="pick">
                <input
                  type="radio"
                  name="level"
                  value={item.id}
                  checked={level === item.id}
                  onChange={() => setLevel(item.id)}
                />
                <span className="font-semibold">{item.name}</span>
                <span className="text-sm text-muted">{item.line}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {step < 2 && (
        <div className="flex flex-wrap items-center gap-3.5">
          {step > 0 && (
            <button
              type="button"
              onClick={() => setStep(step - 1)}
              className="btn-secondary"
            >
              Back
            </button>
          )}
          <button
            type="button"
            disabled={step === 0 ? !role : !level}
            onClick={() => setStep(step + 1)}
            className="btn-primary min-h-12 px-6 text-base"
          >
            Next
          </button>
          <span className="ml-auto text-sm text-muted">
            {sessionsLeft} of 2 interviews left today
          </span>
        </div>
      )}

      {step === 2 && role && level && (
        <>
          <div className="flex flex-col gap-2.5">
            <p className="font-medium text-accent">
              {roleName(role)} · {levelName(level)} · {projectName}
            </p>
            <h1 className="text-[40px] leading-[1.1] font-bold tracking-tight">
              Before you go in
            </h1>
            <p className="text-lg leading-relaxed text-muted">
              The interviewer has read your code. Here is how the next 30 to 40
              minutes work.
            </p>
          </div>
          <div className="card flex flex-col">
            {BRIEFING.map(({ title, text, icon }) => (
              <div
                key={title}
                className="flex gap-4 border-b border-border px-6 py-5 last:border-b-0"
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 22 22"
                  aria-hidden="true"
                  className="mt-0.5 flex-none"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {icon}
                </svg>
                <div>
                  <h2 className="mb-1 font-heading text-[17px] font-semibold">
                    {title}
                  </h2>
                  <p className="leading-normal text-muted">{text}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="card flex flex-wrap items-center gap-4 px-6 py-4">
            <VoiceSwitch />
            <p className="min-w-0 flex-1 basis-60 text-sm text-muted">
              Questions are read aloud with your browser&apos;s own voices. You
              can type your answers or record them. Off unless you turn it on.
            </p>
          </div>
          <section
            aria-labelledby="audio-checks"
            className="card flex flex-col gap-6 px-6 py-5"
          >
            <div className="flex flex-col gap-1">
              <h2
                id="audio-checks"
                className="font-heading text-[17px] font-semibold"
              >
                Check your audio
              </h2>
              <p className="text-sm text-muted">
                Optional. Neither check stops you from entering the interview.
              </p>
            </div>
            <ListeningCheck />
            {voice.on && <MicCheck />}
          </section>
          <div className="flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              disabled={busy || sessionsLeft <= 0}
              onClick={() => onStart(role, level)}
              className="btn-primary min-h-[52px] px-7 text-[17px]"
            >
              Enter the interview
            </button>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="flex min-h-11 items-center px-4 font-medium text-muted hover:text-text"
            >
              Change level
            </button>
            <span className="ml-auto text-sm text-muted">
              {sessionsLeft} of 2 interviews left today
            </span>
          </div>
        </>
      )}
    </div>
  );
}
