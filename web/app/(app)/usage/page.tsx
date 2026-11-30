import type { Metadata } from "next";
import { Suspense } from "react";

import { UsagePage } from "../../../components/UsagePage";
import { Skeleton } from "../../../components/States";

export const metadata: Metadata = { title: "Usage · Interrogator" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <UsagePage />
    </Suspense>
  );
}
