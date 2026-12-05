"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { api } from "../lib/api";

type Usage = { sessions_today: number; sessions_limit: number };

const LINKS = [
  { href: "/projects", label: "Projects" },
  { href: "/interviews", label: "Interviews" },
  { href: "/reports", label: "Reports" },
  { href: "/usage", label: "Usage" },
];

/** The 240 px left sidebar; on a phone it stacks above the content. */
export function Sidebar() {
  const pathname = usePathname();
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    api
      .request<Usage>("/usage")
      .then(setUsage)
      .catch(() => setUsage(null)); // the meter is optional; pages show their own errors
  }, []);

  return (
    <nav
      aria-label="Main"
      className="flex shrink-0 flex-col gap-4 border-b border-border bg-surface p-3 md:sticky md:top-0 md:h-dvh md:w-60 md:border-r md:border-b-0"
    >
      <Link
        href="/projects"
        className="flex min-h-11 items-center gap-2 px-2 font-semibold"
      >
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <rect
            x="1"
            y="1"
            width="18"
            height="18"
            rx="5"
            fill="var(--accent)"
          />
          <path
            d="M6 7h8M6 10h5M6 13h7"
            stroke="var(--on-accent)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
        Interrogator
      </Link>
      <ul className="flex flex-wrap gap-1 md:flex-col">
        {LINKS.map(({ href, label }) => {
          const current = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`flex min-h-11 items-center rounded-control px-3 ${
                  current
                    ? "bg-raised text-text"
                    : "text-muted hover:bg-raised hover:text-text"
                }`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
      {usage && (
        <div className="mt-auto hidden flex-col gap-2 px-2 pb-1 md:flex">
          <p className="text-sm text-muted">
            Today: {usage.sessions_today} of {usage.sessions_limit} sessions
          </p>
          <meter
            min={0}
            max={usage.sessions_limit}
            value={usage.sessions_today}
            aria-label="Sessions used today"
            className="h-1.5 w-full"
          />
        </div>
      )}
    </nav>
  );
}
