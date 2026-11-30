# Interrogator

A user signs in, uploads a public GitHub repo or a zip of their project, picks a job role (backend, frontend, full-stack, DevOps and cloud) and a level (intern, junior, mid, senior), and an AI interviewer asks questions grounded in their own code, with adaptive follow-ups and one bug-fix task. Each answer is scored against a rubric, and the report ends with a predicted Pass, Waitlist or Fail and the reason. For students and early-career developers preparing for interviews.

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
pnpm -C web run e2e:install   # Chromium for the smoke test, inside web/node_modules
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

It runs ruff (format and lint), mypy and pytest for `core/`, `api/`, `worker/` and `db/` (the `db/` tests use the local Postgres and `DATABASE_URL` from `.env`), then `pnpm -C web run check` (Prettier, ESLint, TypeScript, Vitest, a production build and a Playwright smoke test of every page, with the API and Supabase faked in the browser). GitHub Actions runs the same script on every push and pull request.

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
  ```

Pushing `main` deploys both hosts; there is no deploy step in CI.

## Limits

- The API runs on Render's free tier, which sleeps after 15 minutes without traffic: the first request after a pause can take about a minute.
- The worker runs on the developer's PC, not on a host, so new projects are only processed while it is running.
- Supabase's free plan pauses a project after a period without activity: resume it in the dashboard before a demo. Its built-in email sends at most 2 sign-in emails an hour.
- All users share 400 Gemini calls a day, counted by Pacific day (Gemini's free quota resets at midnight Pacific). When they are used up, the interviewer stops until the reset.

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
4. Merge the branch into `main` only when `./check.sh` passes and CI is green.

### How to deploy

Pushing `main` deploys `web/` to Vercel and `api/` to Render once both are connected to the repo (setup in [docs/deploy.md](docs/deploy.md)). Secrets go in each host's environment settings and in the gitignored `.env.supabase`, never in the repo; `.env.example` lists the local names. A new migration is applied to Supabase with the runner (`python -m db.migrate`, no `--local`) using the session pooler string. After a change to `worker/` or `core/`, rebuild the worker: `docker compose --profile worker up -d --build worker`.

Supabase dashboard: never add the app schema to the API's exposed schemas. The browser uses Supabase only for Auth and Storage; all data goes through our API.

### What to check after

- `./check.sh` passes and CI is green on GitHub.
- `git status` shows only the files you meant to change.
- After a deploy: the API's `/health` returns `{"status": "ok"}`, its `/docs` returns 404, and the web sign-in page loads.
- Export the Supabase database before big changes.

Next.js telemetry is turned off in the web scripts (`NEXT_TELEMETRY_DISABLED=1`).

## Credits

Fonts: Inter and JetBrains Mono, both under the SIL Open Font License 1.1, downloaded by `next/font` at build time and served with the app (no font files in the repo, no requests to Google from the browser).
