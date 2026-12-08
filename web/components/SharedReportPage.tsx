"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ApiError, createApiClient } from "../lib/apiClient";
import { type Report, type SharedReport, roleLevel } from "../lib/sessions";
import { Logo } from "./Logo";
import { ReportView } from "./ReportView";
import { ErrorCard, Skeleton } from "./States";
import { SiteFooter } from "./SiteFooter";

// No sign-in here: this client never sends a token.
const publicApi = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "",
  getToken: async () => null,
  onUnauthorized: () => undefined,
});

/** The report as the viewer sees it: the shared fields only, with no judge quotes. */
function asReport(shared: SharedReport): Report {
  return {
    ...shared,
    status: "completed",
    answers: shared.answers.map((answer) => ({
      ...answer,
      scores: Object.fromEntries(
        Object.entries(answer.scores).map(([dimension, value]) => [
          dimension,
          { ...value, quote: "" },
        ]),
      ) as Report["answers"][number]["scores"],
    })),
  };
}

const NOT_FOUND = "This link does not exist or was turned off.";

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/** The public page for a shared report, at /r#<token>. Always light, and never indexed. */
export function SharedReportPage() {
  const [report, setReport] = useState<SharedReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // The token is after the # in the address, which the browser never sends anywhere:
    // it goes to the API in a header, so no server log or URL holds it.
    const token = window.location.hash.slice(1);
    const loading = token
      ? publicApi.request<SharedReport>("/shared", {
          headers: { "X-Share-Token": token },
        })
      : Promise.reject(new ApiError(404, "not_found", NOT_FOUND));
    loading
      .then(setReport)
      .catch((caught: unknown) =>
        setError(
          caught instanceof ApiError
            ? caught.message
            : "Something went wrong. Try again later.",
        ),
      );
  }, []);

  return (
    <div className="theme-light flex min-h-dvh flex-col bg-bg text-text">
      <header className="flex items-center gap-4 border-b border-border bg-surface px-4 py-2 md:px-8">
        <Link href="/" className="flex min-h-11 items-center gap-2.5">
          <Logo />
        </Link>
      </header>
      <main className="min-w-0 flex-1">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-1 px-5 pt-8 pb-4 md:px-10">
          <h1 className="text-[30px] leading-tight font-semibold">
            Shared practice report
          </h1>
          <p className="text-muted">
            {report
              ? `${roleLevel(report.role, report.level)} · ${longDate(report.date)}. `
              : ""}
            This is a practice interview report that someone chose to share. It
            is not a real hiring result.
          </p>
        </div>
        {error ? (
          <ErrorCard message={error} />
        ) : report ? (
          <ReportView report={asReport(report)} />
        ) : (
          <Skeleton rows={6} />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
