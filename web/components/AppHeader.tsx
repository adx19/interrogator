"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import type { Me } from "../lib/account";
import { api } from "../lib/api";
import { type Usage, interviewsLeft } from "../lib/quota";
import { getSupabase } from "../lib/supabase";
import { Logo } from "./Logo";
import { useTheme } from "./ThemeProvider";

const LINKS = [
  { href: "/projects", label: "Projects" },
  { href: "/interviews", label: "Interviews" },
  { href: "/reports", label: "Reports" },
  { href: "/usage", label: "Usage" },
];

/** The top bar of every signed-in page: nav, interviews left today, and the account menu. */
export function AppHeader() {
  const pathname = usePathname();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [email, setEmail] = useState("");
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const { setTheme } = useTheme();

  useEffect(() => {
    api
      .request<Me>("/me")
      .then((me) => {
        setUsage(me.usage);
        // A new device has no saved choice yet: start from the account's.
        if (localStorage.getItem("theme") === null)
          setTheme(me.preferences.theme);
      })
      .catch(() => setUsage(null)); // the counter is optional; pages show their own errors
    void getSupabase()
      .auth.getSession()
      .then(({ data }) => setEmail(data.session?.user.email ?? ""));
  }, [setTheme]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onClick = (event: MouseEvent) => {
      if (!menu.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  // A running interview is a focus room: no top bar (the start page and report keep it).
  if (/^\/interviews\/(?!new$)[^/]+$/.test(pathname)) return null;

  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-surface px-4 py-2 md:px-8">
      <Link href="/" className="flex min-h-11 items-center gap-2.5">
        <Logo />
      </Link>
      <nav aria-label="Main">
        <ul className="flex gap-1">
          {LINKS.map(({ href, label }) => {
            // A report lives under /interviews/<id>/report but belongs to Reports.
            const isReport = /^\/interviews\/[^/]+\/report$/.test(pathname);
            const current =
              href === "/reports"
                ? pathname.startsWith("/reports") || isReport
                : !isReport &&
                  (pathname === href || pathname.startsWith(`${href}/`));
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={`flex min-h-11 items-center rounded-control px-3 font-medium ${
                    current
                      ? "bg-surface-2 text-text"
                      : "text-muted hover:bg-surface-2 hover:text-text"
                  }`}
                >
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="ml-auto flex items-center gap-4">
        {usage && (
          <p className="text-sm text-muted">
            {interviewsLeft(usage)} of {usage.sessions_limit} interviews left
            today
          </p>
        )}
        <div ref={menu} className="relative">
          <button
            type="button"
            aria-label="Account menu"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            className="flex size-11 items-center justify-center rounded-full bg-accent font-semibold text-on-accent"
          >
            {email ? email[0].toUpperCase() : "?"}
          </button>
          {open && (
            <div className="absolute right-0 top-full z-10 mt-1 flex w-48 flex-col rounded-card border border-border bg-surface p-1 shadow-lg">
              {email && (
                <p className="truncate px-3 py-2 text-sm text-muted">{email}</p>
              )}
              <Link
                href="/profile"
                className="flex min-h-11 items-center rounded-control px-3 hover:bg-surface-2"
              >
                Profile
              </Link>
              <button
                type="button"
                onClick={() => void getSupabase().auth.signOut()}
                className="flex min-h-11 items-center rounded-control px-3 text-left hover:bg-surface-2"
              >
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
