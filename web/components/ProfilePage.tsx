"use client";

import { useCallback, useEffect, useState } from "react";

import {
  type Me,
  type Preferences,
  type Stats,
  plural,
  providerLine,
} from "../lib/account";
import { api } from "../lib/api";
import type { Project } from "../lib/pipeline";
import {
  LEVELS,
  ROLES,
  VERDICT_COLOUR,
  VERDICT_LABEL,
  type SessionSummary,
} from "../lib/sessions";
import type { ThemeChoice } from "../lib/theme";
import { topicLabel } from "../lib/topics";
import { getSupabase } from "../lib/supabase";
import { ConfirmDialog } from "./ConfirmDialog";
import { ErrorCard, PageBody, Skeleton } from "./States";
import { useTheme } from "./ThemeProvider";

type Loaded = {
  me: Me;
  stats: Stats;
  projects: Project[];
  sessions: Pick<SessionSummary, "project_id">[];
};

const THEMES: { id: ThemeChoice; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

function Stat({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="card flex flex-col gap-1.5 p-5"
    >
      <span className="text-sm text-muted">{label}</span>
      <span className="font-heading text-[26px] leading-tight font-semibold">
        {children}
      </span>
    </div>
  );
}

const NONE = <span className="text-base font-normal text-muted">None yet</span>;

export function ProfilePage() {
  const { setTheme } = useTheme();
  const [data, setData] = useState<Loaded | null>(null);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [error, setError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [deleting, setDeleting] = useState<Project | null>(null); // asking about this project
  const [deleteAccount, setDeleteAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([
      api.request<Me>("/me"),
      api.request<Stats>("/me/stats"),
      api.request<Project[]>("/projects"),
      api.request<Loaded["sessions"]>("/sessions"),
    ])
      .then(([me, stats, projects, sessions]) => {
        setError(false);
        setData({ me, stats, projects, sessions });
        setPrefs(me.preferences);
      })
      .catch(() => setError(true));
  }, []);

  useEffect(load, [load]);

  async function save(change: Partial<Preferences>) {
    setSaveError(false);
    try {
      setPrefs(
        await api.request<Preferences>("/me/preferences", {
          method: "PATCH",
          body: change,
        }),
      );
    } catch {
      setSaveError(true); // the old value stays on screen
    }
  }

  async function removeProject(project: Project) {
    setBusy(true);
    setDeleteError(null);
    try {
      await api.request(`/projects/${project.id}`, { method: "DELETE" });
      setData(
        (current) =>
          current && {
            ...current,
            projects: current.projects.filter((p) => p.id !== project.id),
          },
      );
    } catch {
      setDeleteError("Couldn't delete that project. Try again.");
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  }

  async function removeAccount() {
    setBusy(true);
    setDeleteError(null);
    try {
      // The worker deletes the data and the sign-in user; this page just asks, then leaves.
      await api.request("/me/deletion-request", { method: "POST" });
      await getSupabase().auth.signOut();
    } catch {
      setDeleteError("Couldn't delete the account. Try again.");
      setBusy(false);
      setDeleteAccount(false);
    }
  }

  function chooseTheme(theme: ThemeChoice) {
    setTheme(theme); // applied and saved on this device straight away
    void save({ theme });
  }

  if (error)
    return <ErrorCard message="Couldn't load your profile." onRetry={load} />;
  if (!data || !prefs) return <Skeleton rows={6} />;

  const { me, stats, projects, sessions } = data;
  const name = me.display_name || me.email || "Your account";
  const interviews = (id: string) =>
    sessions.filter((s) => s.project_id === id).length;

  return (
    <PageBody>
      <section
        aria-label="Account"
        className="flex flex-wrap items-center gap-5 pt-8"
      >
        <span
          aria-hidden="true"
          className="flex size-16 items-center justify-center rounded-full bg-accent font-heading text-[26px] font-semibold text-on-accent"
        >
          {name[0].toUpperCase()}
        </span>
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
          <h1 className="truncate text-[30px] leading-tight font-semibold">
            {name}
          </h1>
          {me.email && <span className="text-muted">{me.email}</span>}
          <span className="text-sm text-muted">
            {providerLine(me.provider)}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void getSupabase().auth.signOut()}
          className="btn-secondary"
        >
          Sign out
        </button>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Interviews done">{stats.interviews_done}</Stat>
        <Stat label="Average score">
          {stats.average_score === null
            ? NONE
            : `${Math.round(stats.average_score)}%`}
        </Stat>
        <Stat label="Latest verdict">
          {stats.latest_verdict === null ? (
            NONE
          ) : (
            <span style={{ color: VERDICT_COLOUR[stats.latest_verdict] }}>
              {VERDICT_LABEL[stats.latest_verdict]}
            </span>
          )}
        </Stat>
        <Stat label="Weakest topic">
          {stats.weakest_topic === null
            ? NONE
            : topicLabel(stats.weakest_topic)}
        </Stat>
      </div>

      <section aria-labelledby="pref" className="card flex flex-col">
        <h2
          id="pref"
          className="border-b border-border px-6 py-4 font-heading text-lg font-semibold"
        >
          Preferences
        </h2>
        <div className="flex flex-wrap items-center gap-4 border-b border-border px-6 py-4">
          <div className="flex-1 basis-60">
            <p className="font-medium">Theme</p>
            <p className="text-sm text-muted">
              Interviews always use the dark focus room.
            </p>
          </div>
          <div
            role="radiogroup"
            aria-label="Theme"
            className="flex gap-1 rounded-control border border-border bg-bg p-1"
          >
            {THEMES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={prefs.theme === id}
                onClick={() => chooseTheme(id)}
                className="min-h-10 rounded-control px-4 text-sm font-medium text-muted aria-checked:bg-surface-2 aria-checked:font-semibold aria-checked:text-text"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 px-6 py-4">
          <div className="flex-1 basis-60">
            <p className="font-medium">Default role and level</p>
            <p className="text-sm text-muted">Saved to your account.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-sm text-muted">
              Default role
              <select
                value={prefs.default_role ?? ""}
                onChange={(e) =>
                  void save({
                    default_role: (e.target.value ||
                      null) as Preferences["default_role"],
                  })
                }
                className="input text-text"
              >
                <option value="">No default</option>
                {ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm text-muted">
              Default level
              <select
                value={prefs.default_level ?? ""}
                onChange={(e) =>
                  void save({
                    default_level: (e.target.value ||
                      null) as Preferences["default_level"],
                  })
                }
                className="input text-text"
              >
                <option value="">No default</option>
                {LEVELS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {saveError && (
          <p role="alert" className="px-6 pb-4 text-sm text-fail">
            Couldn&apos;t save that. Try again.
          </p>
        )}
      </section>

      <section aria-labelledby="data" className="card flex flex-col">
        <h2
          id="data"
          className="border-b border-border px-6 py-4 font-heading text-lg font-semibold"
        >
          Your data
        </h2>
        {projects.length === 0 && (
          <p className="px-6 py-4 text-muted">No projects yet.</p>
        )}
        <ul>
          {projects.map((project) => (
            <li
              key={project.id}
              className="flex flex-wrap items-center gap-3 border-b border-border px-6 py-3"
            >
              <span className="font-medium">{project.name}</span>
              <span className="text-sm text-muted">
                {plural(project.chunks ?? 0, "code chunk")} ·{" "}
                {plural(interviews(project.id), "interview")}
              </span>
              <button
                type="button"
                onClick={() => setDeleting(project)}
                className="btn-secondary ml-auto"
              >
                Delete project
              </button>
            </li>
          ))}
        </ul>
        <p className="px-6 py-4 text-sm text-muted">
          Deleting a project removes its code chunks and every interview and
          report made from it.
        </p>
        {deleteError && (
          <p role="alert" className="px-6 pb-4 text-sm text-fail">
            {deleteError}
          </p>
        )}
      </section>

      <section
        aria-labelledby="danger"
        className="card flex flex-wrap items-center gap-4 border-fail/50 p-6"
      >
        <div className="flex-1 basis-80">
          <h2 id="danger" className="font-heading text-lg font-semibold">
            Delete my account
          </h2>
          <p className="text-sm text-muted">
            Removes your sign-in, every project, all stored code and all
            reports. This can&apos;t be undone.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDeleteAccount(true)}
          className="btn-danger"
        >
          Delete account…
        </button>
      </section>

      <ConfirmDialog
        open={deleting !== null}
        title="Delete this project?"
        body="Its code, interviews and reports are removed. This can't be undone."
        confirmLabel="Delete"
        busy={busy}
        onConfirm={() => deleting && void removeProject(deleting)}
        onCancel={() => setDeleting(null)}
      />
      <ConfirmDialog
        open={deleteAccount}
        title="Delete your account?"
        body="You'll be signed out straight away. Your sign-in, every project, all stored code and all reports are removed when the processing worker next runs, which can take a while. This can't be undone."
        confirmLabel="Delete account"
        confirmText={me.email ?? "delete my account"}
        busy={busy}
        onConfirm={() => void removeAccount()}
        onCancel={() => setDeleteAccount(false)}
      />
    </PageBody>
  );
}
