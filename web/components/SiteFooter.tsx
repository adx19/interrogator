import Link from "next/link";

/** The footer of the public pages. */
export function SiteFooter() {
  return (
    <footer className="flex flex-wrap items-center gap-5 border-t border-border px-4 py-6 text-sm text-muted md:px-12">
      <span>Interrogator</span>
      <Link
        href="/privacy"
        className="flex min-h-11 items-center hover:text-text"
      >
        Data notice
      </Link>
      <a
        href="https://github.com/adx19/interrogator"
        className="flex min-h-11 items-center hover:text-text"
      >
        GitHub
      </a>
    </footer>
  );
}
