import type { Metadata } from "next";
import { Suspense } from "react";

import { ProjectStatusPage } from "../../../../components/ProjectStatusPage";
import { Skeleton } from "../../../../components/States";

export const metadata: Metadata = { title: "Ingestion · Interrogator" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton rows={6} />}>
      <ProjectStatusPage />
    </Suspense>
  );
}
