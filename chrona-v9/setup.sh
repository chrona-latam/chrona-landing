#!/usr/bin/env bash
# Instala la edición privada en un entorno aislado.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
candidate="${CHRONA_PYTHON:-}"
if [[ -z "$candidate" ]];then
  for item in python3.13 python3.12 python3; do
    if command -v "$item" >/dev/null 2>&1 && "$item" -c 'import sys;sys.exit(sys.version_info < (3,12))'; then
      candidate=$item
      break
    fi
  done
fi
if [[ -z "$candidate" ]];then
  echo 'Usa Python 3.12 o superior. Verificamos esta edición con Python 3.13 en Linux.' >&2
  exit 1
fi
if ! test -x .venv/bin/python;then "$candidate" -m venv .venv;fi
.venv/bin/python -c 'import sys; assert sys.version_info >= (3,12)'
.venv/bin/python -m pip install --disable-pip-version-check -r requirements.txt
.venv/bin/python -m pip check
mkdir -p var/auth var/credentials
if [[ "${1:-}" == --ocr ]];then bash tools/setup_ocr.sh;fi
echo 'Abre dos terminales y ejecuta ./start_platform.sh y ./start_demo.sh'
echo 'Sitio y cuenta   http://127.0.0.1:8942/'
echo 'Demostración      http://127.0.0.1:8944/app/'
