# Interrogator

A user signs in, uploads a public GitHub repo or a zip of their project, picks a job role (backend, frontend, full-stack, DevOps and cloud) and a level (intern, junior, mid, senior), and an AI interviewer asks questions grounded in their own code, with adaptive follow-ups and one bug-fix task. Each answer is scored against a rubric, and the report ends with a predicted Pass, Waitlist or Fail and the reason. For students and early-career developers preparing for interviews.

## What it does, and where AI is used

1. Sign in (GitHub, Google or email), then add a project: a public GitHub link or a zip. Files like `.env` are skipped and likely keys and tokens are removed before anything is read.
2. A worker splits the code into sections and stores them with embeddings (a small local model, no AI service involved), and makes one bug-fix task per level by deterministic code changes, no AI.
3. Pick a role and a level, read the briefing, and sit the interview: 8 questions about your own files, then one bug fix. A weak answer gets a follow-up on the same code.
4. Each answer is scored on four dimensions with a reason and a quote. The verdict (Pass, Waitlist or Fail) is computed by code from the saved scores, and the report says what would move it to Pass.

**The interviewer is an AI.** Questions and scores come from Google's Gemini API (the free tier). Parts of your code and your answers are sent to it. Secrets are removed first, and everything the model reads is wrapped as data, not instructions. The verdict, the thresholds and the follow-up rules are plain code, not the model. What is sent and kept is written in the app's [data notice](web/components/PrivacyPage.tsx) at `/privacy`.

**Voice (optional, per device).** Turn on Voice mode in the header and each question is read aloud with your browser's own voices. A Record button then lets you speak an answer: it is turned into text in your browser by Whisper (the `whisper-base.en` model, run with Transformers.js on WebAssembly in a Web Worker). The audio never leaves the browser; the text goes into the answer box for you to edit, and only what you submit is sent. The first use downloads the model (about 79 MB) from Hugging Face once; the browser keeps it. The runtime files come from this site (copied from the installed package into `web/public/ort` by `web/scripts/copyOrt.mjs` before `dev` and `build`), so no CDN is involved. Spoken recordings stop at 3 minutes. Whisper can mishear developer words, so `web/lib/transcribe/glossary.ts` fixes a short list of clear mishearings, whole words only (for example "post-gress" becomes "Postgres"). To try a bigger model, change the one constant in `web/lib/transcribe/config.ts`.

**Usage.** The Usage page (`/usage`) shows today's sessions and projects against the daily limits and when they reset.

**Sharing.** A finished report can be shared by link. The link is `/r#<token>`: the token is in the part after `#`, which browsers never send to a server, and the page passes it to the API in a header. Only a hash of the token is stored. The shared page shows the questions, answers, scores and verdict, never the code. Turning the link off stops it at once.

Also: a Profile page (theme, default role and level, stats), deleting a project, and deleting your account. Deleting an account signs you out at once; the data is removed when the processing worker next runs.

## Run it locally

You need Git, Docker Desktop, Python 3.12, Node.js 26.13.1 and a Bash shell (Git Bash on Windows). Run every command from the repo root. On macOS or Linux, use `python3.12` instead of `py -3.12` and `.venv/bin/` wherever this README says `.venv/Scripts/`.

Setup, once:

```bash
cp .env.example .env    # then fill in the values
py -3.12 -m venv .venv
.venv/Scripts/python -m pip install --no-cache-dir -c constraints.txt -e "./core[dev]" -e "./api[dev]" -e "./worker[dev]" -e "./db[dev]"
npm install -g corepack@0.36.0
corepack enable
pnpm -C web install --frozen-lockfile
pnpm -C web run e2e:install   # Chromium, Firefox and WebKit for the browser tests, inside web/node_modules
```

Start:

```bash
docker compose up -d                                     # Postgres with pgvector on 127.0.0.1:5433
set -a; . ./.env; set +a                                 # load .env into this shell
.venv/Scripts/python -m db.migrate --local               # local auth shim, then the migrations
.venv/Scripts/uvicorn api.main:app --reload --port 8010  # API on http://127.0.0.1:8010/health
.venv/Scripts/python -m worker                           # worker: runs queued jobs (Ctrl+C stops it after the current job)
pnpm -C web dev                                          # web on http://localhost:3000
```

Stop the database with `docker compose down` (add `-v` to also delete its data).

## Run the checks

```bash
docker compose up -d
./check.sh
```

It runs ruff (format and lint), mypy and pytest for `core/`, `api/`, `worker/` and `db/` (the `db/` tests use the local Postgres and `DATABASE_URL` from `.env`), then `pnpm -C web run check` (Prettier, ESLint, TypeScript, Vitest, a production build and its stylesheet check, and the Playwright browser tests, which run against that production build with the API and Supabase faked in the browser; to run them alone, build first with `pnpm -C web run build:check`). The browser tests cover every page in the light and dark theme: its layout and screenshots, a whole interview from first answer to report, loading, empty and error states, phone and tablet sizes, axe accessibility checks (WCAG 2 A and AA), and that nothing covers a control. Chromium runs all of them; Firefox and WebKit run the first-visit flows. GitHub Actions runs the same script on every push and pull request.

The first run downloads the embedding model (BAAI/bge-small-en-v1.5, about 65 MB) into `.cache/models` inside the repo; later runs reuse it.

No test calls Gemini unless both `RUN_LIVE_TESTS=1` and `GEMINI_API_KEY` are set in `.env`; then `./check.sh` also runs the live Gemini tests, which make real calls against the free daily quota. CI sets neither, so they are skipped there.

## Deploy

Free tiers only, step by step in [docs/deploy.md](docs/deploy.md):

- `web/` on **Vercel** (root directory `web`). Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_URL`, `ENABLE_EXPERIMENTAL_COREPACK`.
- `api/` on **Render** (free web service, built from the repo root, start `uvicorn api.main:app --host 0.0.0.0 --port $PORT`, health check `/health`). Variables: `PYTHON_VERSION`, `DATABASE_URL` (Supabase transaction pooler), `SUPABASE_URL`, `GEMINI_API_KEY`, `FRONTEND_ORIGINS`.
- Database, sign-in and uploads on **Supabase** (free project).
- `worker/` in **Docker on the developer's PC**, with its settings in the gitignored `.env.supabase` (`DATABASE_URL` for the Supabase session pooler, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`):

  ```bash
  docker compose --profile worker up -d --build worker   # start; restarts on its own
  docker compose --profile worker logs -f worker         # watch
  docker compose --profile worker stop worker            # stop
  docker compose exec worker python -m worker.failed_deletions   # list account or upload deletions that failed all retries
  ```

  If your network or antivirus re-signs HTTPS traffic (Avast's Web Shield does), the container rejects every download. Put that root certificate as a `.crt` file in `certs/` (git-ignored) and rebuild the image; `worker/Dockerfile` installs it.

Pushing `main` deploys both hosts; there is no deploy step in CI.

## Limits

- The API runs on Render's free tier, which sleeps after 15 minutes without traffic: the first request after a pause can take about a minute.
- The worker runs on the developer's PC, not on a host, so new projects are only processed while it is running.
- Supabase's free plan pauses a project after a period without activity: resume it in the dashboard before a demo. Its built-in email sends at most 2 sign-in emails an hour.
- All users share 400 Gemini calls a day, counted by Pacific day (Gemini's free quota resets at midnight Pacific). When they are used up, the interviewer stops until the reset.
- The model is `gemini-3.1-flash-lite`. When it stays busy (503, 429 or a timeout) after one retry, the same request is tried once on `gemini-3.5-flash` (each attempt waits at most 20 seconds, so the worst case is about a minute); if that is busy too, the person sees "The interviewer is busy. Try again in a minute." Every attempt, on either model, counts against the 400 a day. The model that actually answered is saved with each score (`evaluations.judge_model`). Both ids are constants in `core/core/llm/gemini.py`.

## Maintenance

### How to update

1. `git pull --rebase`, then make a branch, for example `git switch -c update-2026-12`.
2. See what is outdated: `.venv/Scripts/python -m pip list --outdated`, `pnpm -C web outdated`, and the tags of `pgvector/pgvector` on Docker Hub (keep the same Postgres major version as Supabase).
3. Update one thing at a time, then run `./check.sh`:
   - Python: change the exact pin in the `pyproject.toml` files (pytest, ruff and mypy are pinned in all four), then rebuild the environment and the constraints file:
     ```bash
     rm -rf .venv
     py -3.12 -m venv .venv
     .venv/Scripts/python -m pip install --no-cache-dir -e "./core[dev]" -e "./api[dev]" -e "./worker[dev]" -e "./db[dev]"
     .venv/Scripts/python -m pip freeze --exclude-editable > constraints.txt
     ```
   - Web: `pnpm -C web add --save-exact <package>@<version>` (add `--save-dev` for dev tools).
   - Node.js: change `web/.node-version` and `engines.node` in `web/package.json`. pnpm: change `packageManager` in `web/package.json`.
   - Postgres image: change the tag in `docker-compose.yml`.
   - Speech: after updating `@huggingface/transformers`, run `pnpm -C web run build:check` (it re-copies the ONNX runtime files into `web/public/ort`), then the real-model test: `RUN_MODEL_TESTS=1 MODEL_TEST_WAV=<wav> pnpm -C web exec playwright test record-model`.
4. Merge the branch into `main` only when `./check.sh` passes and CI is green.

### How to deploy

Pushing `main` deploys `web/` to Vercel and `api/` to Render once both are connected to the repo (setup in [docs/deploy.md](docs/deploy.md)). Secrets go in each host's environment settings and in the gitignored `.env.supabase`, never in the repo; `.env.example` lists the local names. A new migration is applied to Supabase with the runner (`python -m db.migrate`, no `--local`) using the session pooler string. After a change to `worker/` or `core/`, rebuild the worker: `docker compose --profile worker up -d --build worker`.

Supabase dashboard: never add the app schema to the API's exposed schemas. The browser uses Supabase only for Auth and Storage; all data goes through our API.

### What to check after

- `./check.sh` passes and CI is green on GitHub.
- `git status` shows only the files you meant to change.
- `docker compose exec worker python -m worker.failed_deletions` says there are no failed deletions. The worker also logs `DELETION FAILED FOR GOOD` when one gives up.
- After a deploy: the API's `/health` returns `{"status": "ok"}`, its `/docs` returns 404, and the web sign-in page loads.
- Export the Supabase database before big changes.

Next.js telemetry is turned off in the web scripts (`NEXT_TELEMETRY_DISABLED=1`).

## Credits

Fonts: Space Grotesk (headings), DM Sans (text) and JetBrains Mono (code), all under the SIL Open Font License 1.1, downloaded by `next/font` at build time and served with the app (no font files in the repo, no requests to Google from the browser). Details in [docs/credits.md](docs/credits.md), which also credits the `diff` package behind the bug-fix editor's "Your changes" view, and Whisper, Transformers.js and ONNX Runtime Web behind spoken answers.
