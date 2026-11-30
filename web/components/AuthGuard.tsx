"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { getSupabase } from "../lib/supabase";
import { Skeleton } from "./States";

/** Shows its children only to a signed-in user; everyone else goes to /signin. */
export function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const auth = getSupabase().auth;
    let active = true;
    void auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session) setSignedIn(true);
      else router.replace("/signin");
    });
    const { data } = auth.onAuthStateChange((_event, session) => {
      if (!session) router.replace("/signin");
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [router]);

  return signedIn ? children : <Skeleton rows={3} />;
}
