import type { Metadata } from "next";

import { ComingNext } from "../../../../components/ComingNext";

export const metadata: Metadata = { title: "New interview · Interrogator" };

export default function Page() {
  return <ComingNext title="New interview" />;
}
