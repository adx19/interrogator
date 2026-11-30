"use client";

import { useState } from "react";

import {
  LEVELS,
  type Level,
  ROLES,
  type Role,
  levelName,
  roleName,
} from "../lib/sessions";

/** Role and level cards (radio groups) and the summary bar with Start. */
export function InterviewPicker({
  sessionsLeft,
  busy,
  onStart,
  onBack,
}: {
  sessionsLeft: number;
  busy: boolean;
  onStart: (role: Role, level: Level) => void;
  onBack?: () => void;
}) {
  const [role, setRole] = useState<Role | null>(null);
  const [level, setLevel] = useState<Level | null>(null);

  return (
    <div className="flex flex-col gap-8 p-5">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-md font-semibold">
          Which role are you interviewing for?
        </legend>
        <p className="text-muted">
          The role sets the topics. Questions always come from your own code.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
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

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-md font-semibold">Level</legend>
        <p className="text-muted">
          The level sets how deep the questions and the bug-fix task go.
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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

      <div className="card flex flex-wrap items-center gap-4 p-4">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">
            {role && level
              ? `${roleName(role)} · ${levelName(level)} · 8 questions and 1 bug-fix task`
              : "Choose a role and a level."}
          </p>
          <p className="text-sm text-muted">
            One sitting, about 30 to 40 minutes. 30 idle minutes ends the
            session. {sessionsLeft} of 2 sessions left today.
          </p>
        </div>
        {onBack && (
          <button type="button" onClick={onBack} className="btn-secondary">
            Back
          </button>
        )}
        <button
          type="button"
          disabled={!role || !level || busy || sessionsLeft <= 0}
          onClick={() => role && level && onStart(role, level)}
          className="btn-primary"
        >
          Start interview
        </button>
      </div>
    </div>
  );
}
