import type { Metadata } from "next";

import { PrivacyPage } from "../../components/PrivacyPage";

export const metadata: Metadata = { title: "Data notice · Interrogator" };

export default function Page() {
  return <PrivacyPage />;
}
