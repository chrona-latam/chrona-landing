"""plataforma-v2: tests de UI en node (revisión del PDF, banda del laboratorio, relojes en el tiempo).

`test_v2_ui.js` usa entradas sintéticas; `helpers/v2_pdf_flow_check.js` recibe respuestas REALES del backend para el
fixture 09 (sintético): extracción, análisis con los valores confirmados y datos de referencia.
"""

import json
import pathlib
import shutil
import subprocess
import sys

from _authenticated_client import AuthenticatedClient as TestClient

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
PLATFORM = ROOT / "platform"
sys.path.insert(0, str(PLATFORM / "backend"))
from server import app  # noqa: E402

NODE = shutil.which("node")
FIXTURE_09 = PLATFORM / "tests" / "fixtures" / "pdf_golden2" / "09_formato_unidad_primero.pdf"


@pytest.mark.skipif(NODE is None, reason="node no disponible")
def test_v2_ui_js():
    salida = subprocess.run([NODE, str(PLATFORM / "tests" / "test_v2_ui.js")], capture_output=True, text=True, timeout=60)
    assert salida.returncode == 0, salida.stdout + salida.stderr


@pytest.mark.skipif(NODE is None, reason="node no disponible")
def test_recorrido_pdf_con_respuestas_reales(tmp_path):
    client = TestClient(app)
    with FIXTURE_09.open("rb") as handle:
        extract = client.post("/api/pdf/extract", files={"file": ("09.pdf", handle, "application/pdf")}).json()
    assert extract["schema_version"] == 2
    biomarkers = dict(extract["biomarkers"])
    biomarkers.update(extract["supplementary_biomarkers"])
    analyze = client.post("/api/analyze", json={"age": 39, "sex": "male", "biomarkers": biomarkers,
                                                "unit_errors": {}}).json()
    reference = client.get("/api/reference-data").json()
    entrada = tmp_path / "flujo.json"
    entrada.write_text(json.dumps({"extract": extract, "analyze": analyze, "reference": reference}), encoding="utf-8")
    salida = subprocess.run([NODE, str(PLATFORM / "tests" / "helpers" / "v2_pdf_flow_check.js"), str(entrada)],
                            capture_output=True, text=True, timeout=60)
    assert salida.returncode == 0, salida.stdout + salida.stderr
