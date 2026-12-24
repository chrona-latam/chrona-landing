#!/usr/bin/env bash
# Pruebas con una base temporal. No se usan las cuentas de la instalación.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
test -x .venv/bin/python || { echo 'Antes de probar, ejecuta bash setup.sh' >&2; exit 1; }
sandbox=$(mktemp -d)
trap 'rm -rf -- "$sandbox"' EXIT
unset CHRONA_EXAMPLE_DEMO CHRONA_PRIVATE_PREVIEW CHRONA_REFERENCE_PDF CHRONA_TEST_OCR
export CHRONA_AUTH_DB="$sandbox/tests.sqlite3" CHRONA_FACTOR_KEY="$sandbox/factor.key"
export CHRONA_GOLDEN_REPORT="$sandbox/golden.json"
export PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1
if test -x var/ocr/venv/bin/python; then
  export CHRONA_TEST_OCR=1 CHRONA_OCR_PYTHON="$PWD/var/ocr/venv/bin/python"
fi
.venv/bin/python -m pytest -q --tb=short -rsx
.venv/bin/python -c 'import json,os;print("PDF",json.load(open(os.environ["CHRONA_GOLDEN_REPORT"]))["totales"])'
if command -v node >/dev/null; then
  n=0
  for f in platform/tests/*.js; do
    if ! node "$f" > "$sandbox/js.log" 2>&1; then
      echo "$f" >&2
      cat "$sandbox/js.log" >&2
      exit 1
    fi
    n=$((n+1))
  done
  echo "JavaScript · $n archivos de prueba correctos"
else
  echo 'Falta Node.js. Las pruebas de JavaScript se omitieron.'
fi
