import type { ReactNode } from "react";

/** A page's title row: title (and optional breadcrumb) on the left, chips and actions on the right. */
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
    <header className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center gap-3 px-5 pt-8 pb-4 md:px-10">
      <div className="flex min-w-0 flex-col">
        {breadcrumb}
        <h1 className="text-[30px] leading-tight font-semibold">{title}</h1>
      </div>
      {children && (
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {children}
        </div>
      )}
    </header>
  );
}
