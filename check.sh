#!/usr/bin/env bash
# Runs every check: format, lint, type check and tests for core, api, worker and db, a
# non-editable install check (as Render and the worker image install), then the web check.
# The db tests need the local Postgres running (docker compose up -d) and DATABASE_URL in .env.
set -euo pipefail
cd "$(dirname "$0")"

if [ -f .env ]; then set -a; . ./.env; set +a; fi

if [ -d .venv/Scripts ]; then bin="$PWD/.venv/Scripts"; else bin="$PWD/.venv/bin"; fi
if [ ! -d "$bin" ]; then
  echo "No .venv found. Run the setup commands in README.md first." >&2
  exit 1
fi

for pkg in core api worker db; do
  echo "== $pkg"
  (
    cd "$pkg"
    "$bin/ruff" format --check .
    "$bin/ruff" check .
    "$bin/mypy" .
    "$bin/python" -m pytest -q
  )
done

echo "== install (as Render and the worker image install)"
bash scripts/install_check.sh

echo "== web"
pnpm -C web run check
