import type { Metadata } from "next";
import { Suspense } from "react";

import { ProjectsPage } from "../../../components/ProjectsPage";
import { Skeleton } from "../../../components/States";

export const metadata: Metadata = { title: "Projects · Interrogator" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <ProjectsPage />
    </Suspense>
  );
}
