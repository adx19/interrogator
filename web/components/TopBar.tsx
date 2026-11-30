import type { ReactNode } from "react";

/** A page's top bar: title (and optional breadcrumb) on the left, chips and actions on the right. */
export function TopBar({
  title,
  breadcrumb,
  children,
}: {
  title: string;
  breadcrumb?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3">
      <div className="flex min-w-0 flex-col">
        {breadcrumb}
        <h1 className="text-lg font-semibold">{title}</h1>
      </div>
      {children && (
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {children}
        </div>
      )}
    </header>
  );
}
