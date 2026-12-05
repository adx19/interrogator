"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import type { Me } from "../lib/account";
import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import type { Project } from "../lib/pipeline";
import type { Level, Question, Role, SessionSummary } from "../lib/sessions";
import { InterviewPicker } from "./InterviewPicker";
import { ErrorCard, PAGE, PageBody, Skeleton } from "./States";
import { TopBar } from "./TopBar";

export function StartInterviewPage() {
  const router = useRouter();
  const projectId = useSearchParams().get("project");
  const [project, setProject] = useState<Project | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [lastReport, setLastReport] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    Promise.all([
      api.request<Project>(`/projects/${projectId}`),
      api.request<Me>("/me"),
      api.request<SessionSummary[]>("/sessions"),
    ])
      .then(([loadedProject, loadedMe, sessions]) => {
        setProject(loadedProject);
        setMe(loadedMe);
        setLastReport(
          sessions.find((s) => s.status === "completed")?.id ?? null,
        );
      })
      .catch((caught: unknown) =>
        setError(
          caught instanceof ApiError
            ? caught
            : new ApiError(
                0,
                "unknown",
                "Something went wrong. Try again later.",
              ),
        ),
      );
  }, [projectId]);

  async function start(role: Role, level: Level) {
    setBusy(true);
    setError(null);
    try {
      const started = await api.request<{
        session_id: string;
        question: Question;
      }>("/sessions", {
        method: "POST",
        body: { project_id: projectId, role, level },
      });
      router.push(`/interviews/${started.session_id}`);
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught
          : new ApiError(
              0,
              "unknown",
              "Something went wrong. Try again later.",
            ),
      );
      setBusy(false);
    }
  }

  if (!projectId)
    return (
      <>
        <TopBar title="Start interview" />
        <ErrorCard message="Choose a ready project first, then start the interview from it." />
        <PageBody>
          <Link href="/projects" className="btn-secondary w-fit">
            Go to projects
          </Link>
        </PageBody>
      </>
    );

  const limitReached =
    error?.code === "session_limit" ||
    (me !== null && me.usage.sessions_today >= me.usage.sessions_limit);

  return (
    <>
      {limitReached && (
        <div className="mx-auto w-full max-w-[760px] px-5 pt-6">
          <div role="alert" className="notice">
            <p className="font-semibold">
              You&apos;ve used today&apos;s 2 sessions
            </p>
            <p>
              {error?.code === "session_limit"
                ? error.message
                : "New sessions open again at midnight Pacific time."}
            </p>
            {lastReport && (
              <Link
                href={`/interviews/${lastReport}/report`}
                className="btn-secondary w-fit"
              >
                Review last report
              </Link>
            )}
          </div>
        </div>
      )}
      {error && error.code !== "session_limit" && (
        <div className={`${PAGE} pt-6`}>
          <ErrorCard message={error.message} inline />
        </div>
      )}
      {!project || !me ? (
        !error && <Skeleton rows={6} />
      ) : (
        <InterviewPicker
          projectName={project.name}
          sessionsLeft={Math.max(
            0,
            me.usage.sessions_limit - me.usage.sessions_today,
          )}
          busy={busy || project.status !== "ready"}
          defaultRole={me.preferences.default_role}
          defaultLevel={me.preferences.default_level}
          onStart={start}
          onBack={() => router.push("/projects")}
        />
      )}
    </>
  );
}
