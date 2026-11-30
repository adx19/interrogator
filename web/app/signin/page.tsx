import type { Metadata } from "next";

import { SignInPage } from "../../components/SignInPage";

export const metadata: Metadata = { title: "Sign in · Interrogator" };

export default function Page() {
  return <SignInPage />;
}
