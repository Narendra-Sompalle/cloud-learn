#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "Created .env from .env.example. Change the local development password before exposing the database."
fi

if [[ -z "${PYTHON_BIN:-}" ]]; then
  if command -v pyenv >/dev/null 2>&1 && pyenv versions --bare | grep -Eq '^3\.(11|12|13|14)'; then
    export PYENV_VERSION="$(pyenv versions --bare | grep -E '^3\.(11|12|13|14)' | tail -n 1)"
    PYTHON_BIN="$(pyenv which python)"
  elif command -v python3 >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v python3)"
  elif command -v python >/dev/null 2>&1; then
    PYTHON_BIN="$(command -v python)"
  else
    echo "Python 3.11 or newer is required. Install it, then rerun this script." >&2
    exit 1
  fi
fi

"$PYTHON_BIN" -c 'import sys; sys.version_info >= (3, 11) or sys.exit("Python 3.11+ required")'
if [[ ! -d .venv ]]; then "$PYTHON_BIN" -m venv .venv; fi
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -e '.[dev]'

if [[ "${USE_DOCKER_DB:-0}" == "1" ]]; then
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    docker compose up -d db
  else
    echo "Docker Compose is unavailable. Start local PostgreSQL or unset USE_DOCKER_DB." >&2
    exit 1
  fi
else
  echo "Using local PostgreSQL configured by DATABASE_URL. Set USE_DOCKER_DB=1 to use the local Compose database."
fi

python -m alembic upgrade head
python -m scripts.remove_synthetic_data
echo "Catalog import is disabled during startup. Onboard real certificates in Admin; run scripts.import_frontend only when you explicitly want its baseline catalog."
python -m pytest
echo "Starting API at http://127.0.0.1:8000 (docs: /docs). Stop with Ctrl+C."
exec python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
