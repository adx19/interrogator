#!/usr/bin/env bash
# Installs the packages the way the hosts do (not editable, with constraints.txt) into a
# throwaway venv and imports every module, so a subpackage missing from a package's
# setuptools config fails here instead of on Render or in the worker image.
# Render: pip install -c constraints.txt ./core ./api
# Worker Dockerfile: pip install -c constraints.txt ./core ./worker
set -euo pipefail
cd "$(dirname "$0")/.."

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
python_bin="${PYTHON:-python}"
if [ -z "${PYTHON:-}" ] && [ -x .venv/Scripts/python ]; then python_bin=.venv/Scripts/python; fi
if [ -z "${PYTHON:-}" ] && [ -x .venv/bin/python ]; then python_bin=.venv/bin/python; fi

# Install from a copy: pip builds inside the source folder, which would leave build/
# directories in the repo (mypy then sees two "core" packages).
mkdir "$tmp/src"
cp constraints.txt "$tmp/src/"
for pkg in core api worker; do
  mkdir "$tmp/src/$pkg"
  cp "$pkg/pyproject.toml" "$tmp/src/$pkg/"
  mkdir "$tmp/src/$pkg/$pkg"
  cp -r "$pkg/$pkg/." "$tmp/src/$pkg/$pkg/"
done

"$python_bin" -m venv "$tmp/venv"
if [ -d "$tmp/venv/Scripts" ]; then vpy="$tmp/venv/Scripts/python"; else vpy="$tmp/venv/bin/python"; fi

# Run from a folder with no source packages, so imports can only come from the install.
check() {
  local label="$1"; shift
  echo "== install check: $label"
  (cd "$tmp/src" && "$vpy" -m pip install --quiet --no-cache-dir -c constraints.txt "$@")
  (cd "$tmp" && "$vpy" -I - "$label" <<'PY'
import importlib
import pkgutil
import sys

label = sys.argv[1]
roots = {"api": ["api", "core"], "worker": ["worker", "core"]}[label]
failed = []
for root in roots:
    package = importlib.import_module(root)
    for info in pkgutil.walk_packages(package.__path__, f"{root}."):
        if info.name.endswith(".__main__"):
            continue  # running it starts the worker
        try:
            importlib.import_module(info.name)
        except Exception as error:  # noqa: BLE001 - report every broken module
            failed.append(f"{info.name}: {type(error).__name__}: {error}")
importlib.import_module("api.main" if label == "api" else "worker.main")
if failed:
    print("\n".join(failed))
    sys.exit(1)
print("ok:", ", ".join(roots))
PY
  )
}

check api ./core ./api
"$vpy" -m pip uninstall --quiet -y interrogator-api interrogator-core
check worker ./core ./worker
