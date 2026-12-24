from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import pytest

PLATFORM = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLATFORM / "backend"))
import plausibilidad_lab
from plausibilidad_lab import LIMITS, evaluar_plausibilidad
from unidades_lab import CANONICAL_UNITS, interpretar_resultado


def test_cobertura_y_procedencia_no_clinica():
    assert LIMITS.keys() == CANONICAL_UNITS.keys()
    for key, limits in LIMITS.items():
        assert limits["unit"] == CANONICAL_UNITS[key]
        assert limits["needs_clinical_review"] is True
        assert limits["source"] and limits["verified"] is False
        assert 0 < limits["min"] < limits["max"]
        assert limits["basis"] == "extremos_percentiles_disponibles"
        assert limits["reference_status"] == "disponibles"
        for source in limits["sources"]:
            assert source["percentiles"] == [2.5, 97.5]
            assert source["file"].startswith("platform/backend/")
            assert key in source["section"].split(".")


@pytest.mark.parametrize("key", list(CANONICAL_UNITS))
def test_limites_inclusivos_retienen_sin_recortar(key):
    limits = LIMITS[key]
    for value in (limits["min"], limits["max"], (limits["min"] + limits["max"]) / 2):
        assert evaluar_plausibilidad(key, value)["accepted"] is True
    for value in (math.nextafter(limits["min"], -math.inf),
                  math.nextafter(limits["max"], math.inf)):
        result = evaluar_plausibilidad(key, value)
        assert not result["accepted"]
        assert result["status"] == "en_revision"
        assert result["reason"] == "fuera_de_percentiles_referencia"
        assert result["needs_clinical_review"] is True


def test_extremos_coinciden_con_todas_las_bandas_publicadas_sin_ic():
    reference = json.loads((PLATFORM / "backend/reference_ranges.json").read_text())
    ens = json.loads((PLATFORM / "backend/ens_reference_aggregates.json").read_text())
    for key in CANONICAL_UNITS:
        marker = (reference["biomarkers"] | reference["supplementary_biomarkers"])[key]
        bands = marker["bands"] + marker.get("superseded_bands", [])
        bands += ens["markers"].get(key, {}).get("bands", [])
        assert LIMITS[key]["min"] == min(b["p2_5"] for b in bands)
        assert LIMITS[key]["max"] == max(b["p97_5"] for b in bands)


@pytest.mark.parametrize("key,text,unit,number", [
    ("wbc", "7,4", "/mm3", 7.4),
    ("hemoglobin", "13,5", "g/L", 13.5),
    ("hemoglobin", "0", "g/dL", 0),
    ("rbc", "4,87", "/mm3", 4.87),
    ("rbc", "487", "/mm3", 487),
    ("rbc", "4.870,5", "/mm3", 4870.5),
    ("platelets", "250", "/uL", 250),
    ("wbc", "0", "10^3/uL", 0),
    ("free_t4", "4.0", "ng/dL", 4),
    ("glucose", "300", "mg/dL", 300),
])
def test_i1_escala_o_valor_fuera_de_percentiles_exige_confirmacion(key, text, unit, number):
    result = interpretar_resultado(key, text, unit)
    assert result["status"] == "en_revision" and result["value"] is None
    assert result["reason"] == "fuera_de_percentiles_referencia"
    assert result["needs_clinical_review"] is True
    assert result["original_value"] == text
    assert result["original_number"] == number
    assert result["original_unit"] == unit
    assert result["plausibility"]["limits"]["source"]
    if key in {"rbc", "platelets"} or (key == "wbc" and number):
        assert result["conversion_applied"]["source"]
    json.dumps(result, allow_nan=False)


def test_sin_percentiles_conserva_guarda_pendiente(monkeypatch):
    read_text = Path.read_text

    def without_glucose(path, **kwargs):
        doc = json.loads(read_text(path, **kwargs))
        for section in ("biomarkers", "supplementary_biomarkers", "markers"):
            doc.get(section, {}).pop("glucose", None)
        return json.dumps(doc)

    monkeypatch.setattr(Path, "read_text", without_glucose)
    limits = plausibilidad_lab._cargar_limites()
    assert limits["glucose"]["min"] == 0
    assert limits["glucose"]["source"] is None
    assert limits["glucose"]["reference_status"] == "sin_percentiles_pendiente"
    assert limits["glucose"]["needs_clinical_review"] is True
    monkeypatch.setattr(plausibilidad_lab, "LIMITS", limits)
    assert evaluar_plausibilidad("glucose", 92)["accepted"]
    assert not evaluar_plausibilidad("glucose", -1)["accepted"]


@pytest.mark.parametrize("failure", ["ausente", "json", "seccion", "unidad", "percentiles", "banda", "nan", "orden"])
def test_fuentes_ilegibles_o_invalidas_nunca_aceptan_en_silencio(monkeypatch, failure):
    read_text = Path.read_text

    def broken_reference(path, **kwargs):
        if path.name != "reference_ranges.json":
            return read_text(path, **kwargs)
        if failure == "ausente":
            raise FileNotFoundError
        if failure == "json":
            return "{"
        doc = json.loads(read_text(path, **kwargs))
        marker = doc["biomarkers"]["glucose"]
        if failure == "seccion":
            del doc["biomarkers"]
        elif failure == "unidad":
            marker["unit"] = "mmol/L"
        elif failure == "percentiles":
            doc["metadata"]["percentiles"] = []
        elif failure == "banda":
            del marker["bands"][0]["p2_5"]
        elif failure == "nan":
            marker["bands"][0]["p2_5"] = math.nan
        elif failure == "orden":
            marker["bands"][0]["p2_5"] = marker["bands"][0]["p97_5"] + 1
        return json.dumps(doc)

    monkeypatch.setattr(Path, "read_text", broken_reference)
    monkeypatch.setattr(plausibilidad_lab, "LIMITS", plausibilidad_lab._cargar_limites())
    result = interpretar_resultado("glucose", "92", "mg/dL")
    assert result["status"] == "en_revision" and result["value"] is None
    assert result["reason"] == "referencias_no_disponibles"
    assert result["needs_clinical_review"] is True


@pytest.mark.parametrize("value", [None, True, "92", math.nan, math.inf, -math.inf, 10**1000])
def test_valores_no_finitos_o_no_numericos(value):
    assert not evaluar_plausibilidad("glucose", value)["accepted"]


def test_key_desconocida_y_resultado_no_mutan_tabla():
    assert evaluar_plausibilidad("desconocido", 1)["reason"] == "plausibilidad_sin_regla"
    result = evaluar_plausibilidad("glucose", 92)
    result["limits"]["max"] = 1
    result["limits"]["sources"][0]["percentiles"][0] = 50
    assert evaluar_plausibilidad("glucose", 92)["accepted"] is True
    assert LIMITS["glucose"]["sources"][0]["percentiles"] == [2.5, 97.5]


@pytest.mark.parametrize("key,text,unit,value", [
    ("wbc", "7.400", "/mm3", 7.4), ("platelets", "250.000", "/mm3", 250),
    ("creatinine", "1,05", "mg/dL", 1.05), ("glucose", "104 H", "mg%", 104),
    ("total_cholesterol", "221 *", "mg/dl", 221),
    ("glucose", "5.1", "mmol/L", 91.8816), ("creatinine", "68", "umol/L", 68 / 88.4),
    ("albumin", "43", "g/L", 4.3), ("alkaline_phosphatase", "1.25", "ukat/L", 75),
    ("sodium", "140", "mEq/L", 140), ("hemoglobin", "135", "g/L", 13.5),
])
def test_interpretacion_completa(key, text, unit, value):
    result = interpretar_resultado(key, text, unit)
    assert result["key"] == key and result["status"] == "ok"
    assert result["value"] == pytest.approx(value)
    assert result["unit"] == CANONICAL_UNITS[key]
    assert result["original_unit"] == unit
    assert result["plausibility"]["accepted"] is True
    assert result["number_rule"]
    assert result["censoring"] is None
    json.dumps(result, allow_nan=False)


@pytest.mark.parametrize("text,unit,value", [("1,4", "mg/L", .14), ("0,14", "mg/dL", .14)])
def test_pcr_no_confirma_metodo(text, unit, value):
    result = interpretar_resultado("crp", text, unit)
    assert result["method_unconfirmed"] is True
    assert result["status"] == "method_unconfirmed"
    assert result["value"] == pytest.approx(value)
    assert result["reason"] == "metodo_pcr_no_confirmado"


@pytest.mark.parametrize("key,text,unit,op,limit", [
    ("crp", "< 0,5", "mg/L", "<", .5), ("crp", "<= 1,0", "mg/L", "<=", 1),
    ("crp", ">=2000", "mg/dL", ">=", 2000), ("anti_tpo", "<9", "UI/mL", "<", 9),
    ("anti_tpo", ">2000", "UI/mL", ">", 2000),
    ("free_t4", "menor a 9", "pmol/L", "<", 9), ("glucose", "≤5", None, "<=", 5),
])
def test_censurado_se_conserva_sin_conversion_ni_plausibilidad(key, text, unit, op, limit):
    result = interpretar_resultado(key, text, unit)
    assert result["status"] == "censored"
    assert result["value"] is None and result["conversion_applied"] is None
    assert result["plausibility"] is None
    assert result["censoring"] == {"operador": op, "limite": limit, "unidad": unit}
    assert result["original_number"] == limit
    assert result["original_unit"] == unit


@pytest.mark.parametrize("key,text,unit,status,reason", [
    ("glucose", "1.234", "mg/dL", "en_revision", "separador_ambiguo"),
    ("wbc", "1,234", "/mm3", "en_revision", "separador_ambiguo"),
    ("glucose", "-", "mg/dL", "en_revision", "numero_no_reconocido"),
    ("glucose", "s/r", "mg/dL", "en_revision", "numero_no_reconocido"),
    ("glucose", "3001", "mg/dL", "en_revision", "fuera_de_plausibilidad"),
    ("glucose", "300", "mmol/L", "en_revision", "fuera_de_plausibilidad"),
    ("albumin", "-1", "g/L", "en_revision", "fuera_de_plausibilidad"),
    ("crp", "10001", "mg/L", "en_revision", "fuera_de_plausibilidad"),
    ("lymphocyte_pct", "101", "%", "en_revision", "fuera_de_plausibilidad"),
    ("lymphocyte_pct", "1500", "/mm3", "requiere_revision", "conversion_sin_fuente_o_unidad_incompatible"),
    ("glucose", "92", None, "requiere_revision", "unidad_ausente_o_desconocida"),
    ("free_t4", "16", "pmol/L", "requiere_revision", "unidad_ausente_o_desconocida"),
])
def test_retencion_sin_valor_utilizable(key, text, unit, status, reason):
    result = interpretar_resultado(key, text, unit)
    assert result["value"] is None
    assert result["status"] == status
    assert result["reason"] == reason
    assert result["original_unit"] == unit
    if reason == "fuera_de_plausibilidad":
        assert result["original_number"] is not None
        assert result["original_value"] == text


def test_no_retiene_texto_crudo_de_una_fila():
    text = "Paciente Sintético Inventado, Glucosa 92 mg/dL ref 70-100"
    result = interpretar_resultado("glucose", text, "mg/dL")
    assert result["value"] is None and result["original_value"] is None
    assert "Paciente" not in json.dumps(result)


def test_casos_golden_solo_a_nivel_de_celda_sin_tocar_parser():
    fixtures = json.loads((PLATFORM / "tests/fixtures/pdf/esperados.json").read_text())["fixtures"]
    checked = 0
    for fixture_id, fixture in fixtures.items():
        for analyte in fixture["analitos"]:
            key = analyte["key"]
            if key is None:
                continue  # La identidad pertenece al resolutor, no a estos módulos.
            result = interpretar_resultado(key, analyte["pdf_value_text"], analyte["pdf_unit"])
            if fixture_id == "07_trampas" and key == "glucose":
                # El golden almacena «92 (70 - 110)», resultado + referencia.
                # Este módulo debe rechazarlo; separar columnas es otra ola.
                assert result["status"] == "en_revision" and result["value"] is None
                result = interpretar_resultado(key, "92", analyte["pdf_unit"])
            expected_censor = analyte["censored"]
            if expected_censor:
                assert result["status"] == "censored"
                assert result["value"] is None
                assert result["censoring"]["operador"] == expected_censor["operador"]
                assert result["censoring"]["limite"] == expected_censor["limite"]
            else:
                assert result["original_number"] == analyte["pdf_value"]
                expected = analyte["canonical_value"]
                if expected is not None:
                    assert result["status"] == ("method_unconfirmed" if key == "crp" else "ok")
                    assert result["value"] == pytest.approx(expected, rel=.01, abs=.005)
                elif result["status"] in {"ok", "method_unconfirmed"}:
                    # Original correcto y conversión auditada aunque el golden
                    # heredado no incluya el valor en unidad canónica.
                    assert result["conversion_applied"]["source"]
            checked += 1
    assert checked >= 80
