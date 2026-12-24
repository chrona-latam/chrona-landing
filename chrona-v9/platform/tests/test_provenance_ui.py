"""Fase 3: todo biomarcador mostrado en la UI tiene procedencia visible.

Genera respuestas reales de /api/analyze y /api/reference-data y las pasa a
helpers/provenance_ui_check.js, que renderiza cada tarjeta y cada detalle con
las funciones de app.js y compara el texto con el JSON del backend.
"""


import json
import pathlib
import shutil
import subprocess
import sys

from _authenticated_client import AuthenticatedClient as TestClient

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEMO = ROOT / "platform"
sys.path.insert(0, str(DEMO / "backend"))
from chrona_ranges import evaluate_biomarker  # noqa: E402
from ens_ranges import SUPPLEMENTARY_FIELDS  # noqa: E402
from server import MODEL_METADATA, RANGES, app  # noqa: E402

NODE = shutil.which("node")


def _expected(sex, age):
    expected = {}
    for field in (*MODEL_METADATA["features"], *SUPPLEMENTARY_FIELDS):
        expected[field] = evaluate_biomarker(field, 1.0, sex, age, RANGES)["reference_provenance"]
    return expected


@pytest.mark.skipif(NODE is None, reason="node no disponible")
def test_every_displayed_biomarker_shows_its_reference_provenance(tmp_path):
    client = TestClient(app)
    cases = []
    for profile in client.get("/api/profiles").json():
        result = client.post("/api/analyze", json=profile).json()
        cases.append({
            "label": profile["id"], "age": profile["age"], "sex": profile["sex"],
            "result": result, "expected": _expected(profile["sex"], profile["age"]),
        })
    for sex in ("female", "male"):
        for age in (24, 47, 67, 82):
            payload = {"age": age, "sex": sex, "biomarkers": {"glucose": 90, "albumin": 4.2, "tsh": 2.0}}
            cases.append({
                "label": f"{sex}_{age}", "age": age, "sex": sex,
                "result": client.post("/api/analyze", json=payload).json(),
                "expected": _expected(sex, age),
            })
    source = tmp_path / "provenance_cases.json"
    source.write_text(json.dumps({
        "reference_data": client.get("/api/reference-data").json(),
        "cases": cases,
    }, ensure_ascii=False), encoding="utf-8")
    completed = subprocess.run(
        [NODE, str(DEMO / "tests/helpers/provenance_ui_check.js"), str(source)],
        capture_output=True, text=True,
    )
    assert completed.returncode == 0, completed.stderr[-3000:]
    assert "provenance_ui_ok" in completed.stdout
