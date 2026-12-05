# Deploy

Free tiers only. Pushing `main` deploys `web/` on Vercel and `api/` on Render once both are connected to the repo; there is no deploy step in CI. The worker runs in Docker on the developer's PC. Secrets go only in each host's settings and in the gitignored `.env.supabase`; never in the repo.

Checked on 30 Nov 2026 against the Supabase, Render, Vercel and psycopg docs.

## Which database connection goes where

Supabase shows three connection strings under **Connect** (top of the project page):

| Use | Connection | Port | Why |
| --- | --- | --- | --- |
| Worker on the PC (long-running, one connection) | Session pooler, user `postgres.<project-ref>` | 5432 | Works over IPv4 (the direct connection is IPv6 only on the free plan, which many home networks can't reach) and keeps one session open. |
| API on Render free (a new short connection per request) | Transaction pooler, user `postgres.<project-ref>` | 6543 | IPv4 (Render can't reach the IPv6-only direct host) and made for many short connections. It can't keep prepared statements, so the API turns them off (`prepare_threshold=None`). |
| Running the migrations | Session pooler (same string as the worker) | 5432 | DDL in one session. |

Add `?sslmode=require` to the end of each string, and replace `[YOUR-PASSWORD]` with the database password (reset it on the Connect page if you no longer have it).

Connection settings, as reviewed on 6 Dec 2026 (each point has a test):

- **API:** one short connection per request, closed when the request ends (`with psycopg.connect`), so there is no pool in the app; the transaction pooler does the pooling. Each has a 5 second connect timeout and no prepared statements. The user's role and claims are set with `set local` and `set_config(..., true)` inside the request's transaction, which is what a transaction pooler allows.
- **Worker:** every connection (the loop, ingest and account deletion) comes from `worker/db.py`: a 5 second connect timeout and TCP keepalives, so a connection the network dropped fails within about a minute. If the loop's connection is lost it closes it and reconnects, waiting 1, 2, 5, 10, then 30 seconds between tries, and logs only the error type. A job that was running at that moment is picked up again by the 15 minute reclaim.

## 1. Supabase

1. Create a free project (a region close to you and to Render's region). Keep the database password.
2. Click **Connect**. Copy the **Session pooler** string into `.env.supabase` (repo root, gitignored) as `DATABASE_URL=...?sslmode=require`. Copy the **Transaction pooler** string aside for Render.
3. **Project Settings > API Keys** (and **Data API** for the URL): put the project URL in `.env.supabase` as `SUPABASE_URL`, the `service_role` (or new secret) key as `SUPABASE_SERVICE_ROLE_KEY`, and the `anon` (or publishable) key as `SUPABASE_ANON_KEY` (used only for the exposure check below). The anon key also goes to Vercel.
4. Run the migrations from Git Bash in the repo root, in a fresh terminal (it loads the production values into that terminal only):

   ```bash
   set -a; . ./.env.supabase; set +a
   .venv/Scripts/python -m db.migrate
   ```

   Expect `applied 0001_extensions.sql` through `applied 0009_usage_functions.sql`. Never use `--local` here: the local auth shim is only for the Docker database. Close that terminal afterwards.
5. **SQL editor**: check that the API's login role may switch to `authenticated`:

   ```sql
   select pg_has_role('postgres', 'authenticated', 'member');
   ```

   If it returns `true`, nothing to do. If `false`, stop and tell me: the API then needs its own login role with `grant authenticated` (I'll give the exact SQL).
6. **SQL editor**: the uploads bucket (private, 50 MB, zip only) and its policy (users may only add files to their own folder; the worker reads and deletes with the service key, which bypasses policies):

   ```sql
   insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
   values ('uploads', 'uploads', false, 52428800,
           array['application/zip', 'application/x-zip-compressed']);

   create policy "uploads: users add zips to their own folder"
   on storage.objects for insert to authenticated
   with check (
     bucket_id = 'uploads'
     and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')
     and storage.extension(name) = 'zip'
   );
   ```

   If the first statement fails on a column name, create the bucket in **Storage > New bucket** instead (name `uploads`, private, restrict size to 50 MB, allowed MIME types `application/zip, application/x-zip-compressed`), then run only the policy.
7. **Project Settings > Data API**: the exposed schemas must stay `public` and `graphql_public`. Never add `app`.
8. **Authentication > Sign In / Providers**: Email is on by default (magic links included). GitHub and Google come later. The built-in email sends at most 2 emails an hour.
9. **Project Settings > JWT Keys**: if a **Migrate JWT secret** button is shown, the project still signs with the legacy shared secret. Click **Migrate JWT secret**, then **Rotate keys**, so a new asymmetric key (ES256 or RS256) signs tokens. Don't revoke the legacy secret yet. The API accepts only ES256 and RS256.
10. **Authentication > URL Configuration** (after Vercel, step 3.4): Site URL = the Vercel URL; Redirect URLs = `https://<vercel-domain>/**` and `http://localhost:3000/**`.

## 2. Render (the API)

1. **New > Web Service**, connect the GitHub repo, branch `main`.
2. Settings:
   - Root Directory: leave empty (the API installs `core/` from the repo root).
   - Runtime: Python 3.
   - Build Command: `pip install --no-cache-dir -c constraints.txt ./core ./api`
   - Start Command: `uvicorn api.main:app --host 0.0.0.0 --port $PORT`
   - Instance Type: Free.
   - Health Check Path (Advanced): `/health`
   - Auto-Deploy: on.
3. Environment variables (names only here; values in the dashboard):
   - `PYTHON_VERSION` = `3.12.16`
   - `DATABASE_URL` = the Transaction pooler string with `?sslmode=require`
   - `SUPABASE_URL`
   - `GEMINI_API_KEY` (only here, never in Vercel or the worker)
   - `FRONTEND_ORIGINS` = `https://<vercel-domain>,http://localhost:3000` (set after Vercel exists; redeploy after changing)
4. Copy the service URL (`https://<name>.onrender.com`) for Vercel.

## 3. Vercel (the web app)

1. **Add New > Project**, import the GitHub repo.
2. Root Directory: `web`. Framework Preset: Next.js. Leave the build and install commands as detected.
3. Environment variables (Production, and Preview if you use it):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (the anon or publishable key; the only Supabase key in the web app)
   - `NEXT_PUBLIC_API_URL` = the Render URL, no trailing slash
   - `ENABLE_EXPERIMENTAL_COREPACK` = `1` (so Vercel uses pnpm 12.23.0 from `packageManager`)
4. Deploy, copy the Vercel URL, then finish Supabase step 1.10 and Render's `FRONTEND_ORIGINS`. `NEXT_PUBLIC_` values are baked in at build time: redeploy after changing them.

## 4. The worker on your PC

`.env.supabase` holds `DATABASE_URL` (Session pooler), `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (plus `SUPABASE_ANON_KEY` for the checks). Then, from the repo root:

```bash
docker compose --profile worker up -d --build worker   # start (restarts on its own after a crash or reboot of Docker)
docker compose --profile worker logs -f worker         # watch it
docker compose --profile worker stop worker            # stop
```

The first ingest downloads the embedding model (about 65 MB) into the `interrogator_models` volume.

## 5. Live smoke test

1. Open the Vercel URL. Sign in with your email and open the link from the email.
2. Projects > **+ New project** > GitHub URL `https://github.com/adx19/interrogator`, a name, tick the consent box, **Upload**.
3. Start the worker (section 4) if it isn't running. Watch the ingestion page until every step is Done (a few minutes for this repo).
4. **Start interview** > Backend > Junior > **Start interview**. The first request after Render has slept can take up to a minute.
5. Answer two questions, then **Leave session** and confirm.
6. Open the report: the two answers have scores; there is no verdict (an abandoned session).

Then the automatic checks: the live API's `/health` answers `{"status": "ok"}`, `/docs` is 404, and Supabase's REST API shows none of the `app` tables.
