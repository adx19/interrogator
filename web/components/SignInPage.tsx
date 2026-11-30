"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";

import { getSupabase } from "../lib/supabase";

type Provider = "github" | "google";

function ProviderIcon({ provider }: { provider: Provider }) {
  if (provider === "github")
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 16 16"
        aria-hidden="true"
        fill="currentColor"
      >
        <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.34c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.88.87 2.34.66.07-.52.28-.87.5-1.07-1.78-.2-3.65-.89-3.65-3.96 0-.87.31-1.59.83-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.08-1.87 3.75-3.66 3.95.29.25.54.73.54 1.48v2.2c0 .21.14.46.55.38A8 8 0 0 0 8 0Z" />
      </svg>
    );
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"
      />
    </svg>
  );
}

export function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Already signed in (or just back from GitHub, Google or the email link): go on.
    const auth = getSupabase().auth;
    void auth.getSession().then(({ data }) => {
      if (data.session) router.replace("/projects");
    });
    const { data } = auth.onAuthStateChange((_event, session) => {
      if (session) router.replace("/projects");
    });
    return () => data.subscription.unsubscribe();
  }, [router]);

  const redirectTo = () => `${window.location.origin}/signin`;

  async function withProvider(provider: Provider) {
    setError(null);
    const { error: failed } = await getSupabase().auth.signInWithOAuth({
      provider,
      options: { redirectTo: redirectTo() },
    });
    if (failed) setError("Sign-in could not start. Try again.");
  }

  async function withEmail(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { error: failed } = await getSupabase().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo() },
    });
    setBusy(false);
    if (failed)
      setError(
        "The sign-in link could not be sent. Check the address and try again.",
      );
    else setSent(true);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="card flex w-full max-w-[400px] flex-col gap-5 p-6">
        <div className="flex items-center gap-2 font-semibold">
          <svg width="24" height="24" viewBox="0 0 20 20" aria-hidden="true">
            <rect
              x="1"
              y="1"
              width="18"
              height="18"
              rx="5"
              fill="var(--accent)"
            />
            <path
              d="M6 7h8M6 10h5M6 13h7"
              stroke="#ffffff"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          Interrogator
        </div>
        <div className="flex flex-col gap-2">
          <h1 className="text-lg font-semibold">Sign in to Interrogator</h1>
          <p className="text-muted">
            Practise explaining your own code, the way an interviewer would ask
            it.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          {(
            [
              ["github", "Continue with GitHub"],
              ["google", "Continue with Google"],
            ] as const
          ).map(([provider, label]) => (
            <button
              key={provider}
              type="button"
              onClick={() => void withProvider(provider)}
              className="btn-secondary w-full"
            >
              <ProviderIcon provider={provider} />
              {label}
            </button>
          ))}
        </div>

        <div
          className="flex items-center gap-3 text-sm text-muted"
          role="separator"
          aria-label="or"
        >
          <span className="h-px flex-1 bg-border" />
          or
          <span className="h-px flex-1 bg-border" />
        </div>

        {sent ? (
          <p
            role="status"
            className="rounded-control border border-border bg-raised p-3"
          >
            Check your email for a sign-in link.
          </p>
        ) : (
          <form onSubmit={withEmail} className="flex flex-col gap-3">
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="input"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="btn-primary w-full"
            >
              Continue with email
            </button>
          </form>
        )}

        {error && (
          <p role="alert" className="text-sm text-failed">
            {error}
          </p>
        )}

        <p className="text-center text-xs text-muted">
          By continuing you accept the terms and the data notice.
        </p>
      </div>
    </main>
  );
}
