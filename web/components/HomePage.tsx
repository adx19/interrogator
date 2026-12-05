import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "./Logo";
import { SignedInRedirect } from "./SignedInRedirect";
import { SiteFooter } from "./SiteFooter";

const STEPS: { title: string; text: string; icon: ReactNode }[] = [
  {
    title: "Upload your project",
    text: "A public GitHub link or a zip. Likely keys and tokens are removed before anything is read.",
    icon: <path d="M14 18V6M9 11l5-5 5 5M6 22h16" />,
  },
  {
    title: "Pick a role and level",
    text: "Backend, frontend, full-stack or DevOps, from intern to senior. The questions change with both.",
    icon: (
      <>
        <circle cx="14" cy="10" r="4" />
        <path d="M6 23c1.5-4.5 4.5-6 8-6s6.5 1.5 8 6" />
      </>
    ),
  },
  {
    title: "Get your verdict",
    text: "Eight questions and a bug fix, scored honestly, ending in Pass, Waitlist or Fail with what to improve.",
    icon: <path d="M6 15l5 5L22 8" />,
  },
];

const ROLES = [
  {
    name: "Backend",
    text: "APIs, data, caching, background jobs, failure handling",
  },
  {
    name: "Frontend",
    text: "Components, state, performance, forms, loading states",
  },
  {
    name: "Full-stack",
    text: "Request flow, API contracts, auth, consistency, tests",
  },
  {
    name: "DevOps and cloud",
    text: "Images, CI/CD, config and secrets, deploys, cost",
  },
];

const BUTTON =
  "inline-flex items-center justify-center rounded-control font-semibold";

/** The public landing page at `/`. Signed-in visitors are sent on to Projects. */
export function HomePage() {
  return (
    <div className="min-h-dvh bg-bg text-text">
      <SignedInRedirect />
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-surface px-4 py-3 md:px-12">
        <Link href="/" className="flex min-h-11 items-center gap-2.5">
          <Logo />
        </Link>
        <nav
          aria-label="Sections"
          className="flex gap-6 text-[15px] text-muted"
        >
          <a href="#how" className="flex min-h-11 items-center hover:text-text">
            How it works
          </a>
          <a
            href="#roles"
            className="flex min-h-11 items-center hover:text-text"
          >
            Roles
          </a>
          <a
            href="#privacy"
            className="flex min-h-11 items-center hover:text-text"
          >
            Privacy
          </a>
        </nav>
        <div className="ml-auto flex gap-2.5">
          <Link
            href="/signin"
            className={`${BUTTON} min-h-11 border border-border px-4 font-medium`}
          >
            Log in
          </Link>
          <Link
            href="/signin"
            className={`${BUTTON} min-h-11 bg-accent px-4 text-on-accent`}
          >
            Sign up
          </Link>
        </div>
      </header>

      <main>
        <section className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-14 px-4 pt-16 pb-14 md:px-12">
          <div className="flex min-w-0 flex-1 basis-[480px] flex-col gap-5">
            <p className="font-medium text-accent">
              Mock interviews about the code you built
            </p>
            <h1 className="font-heading text-[40px] leading-[1.05] font-bold tracking-tight md:text-[56px]">
              Sit the interview before the interview.
            </h1>
            <p className="max-w-[520px] text-[19px] leading-relaxed text-muted">
              Upload your project. An AI interviewer reads your code, asks you
              about it for the role and level you choose, and gives you an
              honest verdict with the reasons.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/signin"
                className={`${BUTTON} min-h-12 bg-accent px-6 text-base text-on-accent`}
              >
                Sign up free
              </Link>
              <Link
                href="/signin"
                className={`${BUTTON} min-h-12 border border-border px-6 text-base font-medium`}
              >
                Log in
              </Link>
            </div>
            <p className="text-sm text-muted">
              Free. Public GitHub repos or a zip. Text answers today, voice
              coming soon.
            </p>
          </div>

          <div
            aria-label="Example question"
            className="theme-dark flex min-w-0 flex-1 basis-[460px] flex-col gap-4 rounded-card bg-bg p-7 text-text shadow-2xl"
          >
            <div className="flex justify-between text-[13px] text-muted">
              <span>Backend · Junior</span>
              <span>Question 3 of 8</span>
            </div>
            <p className="font-heading text-[23px] leading-snug font-medium [overflow-wrap:anywhere]">
              Why does{" "}
              <code className="font-mono text-xl text-accent">
                create_project
              </code>{" "}
              call{" "}
              <code className="font-mono text-xl text-accent">
                check_daily_limit
              </code>{" "}
              before it writes anything?
            </p>
            <p className="border-t border-border pt-3.5 font-mono text-[13px] text-muted">
              api/routes.py · lines 40 to 72
            </p>
            <p className="rounded-control border border-border bg-surface px-4 py-3.5 text-[15px] text-muted">
              Your answer…
            </p>
          </div>
        </section>

        <section
          id="how"
          aria-labelledby="how-h"
          className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pt-6 pb-14 md:px-12"
        >
          <h2 id="how-h" className="font-heading text-[30px] font-semibold">
            How it works
          </h2>
          <div className="grid gap-4 md:grid-cols-3">
            {STEPS.map(({ title, text, icon }) => (
              <div
                key={title}
                className="flex flex-col gap-2.5 rounded-card border border-border bg-surface p-6"
              >
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 28 28"
                  aria-hidden="true"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {icon}
                </svg>
                <h3 className="font-heading text-[19px] font-semibold">
                  {title}
                </h3>
                <p className="leading-relaxed text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section
          id="roles"
          aria-labelledby="roles-h"
          className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pb-14 md:px-12"
        >
          <h2 id="roles-h" className="font-heading text-[30px] font-semibold">
            Four roles, four levels
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {ROLES.map(({ name, text }) => (
              <div key={name} className="border-t-[3px] border-text pt-3.5">
                <h3 className="mb-1.5 font-heading text-lg font-semibold">
                  {name}
                </h3>
                <p className="text-[15px] leading-normal text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section
          id="privacy"
          className="mx-auto mb-14 max-w-[1200px] px-4 md:px-12"
        >
          <div className="flex flex-wrap items-center gap-4 rounded-card bg-surface-2 px-7 py-6">
            <p className="flex-1 basis-[600px] leading-relaxed">
              <strong>Your code, your call.</strong> Parts of your code go to
              Google&apos;s Gemini API to write and score questions. Likely
              secrets are removed first, and deleting a project deletes
              everything about it.
            </p>
            <Link
              href="/privacy"
              className="inline-flex min-h-11 items-center font-semibold text-accent underline-offset-2 hover:underline"
            >
              Read the data notice
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
