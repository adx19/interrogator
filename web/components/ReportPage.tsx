"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import { type Report, type SessionState, roleLevel } from "../lib/sessions";
import { ReportView } from "./ReportView";
import { ShareButton } from "./ShareButton";
import { ErrorCard, Skeleton } from "./States";
import { TopBar } from "./TopBar";

export function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<{
    report: Report;
    session: SessionState;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.request<Report>(`/sessions/${id}/report`),
      api.request<SessionState>(`/sessions/${id}`),
    ])
      .then(([report, session]) => setData({ report, session }))
      .catch((caught: unknown) =>
        setError(
          caught instanceof ApiError
            ? caught.message
            : "Something went wrong. Try again later.",
        ),
      );
  }, [id]);

  const breadcrumb = (
    <nav
      aria-label="Breadcrumb"
      className="flex items-center text-sm text-muted"
    >
      <Link
        href="/reports"
        className="inline-flex min-h-10 items-center underline-offset-2 hover:text-text hover:underline"
      >
        Reports
      </Link>
      <span aria-hidden="true"> / </span>
      <span aria-current="page">
        {data
          ? `${data.session.project_name} · ${roleLevel(data.session.role, data.session.level)}`
          : ""}
      </span>
    </nav>
  );

  return (
    <>
      <TopBar title="Report" breadcrumb={breadcrumb}>
        {data?.report.status === "completed" && data.report.verdict && (
          <ShareButton sessionId={id} />
        )}
      </TopBar>
      {error ? (
        <ErrorCard message={error} />
      ) : data ? (
        <ReportView report={data.report} session={data.session} />
      ) : (
        <Skeleton rows={6} />
      )}
    </>
  );
}
