"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import type { Project } from "../lib/pipeline";
import type { Level, Question, Role, SessionSummary } from "../lib/sessions";
import { InterviewPicker } from "./InterviewPicker";
import { ErrorCard, PageBody, Skeleton } from "./States";
import { TopBar } from "./TopBar";

type Usage = { sessions_today: number; sessions_limit: number };

export function StartInterviewPage() {
  const router = useRouter();
  const projectId = useSearchParams().get("project");
  const [project, setProject] = useState<Project | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [lastReport, setLastReport] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!projectId) return;
    Promise.all([
      api.request<Project>(`/projects/${projectId}`),
      api.request<Usage>("/usage"),
      api.request<SessionSummary[]>("/sessions"),
    ])
      .then(([loadedProject, loadedUsage, sessions]) => {
        setProject(loadedProject);
        setUsage(loadedUsage);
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
    (usage !== null && usage.sessions_today >= usage.sessions_limit);

  return (
    <>
      <TopBar
        title="Start interview"
        breadcrumb={<p className="text-sm text-muted">{project?.name ?? ""}</p>}
      />
      <PageBody>
        {limitReached && (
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
        )}
        {error && error.code !== "session_limit" && (
          <ErrorCard message={error.message} inline />
        )}
        {!project || !usage ? (
          !error && <Skeleton rows={6} />
        ) : (
          <InterviewPicker
            sessionsLeft={Math.max(
              0,
              usage.sessions_limit - usage.sessions_today,
            )}
            busy={busy || project.status !== "ready"}
            onStart={start}
            onBack={() => router.push("/projects")}
          />
        )}
      </PageBody>
    </>
  );
}
