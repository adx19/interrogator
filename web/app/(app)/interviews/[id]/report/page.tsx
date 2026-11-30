import type { Metadata } from "next";
import { Suspense } from "react";

import { ReportPage } from "../../../../../components/ReportPage";
import { Skeleton } from "../../../../../components/States";

export const metadata: Metadata = { title: "Report · Interrogator" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <ReportPage />
    </Suspense>
  );
}
