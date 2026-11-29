# Build state

Last updated: 29 Nov 2026

## Status

| Block | Status |
| --- | --- |
| B1 Scaffold and CI | Done; merged into `main` (CI green) |
| B2 Schema, migrations, RLS | Done on `block/B2-schema`; waiting for push, CI and merge |
| B3 Auth | Next |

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

## Notes for later blocks

- Supabase ships pgvector 0.8.2 on Postgres 17; the local image has 0.8.7. Use only features Supabase has.
- Columns not marked "null" in the B2 prompt are `not null`, including `profiles.display_name` and `chunks.embedding` (a chunk is stored with its embedding).
- `chunks.tsv` uses the `english` text search config; B9 must query with the same config.
- B14 must check ownership before linking rows to another row: foreign keys do not check that the referenced row has the same owner (for example a session pointing at another user's project id).
- The app schema is not exposed through Supabase's REST API, so the worker (B4 onwards) must reach the tables over a direct Postgres connection, not the Supabase client; the service role key is then needed only for Storage.
- Supabase dashboard: never add the app schema to the API's exposed schemas. The browser uses Supabase only for Auth and Storage; all data goes through our API.
- ESLint 10.16.0 works with `eslint-config-next` 16.4.6, but three of its plugins (react, jsx-a11y, import) do not list ESLint 10 in their peer ranges yet, so pnpm prints a peer warning.

## Next

B3 Auth.

## Next prompt

Waiting for the user to paste the B3 prompt.
