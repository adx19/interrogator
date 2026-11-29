# Build state

Last updated: 29 Nov 2026

## Status

| Block | Status |
| --- | --- |
| B1 Scaffold and CI | Done on `block/B1-scaffold`; waiting for push, CI and merge |
| B2 Schema, migrations, RLS | Next |

## B1: what is done

- Repo with `.gitignore` and `.gitattributes` (LF line endings).
- `docker-compose.yml`: `pgvector/pgvector:0.8.7-pg17` on `127.0.0.1:5433` (5432 is taken on the dev PC), credentials from `.env`.
- Python 3.12 packages `core/`, `api/`, `worker/`, each with `pyproject.toml` and exact pins; `api/` and `worker/` depend on `core/` (editable install). `constraints.txt` pins every installed package.
- `api/`: `GET /health` returns 200 `{"status": "ok"}`, with a test.
- `worker/`: placeholder main that exits 0, with a test. `core/`: placeholder test.
- `web/`: Next.js 16.4.6 (App Router, TypeScript, Tailwind) with pnpm 12.23.0, placeholder home page, `pnpm run check`.
- `./check.sh` and the GitHub Actions workflow `.github/workflows/ci.yml`.
- README with setup, checks, limits and Maintenance.

## Notes for later blocks

- FastAPI serves `/docs`, `/redoc` and `/openapi.json` by default. The rule "every route except `/health` requires auth" means these must be turned off or put behind auth (B3 or B14).
- Supabase ships pgvector 0.8.2 on Postgres 17; the local image has 0.8.7. Use only features Supabase has.
- Starlette 1.10 warns that its test client wants `httpx2` instead of `httpx`. Tests pass with `httpx`.
- ESLint 10.16.0 works with `eslint-config-next` 16.4.6, but three of its plugins (react, jsx-a11y, import) do not list ESLint 10 in their peer ranges yet, so pnpm prints a peer warning.

## Next

B2 Schema, migrations, RLS.

## Next prompt

Waiting for the user to paste the B2 prompt.
