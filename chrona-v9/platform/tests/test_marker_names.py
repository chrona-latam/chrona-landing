"""Nombres completos y alias para buscar en la interfaz (/api/marker-names).

La interfaz los usa para que una persona encuentre un resultado con el nombre de su
informe (TGO, glicemia, hemoglobina glicosilada). Salen del mismo catálogo que usa el
lector de PDF; aquí se comprueba que el endpoint lo refleje sin inventar nombres.
"""
import json
import pathlib
import subprocess
import sys

from _authenticated_client import AuthenticatedClient as TestClient

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEMO = ROOT / "platform"
sys.path.insert(0, str(DEMO / "backend"))
sys.path.insert(0, str(ROOT / "science/phenoage"))
from server import app  # noqa: E402

CATALOG = json.loads((DEMO / "backend/catalogo_marcadores.json").read_text(encoding="utf-8"))


def test_marker_names_cover_displayed_and_additional_results():
    names = TestClient(app).get("/api/marker-names").json()
    shown = json.loads(subprocess.run(
        ["node", "-e", "const d=require(process.argv[1]);"
         "console.log(JSON.stringify(d.biomarkerKeys.concat(d.supplementaryBiomarkerKeys)))",
         str(DEMO / "app/platform-data.js")],
        check=True, capture_output=True, text=True).stdout)
    assert set(shown) <= set(names)
    additional = {marker["key"] for marker in CATALOG["marcadores"] if marker["grupo"] == "adicional"}
    assert set(names) == set(shown) | additional
    assert names["ldh"]["display_es"] == "LDH (deshidrogenasa láctica)"


def test_marker_names_mirror_the_pdf_catalog():
    names = TestClient(app).get("/api/marker-names").json()
    catalog = {marker["key"]: marker for marker in CATALOG["marcadores"]}
    for key, entry in names.items():
        assert entry["display_es"] == catalog[key]["display_es"]
        assert entry["aliases"] == catalog[key]["aliases"]
    assert "tgo" in names["ast"]["aliases"]
    assert "glicemia" in names["glucose"]["aliases"]
    assert "hemoglobina glicosilada" in names["hba1c"]["aliases"]
