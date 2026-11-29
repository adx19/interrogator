#!/usr/bin/env bash
# Runs every check: format, lint, type check and tests for core, api and worker, then the web check.
set -euo pipefail
cd "$(dirname "$0")"

if [ -d .venv/Scripts ]; then bin="$PWD/.venv/Scripts"; else bin="$PWD/.venv/bin"; fi
if [ ! -d "$bin" ]; then
  echo "No .venv found. Run the setup commands in README.md first." >&2
  exit 1
fi

for pkg in core api worker; do
  echo "== $pkg"
  (
    cd "$pkg"
    "$bin/ruff" format --check .
    "$bin/ruff" check .
    "$bin/mypy" .
    "$bin/python" -m pytest -q
  )
done

echo "== web"
pnpm -C web run check
