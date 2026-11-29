# Build state

Last updated: 29 Nov 2026

## Status

| Block | Status |
| --- | --- |
| B1 Scaffold and CI | Done; merged into `main` (CI green) |
| B2 Schema, migrations, RLS | Done; merged into `main` (CI green) |
| B3 Auth | Done; merged into `main` (CI green) |
| B4 Job queue | Done on `block/B4-queue`; waiting for push, CI and merge |
| B5 Source fetch and safe extract | Next |

## B1: what is done

- Repo with `.gitignore` and `.gitattributes` (LF line endings).
- `docker-compose.yml`: `pgvector/pgvector:0.8.7-pg17` on `127.0.0.1:5433` (5432 is taken on the dev PC), credentials from `.env`. Locally the API runs on port 8010 (8000 and 8001 are taken on the dev PC).
- Python 3.12 packages `core/`, `api/`, `worker/`, each with `pyproject.toml` and exact pins; `api/` and `worker/` depend on `core/` (editable install). `constraints.txt` pins every installed package.
- `api/`: `GET /health` returns 200 `{"status": "ok"}`, with a test. FastAPI's public docs (`/docs`, `/redoc`, `/openapi.json`) are turned off, with a test that they return 404. Tests use `httpx2` (Starlette's test client); `httpx` was removed.
- `worker/`: placeholder main that exits 0, with a test. `core/`: placeholder test.
- `web/`: Next.js 16.4.6 (App Router, TypeScript, Tailwind) with pnpm 12.23.0, placeholder home page, `pnpm run check`.
- `./check.sh` and the GitHub Actions workflow `.github/workflows/ci.yml`.
- README with setup, checks, limits and Maintenance.

## B2: what is done

- `db/` Python package (psycopg 3.3.9) with the migration runner `python -m db.migrate [--local]`: applies `db/migrations/*.sql` in order, each in one transaction, and records it in `app.schema_migrations` (RLS on, no policies, no grants).
- `db/local/auth_shim.sql` (local only, never applied to Supabase): schema `auth`, `auth.users(id)`, roles `anon` and `authenticated`, `auth.uid()` from `request.jwt.claims`, Supabase's default grants, and the `extensions` schema on the search path.
- Every table lives in the private schema `app`, which Supabase's REST API does not expose; `public` has no tables of ours.
- `0001_extensions.sql`: pgvector in the `extensions` schema. `0002_tables.sql`: profiles, projects, chunks, bugfix_tasks, interview_sessions, questions, answers, evaluations, jobs, usage, with check constraints and indexes (HNSW cosine, GIN on `tsv`). `0003_rls.sql`: RLS on every table; one owner policy per user table for the `authenticated` role; none on jobs and usage. Grants: `authenticated` gets usage on `app`; select, insert, update and delete on profiles, projects, interview_sessions, questions, answers and evaluations; select only on chunks and bugfix_tasks (never `expected_fix`); nothing on jobs, usage and schema_migrations. `anon` gets nothing.
- 42 tests in `db/tests/` run against a fresh database per run. CI has a Postgres 17 + pgvector service; `check.sh` loads `.env` for `DATABASE_URL`.

## B3: what is done

- `api/api/auth.py`: `require_user` reads `Authorization: Bearer <token>` and verifies it with PyJWT 2.15.1 against the Supabase JWKS (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`, kept in memory 5 minutes, one refetch for an unknown key id): ES256 or RS256 only, signature, expiry, audience `authenticated`, issuer `<SUPABASE_URL>/auth/v1`. Failure: 401 `{"code": "unauthorized", "message": "Missing or invalid access token."}`; JWKS unreachable: 503 `auth_unavailable`.
- `api/api/database.py`: `user_db` opens one transaction per request on `DATABASE_URL` (connect timeout 5 s) with `set local role authenticated`, the verified claims in `request.jwt.claims`, and `search_path` = `app`.
- `api/api/errors.py`: errors are `{"code", "message"}`; unexpected errors return 500 `internal_error` and log only the exception type.
- `GET /me` returns `{"user_id", "display_name"}` (null without a profile), read through RLS.
- 15 API tests, no network: a test key pair, a fake JWKS, signed test tokens, a fresh migrated database. A route guard test fails if any route except `/health` lacks `require_user`.

## B4: what is done

- `0004_enqueue_ingest.sql`: `app.enqueue_ingest(project_id)` is a SECURITY DEFINER function with `search_path = ''`. It raises `insufficient_privilege` ("project not found") unless the caller owns the project, inserts a `kind = 'ingest'` job with payload `{"project_id": ...}` and returns its id. Execute is granted to `authenticated` only (revoked from `public` and `anon`); `authenticated` still has no grants on `app.jobs`.
- `core/core/queue.py` (one statement each, on the worker's autocommit connection): `claim` (oldest due job, `for update skip locked`, sets running, lock and attempts + 1), `complete`, `fail` (back to queued after 30 s, then 2 min, or failed after the last attempt; `last_error` is the error type and the first line of the message, at most 200 characters), `reclaim` (running jobs locked more than 15 minutes ago go back to queued, or to failed with "worker stopped mid-job" on their last attempt). `complete` and `fail` only touch a job still locked by the same worker, so a slow worker can't overwrite a job another worker reclaimed.
- `worker/worker/main.py`, run with `python -m worker`: each pass reclaims, claims one job, runs the handler for its kind, then completes or fails it; it waits 3 s when idle. `HANDLERS` is empty in B4. An unknown kind fails at once (no retries) with "no handler". Ctrl+C or SIGTERM stops claiming and exits after the current job.
- Tests: db 46 (4 for enqueue), core 7 (claim, skip locked, future job, complete, reclaim), worker 6 plus 2 signal tests that run on Linux only (skipped on Windows, where SIGTERM is a hard kill).

## Notes for later blocks

- Supabase ships pgvector 0.8.2 on Postgres 17; the local image has 0.8.7. Use only features Supabase has.
- Columns not marked "null" in the B2 prompt are `not null`, including `profiles.display_name` and `chunks.embedding` (a chunk is stored with its embedding).
- `chunks.tsv` uses the `english` text search config; B9 must query with the same config.
- B14 must check ownership before linking rows to another row: foreign keys do not check that the referenced row has the same owner (for example a session pointing at another user's project id).
- The app schema is not exposed through Supabase's REST API, so the worker (B4 onwards) must reach the tables over a direct Postgres connection, not the Supabase client; the service role key is then needed only for Storage.
- Supabase dashboard: never add the app schema to the API's exposed schemas. The browser uses Supabase only for Auth and Storage; all data goes through our API.
- The API opens one connection per request (no pool). B14: consider a pool if latency matters.
- B14: check that a yield dependency's commit happens before the response is sent, for routes that write.
- PyJWT already limits JWKS refetches for unknown key ids to once per 30 seconds (default `cooldown_duration`). B14: set it explicitly and add a test that fake tokens can't make us refetch more often, so we don't hammer Supabase.
- B14: FastAPI's own 404, 405 and 422 responses still use `{"detail": ...}`, not `{"code", "message"}`.
- B9: `search_path` for user requests is `app` only; pgvector's `<=>` operator lives in `extensions`, so retrieval must qualify it or add `extensions` to the path.
- B18: the Supabase project must use asymmetric JWT signing keys (ES256 or RS256); if it starts on the legacy HS256 secret, use "Migrate JWT secret" in the dashboard. The database login role in `DATABASE_URL` must be allowed to `set role authenticated`.
- The worker keeps one database connection for its whole run; if the connection drops it exits with an error. B18 (Docker): restart it automatically (for example `restart: unless-stopped`).
- The test fixture that creates a fresh migrated database is copied in `api/`, `core/` and `worker/` tests (and `db/` has its own). Moving one copy into the `db` package would remove the duplication; this changes B2's module, so it needs the user's OK.
- ESLint 10.16.0 works with `eslint-config-next` 16.4.6, but three of its plugins (react, jsx-a11y, import) do not list ESLint 10 in their peer ranges yet, so pnpm prints a peer warning.

## Next

B5 Source fetch and safe extract.

## Next prompt

Waiting for the user to paste the B5 prompt.
