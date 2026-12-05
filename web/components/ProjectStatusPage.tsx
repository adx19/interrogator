"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import {
  type Project,
  type StepState,
  isWaitingForWorker,
  pipeline,
} from "../lib/pipeline";
import { ConfirmDialog } from "./ConfirmDialog";
import { ErrorCard, PageBody, Skeleton } from "./States";
import { type IconStatus, StatusIcon } from "./StatusIcon";
import { TopBar } from "./TopBar";

const POLL_MS = 3000;

const STATE: Record<StepState, { icon: IconStatus; label: string }> = {
  done: { icon: "ready", label: "Done" },
  active: { icon: "progress", label: "In progress" },
  waiting: { icon: "waiting", label: "Waiting" },
  failed: { icon: "failed", label: "Failed" },
};

const message = (caught: unknown) =>
  caught instanceof ApiError
    ? caught.message
    : "Something went wrong. Try again later.";

export function ProjectStatusPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [project, setProject] = useState<Project | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .request<Project>(`/projects/${id}`)
      .then((loaded) => {
        setProject(loaded);
        setError(null);
        setNow(new Date());
      })
      .catch((caught: unknown) => setError(message(caught)));
  }, [id]);

  useEffect(load, [load]);

  // Poll every 3 s until the project is ready or failed.
  const finished = project?.status === "ready" || project?.status === "failed";
  useEffect(() => {
    if (finished) return;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [finished, load]);

  async function remove() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.request(`/projects/${id}`, { method: "DELETE" });
      setConfirming(false); // close the dialog first, or it blocks the next page
      router.push("/projects");
    } catch (caught) {
      setDeleteError(message(caught));
      setDeleting(false);
      setConfirming(false);
    }
  }

  const breadcrumb = (
    <nav
      aria-label="Breadcrumb"
      className="flex items-center text-sm text-muted"
    >
      <Link
        href="/projects"
        className="inline-flex min-h-10 items-center underline-offset-2 hover:text-text hover:underline"
      >
        Projects
      </Link>
      <span aria-hidden="true"> / </span>
      <span aria-current="page">{project?.name ?? ""}</span>
    </nav>
  );

  if (error && !project)
    return (
      <>
        <TopBar title="Ingestion" breadcrumb={breadcrumb} />
        <ErrorCard message={error} onRetry={load} />
      </>
    );
  if (!project)
    return (
      <>
        <TopBar title="Ingestion" breadcrumb={breadcrumb} />
        <Skeleton rows={6} />
      </>
    );

  const retry = new URLSearchParams({
    new: "github",
    url: project.source_url ?? "",
    name: project.name,
  });
  const asZip = new URLSearchParams({ new: "zip", name: project.name });

  return (
    <>
      <TopBar title="Ingestion" breadcrumb={breadcrumb}>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="btn-danger"
        >
          Delete project
        </button>
      </TopBar>
      <PageBody>
        <p className="text-sm text-muted">
          <span className="font-mono text-text">
            {project.source_type === "github"
              ? project.source_url
              : "Zip upload"}
          </span>
          {project.commit_sha && (
            <>
              {" "}
              at commit{" "}
              <span className="font-mono text-text">
                {project.commit_sha.slice(0, 7)}
              </span>
            </>
          )}
          . Your PC&apos;s worker must be running for this to finish.
        </p>

        {isWaitingForWorker(project, now) && (
          <div role="status" className="notice">
            <p>
              Ingestion is waiting. Your project is queued and will be processed
              when the worker comes back online. You don&apos;t need to upload
              it again.
            </p>
          </div>
        )}
        {deleteError && <ErrorCard message={deleteError} inline />}

        <ol
          className="card divide-y divide-border"
          aria-label="Ingestion steps"
        >
          {pipeline(project).map((step) => (
            <li
              key={step.name}
              className="flex min-h-14 items-center gap-3 px-4 py-2"
            >
              <StatusIcon status={STATE[step.state].icon} />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{step.name}</p>
                {step.detail && (
                  <p className="text-sm text-muted">{step.detail}</p>
                )}
              </div>
              <span className="text-sm text-muted">
                {STATE[step.state].label}
              </span>
            </li>
          ))}
        </ol>

        {project.status === "failed" && (
          <div
            role="alert"
            className="card flex flex-col gap-3 border-failed/60 p-4"
          >
            <p>{project.error ?? "Something went wrong. Try again later."}</p>
            <div className="flex flex-wrap gap-2">
              {project.source_type === "github" && (
                <Link href={`/projects?${retry}`} className="btn-secondary">
                  Try again
                </Link>
              )}
              <Link href={`/projects?${asZip}`} className="btn-secondary">
                Upload a zip instead
              </Link>
            </div>
          </div>
        )}
        {project.status === "ready" && (
          <div>
            <Link
              href={`/interviews/new?project=${project.id}`}
              className="btn-primary"
            >
              Start interview
            </Link>
          </div>
        )}
      </PageBody>
      <ConfirmDialog
        open={confirming}
        title="Delete this project?"
        body="Its code, interviews and reports are removed. This can't be undone."
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
