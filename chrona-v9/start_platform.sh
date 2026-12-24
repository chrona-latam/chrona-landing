#!/usr/bin/env bash
# CHRONA · sirve en la interfaz local por defecto.
# Puerto: CHRONA_PLATFORM_PORT (por defecto 8942).
set -euo pipefail
umask 077

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if [ -x .venv/bin/python ]; then
  VENV_PY="$ROOT/.venv/bin/python"
elif [ -x .venv/Scripts/python.exe ]; then
  VENV_PY="$ROOT/.venv/Scripts/python.exe"
else
  echo "No existe .venv en $ROOT. Corre primero ./setup.sh" >&2
  exit 1
fi

"$VENV_PY" -c 'import sys; v = sys.version_info; ok = v >= (3, 12); print("Aviso: la plataforma requiere Python 3.12+ y .venv usa %d.%d" % (v.major, v.minor)) if not ok else None'

export PYTHONPATH="$ROOT:$ROOT/science/phenoage:$ROOT/platform/backend${PYTHONPATH:+:$PYTHONPATH}"
export PYTHONDONTWRITEBYTECODE=1
export CHRONA_FACTOR_KEY="${CHRONA_FACTOR_KEY:-$ROOT/var/credentials/factor.key}"
export CHRONA_PLATFORM_PORT="${CHRONA_PLATFORM_PORT:-8942}"
export CHRONA_PLATFORM_HOST="${CHRONA_PLATFORM_HOST:-127.0.0.1}"
export OMP_NUM_THREADS="${OMP_NUM_THREADS:-1}"

echo "CHRONA plataforma (FastAPI/Uvicorn) -> http://$CHRONA_PLATFORM_HOST:$CHRONA_PLATFORM_PORT   (Ctrl+C para detener)"
exec "$VENV_PY" "$ROOT/platform/backend/server.py"
