#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
.venv/bin/python -m venv var/ocr/venv
var/ocr/venv/bin/python -m pip install --disable-pip-version-check -r tools/requirements-ocr.txt
var/ocr/venv/bin/python -m pip check
HF_HUB_DISABLE_TELEMETRY=1 var/ocr/venv/bin/python -c 'from indra_ocr.models import model_dir; model_dir()'
echo 'OCR listo para usar en CPU.'
