import type { Metadata } from "next";
import { Suspense } from "react";

import { Skeleton } from "../../../components/States";
import { SharedReportPage } from "../../../components/SharedReportPage";

// Never indexed, and the link never travels onward in a Referer header.
export const metadata: Metadata = {
  title: "Shared practice report · Interrogator",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <SharedReportPage />
    </Suspense>
  );
}
