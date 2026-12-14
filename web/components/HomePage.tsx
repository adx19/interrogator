import Link from "next/link";
import type { ReactNode } from "react";

import { HeroPreview } from "./HomePreview";
import { Logo } from "./Logo";
import { SampleReport } from "./SampleReport";
import { SignedInRedirect } from "./SignedInRedirect";
import { SiteFooter } from "./SiteFooter";

const STEPS: { title: string; text: string; icon: ReactNode }[] = [
  {
    title: "Add your code",
    text: "A public GitHub link or a zip. Likely keys and tokens are removed before anything is read.",
    icon: <path d="M14 18V6M9 11l5-5 5 5M6 22h16" />,
  },
  {
    title: "Answer questions",
    text: "Pick a role and level. Seven questions about your own code, then one bug to fix, typed or spoken.",
    icon: (
      <>
        <path d="M5 6h18v12H12l-5 4v-4H5z" />
        <path d="M10 11h8" />
      </>
    ),
  },
  {
    title: "Get a verdict",
    text: "Scored honestly, ending in Pass, Waitlist or Fail with the reasons and what to improve.",
    icon: <path d="M6 15l5 5L22 8" />,
  },
];

const FEATURES: { title: string; text: string; icon: ReactNode }[] = [
  {
    title: "Voice answers",
    text: "Speak your answer. It is turned into text on your own device.",
    icon: (
      <>
        <rect x="10" y="4" width="8" height="13" rx="4" />
        <path d="M6 14a8 8 0 0016 0M14 22v2" />
      </>
    ),
  },
  {
    title: "Shareable reports",
    text: "Send a report by link, and turn the link off whenever you like.",
    icon: (
      <>
        <path d="M12 16l4-4" />
        <path d="M15 8l2-2a4 4 0 016 6l-3 3M13 20l-2 2a4 4 0 01-6-6l3-3" />
      </>
    ),
  },
  {
    title: "Only you see your projects",
    text: "Likely secrets are removed first, and deleting a project deletes everything.",
    icon: (
      <>
        <rect x="6" y="13" width="16" height="10" rx="2" />
        <path d="M9 13V9a5 5 0 0110 0v4" />
      </>
    ),
  },
];

const ROLES = [
  {
    name: "Backend",
    text: "APIs, data, caching, background jobs, failure handling",
    question: "What stops two requests from creating the same short code?",
  },
  {
    name: "Frontend",
    text: "Components, state, performance, forms, loading states",
    question:
      "Why is this list's state kept in the parent and not in each row?",
  },
  {
    name: "Full-stack",
    text: "Request flow, API contracts, auth, consistency, tests",
    question: "Where does the API check that this user owns this project?",
  },
  {
    name: "DevOps and cloud",
    text: "Images, CI/CD, config and secrets, deploys, cost",
    question: "How would you roll back a bad deploy without losing data?",
  },
];

function Icon({ children }: { children: ReactNode }) {
  return (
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
      {children}
    </svg>
  );
}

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
          className="hidden gap-6 text-[15px] text-muted sm:flex"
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
        <div className="relative isolate overflow-hidden">
          <div
            aria-hidden="true"
            className="home-backdrop absolute inset-0 -z-10"
          />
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
                  className={`${BUTTON} min-h-12 border border-border bg-surface px-6 text-base font-medium`}
                >
                  Log in
                </Link>
              </div>
              <p className="text-sm text-muted">
                Free. Public GitHub repos or a zip. Type your answers or speak
                them.
              </p>
            </div>
            <HeroPreview />
          </section>
        </div>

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
                <Icon>{icon}</Icon>
                <h3 className="font-heading text-[19px] font-semibold">
                  {title}
                </h3>
                <p className="leading-relaxed text-muted">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section
          id="report"
          aria-labelledby="report-h"
          className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pb-14 md:px-12"
        >
          <h2 id="report-h" className="font-heading text-[30px] font-semibold">
            What you get
          </h2>
          <p className="max-w-[640px] leading-relaxed text-muted">
            A report you can read in a minute: the predicted outcome first, then
            how you did on each topic, with the reason behind every score.
          </p>
          <SampleReport />
        </section>

        <section
          aria-label="Features"
          className="mx-auto max-w-[1200px] px-4 pb-14 md:px-12"
        >
          <div className="grid gap-4 md:grid-cols-3">
            {FEATURES.map(({ title, text, icon }) => (
              <div key={title} className="flex gap-3.5">
                <Icon>{icon}</Icon>
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className="font-heading text-[17px] font-semibold">
                    {title}
                  </h3>
                  <p className="leading-relaxed text-muted">{text}</p>
                </div>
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
            {ROLES.map(({ name, text, question }) => (
              <div
                key={name}
                className="flex flex-col gap-3 border-t-[3px] border-text pt-3.5"
              >
                <h3 className="font-heading text-lg font-semibold">{name}</h3>
                <p className="text-[15px] leading-normal text-muted">{text}</p>
                <p className="rounded-control border border-border bg-surface px-3.5 py-3 text-[15px] leading-snug">
                  {question}
                </p>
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

        <div className="mx-auto mb-14 max-w-[1200px] px-4 md:px-12">
          <section
            aria-labelledby="cta-h"
            className="home-cta relative isolate overflow-hidden rounded-card border border-border bg-surface px-6 py-12 text-center md:px-12"
          >
            <div
              aria-hidden="true"
              className="home-backdrop absolute inset-0 -z-10"
            />
            <h2
              id="cta-h"
              className="font-heading text-[30px] leading-tight font-semibold"
            >
              Ready to sit the interview?
            </h2>
            <p className="mx-auto mt-3 max-w-[520px] leading-relaxed text-muted">
              Free to use. Add a project and your first question is a few
              minutes away.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/signin"
                className={`${BUTTON} min-h-12 bg-accent px-6 text-base text-on-accent`}
              >
                Sign up free
              </Link>
              <Link
                href="/signin"
                className={`${BUTTON} min-h-12 border border-border bg-surface px-6 text-base font-medium`}
              >
                Log in
              </Link>
            </div>
          </section>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
