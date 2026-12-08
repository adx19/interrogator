"use client";

import { useEffect, useState } from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";

/** Makes, copies and turns off the public link to one finished report. The link is shown
 * only when it is made; the server keeps just a hash, so a link that already exists can
 * only be turned off. */
export function ShareButton({ sessionId }: { sessionId: string }) {
  const path = `/sessions/${sessionId}/share`;
  const [active, setActive] = useState<boolean | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .request<{ active: boolean }>(path)
      .then((status) => setActive(status.active))
      .catch(() => setActive(false)); // the button still works; a real error shows on use
  }, [path]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "Something went wrong. Try again later.",
      );
    } finally {
      setBusy(false);
    }
  }

  const share = () =>
    run(async () => {
      const made = await api.request<{ token?: string; exists?: boolean }>(
        path,
        {
          method: "POST",
        },
      );
      setActive(true);
      if (made.token) setLink(`${window.location.origin}/r#${made.token}`);
    });

  const turnOff = () =>
    run(async () => {
      await api.request(path, { method: "DELETE" });
      setActive(false);
      setLink(null);
      setCopied(false);
    });

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Couldn't copy. Select the link and copy it yourself.");
    }
  };

  return (
    <div className="flex max-w-full flex-col items-end gap-2">
      {!active && (
        <button
          type="button"
          onClick={share}
          disabled={busy || active === null}
          className="btn-secondary"
        >
          Share
        </button>
      )}
      {active && (
        <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
          {link ? (
            <>
              <input
                aria-label="Share link"
                readOnly
                value={link}
                onFocus={(event) => event.currentTarget.select()}
                className="input w-72 max-w-full"
              />
              <button type="button" onClick={copy} className="btn-secondary">
                {copied ? "Copied" : "Copy link"}
              </button>
            </>
          ) : (
            <p className="max-w-80 text-right text-sm text-muted">
              A link is on. For safety it can&apos;t be shown again; turn it off
              to make a new one.
            </p>
          )}
          <button
            type="button"
            onClick={turnOff}
            disabled={busy}
            className="btn-secondary"
          >
            Turn off link
          </button>
        </div>
      )}
      <p className="max-w-96 text-right text-sm text-muted">
        Shared reports include your questions and answers, which may mention
        file and function names from your code. The code itself is never shared.
      </p>
      {error && (
        <p role="alert" className="text-sm text-fail">
          {error}
        </p>
      )}
    </div>
  );
}
