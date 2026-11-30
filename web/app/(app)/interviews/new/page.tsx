import type { Metadata } from "next";
import { Suspense } from "react";

import { StartInterviewPage } from "../../../../components/StartInterviewPage";
import { Skeleton } from "../../../../components/States";

export const metadata: Metadata = { title: "Start interview · Interrogator" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <StartInterviewPage />
    </Suspense>
  );
}
