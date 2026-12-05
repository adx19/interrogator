import type { Metadata } from "next";

import { ProfilePage } from "../../../components/ProfilePage";

export const metadata: Metadata = { title: "Profile · Interrogator" };

export default function Page() {
  return <ProfilePage />;
}
