"""Registro único de relojes: API sin cantidades internas y vistas con los tres relojes en orden.

Genera respuestas reales de /api/analyze y /api/reference-data y las pasa a
helpers/clock_views_check.js, que renderiza Confirmación, Reloj, Método,
Consulta y el export con las funciones de app.js.
"""


import csv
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
from chrona_age_clock import MODEL  # noqa: E402
from clock_registry import PENDING, load_registry  # noqa: E402
from server import app  # noqa: E402

NODE = shutil.which("node")
CLOCK_IDS = ["phenoage", "chrona", "chrona_age"]
# Perfil sintético con los 7 marcadores de Chrona Age y glucosa 400 mg/dL, por
# encima del límite p99,5 de winsorización del modelo (316,32 mg/dL).
GLUCOSE_400 = {
    "age": 55, "sex": "female",
    "biomarkers": {
        "creatinine": 0.8, "glucose": 400, "total_cholesterol": 190, "hdl": 50,
        "triglycerides": 130, "ggt": 25, "alt": 22,
    },
}


def client():
    return TestClient(app)


def _keys(value):
    if isinstance(value, dict):
        for key, item in value.items():
            yield key
            yield from _keys(item)
    elif isinstance(value, list):
        for item in value:
            yield from _keys(item)


def _cases(c):
    cases = []
    for profile in c.get("/api/profiles").json():
        cases.append({"label": profile["id"], **profile})
    cases.append({"label": "glucosa_400", **GLUCOSE_400})
    cases.append({"label": "sin_creatinina", **{**GLUCOSE_400, "biomarkers": {
        key: value for key, value in GLUCOSE_400["biomarkers"].items() if key != "creatinine"}}})
    return cases


def test_registry_order_and_metric_sources():
    registry = load_registry()
    assert [clock["id"] for clock in registry["clocks"]] == CLOCK_IDS
    for clock in registry["clocks"]:
        metric = clock["metric"]
        source = ROOT / metric["source"]["path"]
        rows = list(csv.DictReader(source.open(encoding="utf-8")))
        row = next(r for r in rows if all(r[k] == v for k, v in metric["source"]["row"].items()))
        assert metric["status"] == "disponible"
        assert metric["value"] == float(row[{"MAE": "MAE", "C_HARRELL": "c_harrell"}[metric["kind"]]])
    chrona_age = registry["clocks"][2]
    assert chrona_age["metric"]["kind"] == "C_HARRELL"
    assert chrona_age["metric"]["source"]["path"].startswith("chrona_age/")
    assert "se abrió varias veces" in chrona_age["metric"]["warning"]
    assert chrona_age["requirement"]["fields"] == MODEL["preprocesamiento"]["marcadores"]
    assert chrona_age["plain_language"]["needs_clinical_review"] is True


def test_missing_metric_source_is_pending(tmp_path):
    registry = json.loads((DEMO / "backend/clock_registry.json").read_text(encoding="utf-8"))
    registry["clocks"][2]["metric"]["source"]["path"] = "chrona_age/no_existe.csv"
    path = tmp_path / "registry.json"
    path.write_text(json.dumps(registry), encoding="utf-8")
    metric = load_registry(path)["clocks"][2]["metric"]
    assert metric["status"] == PENDING and metric["display"] == PENDING and metric["value"] is None


def test_api_never_exposes_internal_chrona_age_quantities():
    c = client()
    responses = [c.get(url).json() for url in ("/api/clocks", "/api/reference-data", "/api/profiles")]
    responses += [c.post("/api/analyze", json=case).json() for case in _cases(c)]
    for response in responses:
        assert "risk_5y" not in set(_keys(response))
    for response in responses[3:]:
        assert not {"score", "risk_5y"} & set(_keys(response["chrona_age"]))
        assert not {"score", "risk_5y"} & set(_keys(response["method_comparison"]))
        # El único "score" que queda es el resumen descriptivo de cada sistema (distancia a P50).
        assert "score" not in set(_keys({k: v for k, v in response.items() if k != "systems"}))


def test_method_comparison_has_three_clocks_in_order():
    c = client()
    for case in _cases(c):
        comparison = c.post("/api/analyze", json=case).json()["method_comparison"]
        assert [item["id"] for item in comparison] == CLOCK_IDS
        assert [item["order"] for item in comparison] == [1, 2, 3]


def test_glucose_400_triggers_out_of_model_range_warning():
    result = client().post("/api/analyze", json=GLUCOSE_400).json()
    clock = result["chrona_age"]
    assert clock["status"] == "disponible"
    assert [item["field"] for item in clock["out_of_model_range"]] == ["glucose"]
    assert clock["out_of_model_range"][0]["side"] == "above"
    assert any("fuera del rango del modelo" in warning for warning in result["warnings"])
    assert result["method_comparison"][2]["out_of_model_range"] is True


@pytest.mark.skipif(NODE is None, reason="node no disponible")
def test_views_and_export_show_three_clocks_in_order(tmp_path):
    c = client()
    cases = []
    for case in _cases(c):
        cases.append({
            "label": case["label"], "age": case["age"], "sex": case["sex"],
            "biomarkers": case["biomarkers"],
            "result": c.post("/api/analyze", json=case).json(),
        })
    source = tmp_path / "clock_cases.json"
    source.write_text(json.dumps({
        "reference_data": c.get("/api/reference-data").json(),
        "cases": cases,
    }, ensure_ascii=False), encoding="utf-8")
    completed = subprocess.run(
        [NODE, str(DEMO / "tests/helpers/clock_views_check.js"), str(source)],
        capture_output=True, text=True,
    )
    assert completed.returncode == 0, completed.stderr[-3000:]
    assert "clock_views_ok" in completed.stdout
