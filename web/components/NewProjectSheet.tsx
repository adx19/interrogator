"use client";

import {
  type DragEvent,
  type FormEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import { api } from "../lib/api";
import { ApiError } from "../lib/apiClient";
import type { Project } from "../lib/pipeline";
import { getSupabase } from "../lib/supabase";
import { checkZip } from "../lib/zipCheck";

type Mode = "github" | "zip";

export type SheetStart = { mode?: Mode; url?: string; name?: string };

const CONSENT_POINTS = [
  "Parts of your code are sent to Google's Gemini API to write and score questions.",
  "Files like .env are skipped and likely keys and tokens are removed before anything is sent.",
  "Your code is kept until you delete the project.",
  "Only upload code you are allowed to share.",
];

function nameFromUrl(url: string): string {
  return (
    url
      .replace(/\/+$/, "")
      .replace(/\.git$/, "")
      .split("/")
      .pop() ?? ""
  );
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The New project form, as a right-side sheet (a modal <dialog>). */
export function NewProjectSheet({
  open,
  onClose,
  onCreated,
  start,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
  start?: SheetStart;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ids = useId();
  const [mode, setMode] = useState<Mode>(start?.mode ?? "github");
  const [url, setUrl] = useState(start?.url ?? "");
  const [name, setName] = useState(start?.name ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  // Close with the page: an open modal dialog behind the next page makes it unclickable.
  const quiet = useRef(false);
  useEffect(() => {
    const element = dialog.current;
    return () => {
      if (element?.open) {
        quiet.current = true; // the page is leaving: no close callback
        element.close();
      }
    };
  }, []);

  function choose(chosen: File | undefined) {
    if (!chosen) return;
    const problem = checkZip(chosen);
    setFileError(problem);
    setFile(problem ? null : chosen);
    if (!problem && !name) setName(chosen.name.replace(/\.zip$/i, ""));
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files[0]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!consent || busy) return;
    const projectName =
      name.trim() || (mode === "github" ? nameFromUrl(url) : "");
    if (mode === "github" && !url.trim())
      return setError("Enter a repository URL.");
    if (mode === "zip" && !file) return setError("Choose a .zip file.");
    if (!projectName) return setError("Enter a project name.");
    setBusy(true);
    setError(null);
    try {
      let body: Record<string, string>;
      if (mode === "zip" && file) {
        const supabase = getSupabase();
        const { data } = await supabase.auth.getSession();
        const userId = data.session?.user.id;
        if (!userId)
          throw new ApiError(401, "unauthorized", "Sign in again to upload.");
        const path = `${userId}/${crypto.randomUUID()}.zip`;
        const { error: uploadError } = await supabase.storage
          .from("uploads")
          .upload(path, file, {
            contentType: "application/zip",
            upsert: false,
          });
        if (uploadError)
          throw new ApiError(
            0,
            "upload_failed",
            "The upload failed. Try again.",
          );
        body = { name: projectName, storage_path: path };
      } else {
        body = { name: projectName, source_url: url.trim() };
      }
      const project = await api.request<Project>("/projects", {
        method: "POST",
        body,
      });
      onCreated(project);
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

  return (
    <dialog
      ref={dialog}
      onClose={() => {
        if (quiet.current) {
          quiet.current = false;
          return;
        }
        onClose();
      }}
      aria-labelledby={`${ids}-title`}
      className="sheet"
    >
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 id={`${ids}-title`} className="text-md font-semibold">
            New project
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="btn-icon"
            aria-label="Close"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="m4 4 8 8m0-8-8 8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
          <fieldset className="segmented">
            <legend className="sr-only">Source</legend>
            {(
              [
                ["github", "GitHub URL"],
                ["zip", "Zip upload"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="segment">
                <input
                  type="radio"
                  name="source"
                  value={value}
                  checked={mode === value}
                  onChange={() => {
                    setMode(value);
                    setError(null);
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>

          {mode === "github" ? (
            <div key="github" className="field">
              <label htmlFor={`${ids}-url`}>Repository URL</label>
              <input
                id={`${ids}-url`}
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://github.com/owner/repo"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                aria-describedby={`${ids}-url-help`}
                className="input font-mono"
              />
              <p id={`${ids}-url-help`} className="help">
                Public repositories only. Private repos are not supported yet.
              </p>
            </div>
          ) : (
            <div key="zip" className="field">
              <label
                htmlFor={`${ids}-file`}
                className={`dropzone ${dragging ? "dropzone-active" : ""}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 20 20"
                  aria-hidden="true"
                >
                  <path
                    d="M10 13V4m0 0L6.5 7.5M10 4l3.5 3.5M4 13v2.5h12V13"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>Click or drop a .zip file</span>
                {file && (
                  <span className="font-mono text-sm text-muted">
                    {file.name}, {megabytes(file.size)}
                  </span>
                )}
              </label>
              <input
                id={`${ids}-file`}
                type="file"
                accept=".zip,application/zip"
                className="sr-only"
                aria-describedby={`${ids}-file-help`}
                onChange={(event) => choose(event.target.files?.[0])}
              />
              <p id={`${ids}-file-help`} className="help">
                Up to 50 MB and 2,000 files. Python, JavaScript and TypeScript.
              </p>
              {fileError && (
                <p role="alert" className="text-sm text-failed">
                  {fileError}
                </p>
              )}
            </div>
          )}

          <div className="field">
            <label htmlFor={`${ids}-name`}>Project name</label>
            <input
              id={`${ids}-name`}
              type="text"
              maxLength={100}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="input"
            />
          </div>

          <section aria-labelledby={`${ids}-consent`} className="notice">
            <h3 id={`${ids}-consent`} className="font-semibold">
              Before you upload
            </h3>
            <ul className="flex list-disc flex-col gap-1 pl-5">
              {CONSENT_POINTS.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <label className="check">
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
              />
              <span>I understand and accept</span>
            </label>
          </section>

          {error && (
            <p
              role="alert"
              className="rounded-control border border-failed/60 bg-surface p-3"
            >
              {error}
            </p>
          )}
        </div>

        <footer className="flex justify-end gap-2 border-t border-border px-5 py-4">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button
            type="submit"
            disabled={!consent || busy}
            className="btn-primary"
          >
            {busy ? "Uploading" : "Upload"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
