import type { Metadata } from "next";
import { Suspense } from "react";

import { SessionsPage } from "../../../components/SessionsPage";
import { Skeleton } from "../../../components/States";

export const metadata: Metadata = { title: "Reports · Interrogator" };

export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <SessionsPage completedOnly />
    </Suspense>
  );
}
