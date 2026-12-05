"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { getSupabase } from "../lib/supabase";

/** Renders nothing; sends a signed-in visitor from the public Home page to Projects. */
export function SignedInRedirect() {
  const router = useRouter();
  useEffect(() => {
    let active = true;
    void getSupabase()
      .auth.getSession()
      .then(({ data }) => {
        if (active && data.session) router.replace("/projects");
      });
    return () => {
      active = false;
    };
  }, [router]);
  return null;
}
