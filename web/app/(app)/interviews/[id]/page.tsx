import type { Metadata } from "next";
import { Suspense } from "react";

import { InterviewPage } from "../../../../components/InterviewPage";
import { Skeleton } from "../../../../components/States";

export const metadata: Metadata = { title: "Interview · Interrogator" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <InterviewPage />
    </Suspense>
  );
}
