import Link from "next/link";

import { Logo } from "./Logo";
import { SiteFooter } from "./SiteFooter";

const SECTIONS = [
  {
    title: "What goes to Google",
    text: "Parts of your code, your answers and your bug fix are sent to Google's Gemini API, which writes the questions and scores your answers. Files like .env are skipped and likely keys and tokens are removed first, but don't add code that contains secrets. Only add code you are allowed to share.",
  },
  {
    title: "What is kept",
    text: "Your code is split into sections and kept, with your interviews, scores and reports, until you delete the project or your account.",
  },
  {
    title: "Deleting a project",
    text: "Deleting a project removes its code sections and every interview and report made from it, straight away.",
  },
  {
    title: "Deleting your account",
    text: "You are signed out at once. Your sign-in, every project, all stored code and all reports are removed when the processing worker next runs, which can take a while.",
  },
];

/** The public data notice at /privacy. */
export function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-surface px-4 py-3 md:px-12">
        <Link href="/" className="flex min-h-11 items-center gap-2.5">
          <Logo />
        </Link>
        <Link
          href="/signin"
          className="ml-auto inline-flex min-h-11 items-center justify-center rounded-control border border-border px-4 font-medium"
        >
          Log in
        </Link>
      </header>
      <main className="mx-auto flex max-w-[760px] flex-col gap-8 px-4 py-14 md:px-8">
        <h1 className="text-[40px] leading-[1.1] font-bold tracking-tight">
          Data notice
        </h1>
        {SECTIONS.map(({ title, text }) => (
          <section key={title} className="flex flex-col gap-2">
            <h2 className="font-heading text-xl font-semibold">{title}</h2>
            <p className="text-lg leading-relaxed text-muted">{text}</p>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}
