"""plataforma-v2: metas duras de la ingesta integrada (A + B + C + lector de filas) y casos del lector.

Las metas vienen de la Puerta 3 de `orquesta/olas/ingesta/ESPEC.md` y del pedido del 2026-10-11:
fixture 09 con ≥ 26/29 leídos y 0 incorrectos; el golden 01-10 sin incorrectos (la línea base tenía 7); edad 39,
sexo male y toma 2025-03-03 en el 09; rango del laboratorio correcto en todos los capturados que lo traen.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "platform" / "backend"))
sys.path.insert(0, str(ROOT / "platform" / "tests"))

import test_pdf_ingesta_golden as golden  # noqa: E402
from lector_filas import leer_filas, tipo_y_limites  # noqa: E402
from pdf_parser import _parse_extracted_pages  # noqa: E402


def test_golden_sin_incorrectos():
    informe = golden.informe()
    assert informe["totales"]["incorrectos"] == 0, {
        fx: m["detalle_incorrectos"] for fx, m in informe["fixtures"].items() if m["detalle_incorrectos"]
    }


def test_metas_fixture_09():
    m = golden.evaluar("09_formato_unidad_primero")["metricas"]
    assert m["incorrectos"] == 0
    assert m["capturados"] >= 26 and m["utilizables"] >= 26
    assert (m["edad_correcta"], m["sexo_correcto"], m["fecha_toma_correcta"]) == (True, True, True)
    assert m["rango_lab"]["incorrectos"] == 0 and m["rango_lab"]["ausentes"] == 0
    assert m["banderas"]["incorrectas"] == 0
    assert m["adicionales"]["solo_nombre"] == 0


def test_ningun_adicional_solo_por_nombre():
    for fx in golden.fixture_ids():
        assert golden.evaluar(fx)["metricas"]["adicionales"]["solo_nombre_keys"] == [], fx


def _fila(linea):
    filas = leer_filas([linea])
    assert len(filas) == 1, filas
    return filas[0]


@pytest.mark.parametrize("linea,valor,unidad,referencia", [
    ("Tiroxina Libre (FT4) ng/dL 1.21 [ 0.93 - 1.70 ] [ ]", "1.21", "ng/dL", "0.93 - 1.70"),
    ("25-OH-Vitamina D ng/mL 27.3 [ 20 - 50 ] [ 24.8 11/09/24 09:05 ]", "27.3", "ng/mL", "20 - 50"),
    ("Hemoglobina glicosilada A1c % 5.4", "5.4", "%", None),
    ("Eritrocitos x 10^6/µL 5.12 [ 4.50 - 5.90 ] 5.03 11/09/24 09:05", "5.12", "x 10^6/µL", "4.50 - 5.90"),
    ("Leucocitos x 10^3/µL 7.4 4.5 - 11.0 6.8 11/09/24 09:05", "7.4", "x 10^3/µL", "4.5 - 11.0"),
    ("Colesterol Total mg/dL 198 205 11/09/24 09:05 Enzimático. Analizador X", "198", "mg/dL", None),
    ("Glucosa en ayunas (70 - 100) 97 mg/dL", "97", "mg/dL", "70 - 100"),
    ("Glucosa 92 (70 - 110) mg/dL", "92", "mg/dL", "70 - 110"),
    ("PCR ultrasensible < 0,5 mg/L < 3,0", "< 0,5", "mg/L", "< 3,0"),
    ("Hormona Estimulante de la Tiroides (TSH)uUI/mL 1.85 [ 0.27 - 4.20 ]", "1.85", "uUI/mL", "0.27 - 4.20"),
    ("SGOT U/L 24 [ Hasta 50 ] [ 22 11/09/24 09:05 ]", "24", "U/L", "Hasta 50"),
])
def test_lector_nunca_toma_numeros_de_etiqueta_referencia_o_anterior(linea, valor, unidad, referencia):
    fila = _fila(linea)
    assert (fila.valor, fila.unidad, fila.referencia) == (valor, unidad, referencia)


def test_tabla_de_categorias_no_da_valores():
    for linea in ("Colesterol Total (mg/dL) - < 200 200 - 239 >= 240",
                  "HDL Colesterol (mg/dL) < 40 >= 60 - -",
                  "Triglicéridos (mg/dL) - < 150 150 - 199 200 - 499"):
        assert leer_filas([linea]) == [], linea


def test_dos_columnas_en_una_linea():
    filas = leer_filas(["Glucosa 88 mg/dL Leucocitos 5.900 /uL"])
    assert [(f.etiqueta, f.valor, f.unidad) for f in filas] == [("Glucosa", "88", "mg/dL"),
                                                                ("Leucocitos", "5.900", "/uL")]


@pytest.mark.parametrize("texto,esperado", [
    ("70 - 99", ("intervalo", "70", "99")), ("Hasta 50", ("hasta", None, "50")),
    ("Menor a 200", ("menor_a", None, "200")), ("< 5.0", ("menor_a", None, "5.0")),
    ("> 50", ("mayor_a", "50", None)), ("Ver Tabla", ("otro", None, None)),
])
def test_tipo_de_rango(texto, esperado):
    assert tipo_y_limites(texto) == esperado


def test_fila_si_y_resultado_anterior_no_son_otro_valor():
    salida = _parse_extracted_pages([
        "Glucosa mg/dL 91 [ 70 - 99 ] [ 88 11/09/24 09:05 ] Enzimático\n. mmol/L 5.05 [ 3.89 - 5.49 ] [ 5.05 11/09/24 ]"
    ])
    glucosa = [f for f in salida["fields"] if f["key"] == "glucose"]
    assert len(glucosa) == 1 and glucosa[0]["value"] == 91.0
    assert glucosa[0]["lab_reference"] == {"texto": "70 - 99", "min": 70.0, "max": 99.0, "tipo": "intervalo"}
    assert salida["conflicted_fields"] == []


def test_mismo_analito_con_valores_distintos_es_pregunta():
    salida = _parse_extracted_pages(["Glucosa 91 mg/dL\nGlucosa 120 mg/dL"])
    assert "glucose" not in salida["biomarkers"]
    assert salida["conflicted_fields"] == ["glucose"]
    glucosa = next(f for f in salida["fields"] if f["key"] == "glucose")
    assert glucosa["reason"] == "conflicto_valores" and glucosa["original_number"] is None
    assert sorted(c["value"] for c in glucosa["candidatas_valores"]) == [91.0, 120.0]


def test_recuento_absoluto_no_entra_al_porcentaje():
    salida = _parse_extracted_pages(["Lymphocytes 1.9 x10^9/L 1.0 - 4.0\nLinfocitos abs. 2.065 /uL"])
    assert not [f for f in salida["fields"] if f["key"] == "lymphocyte_pct"]


def test_razon_no_genera_pregunta_pero_ambigua_si():
    salida = _parse_extracted_pages(["Ind. SGOT/SGPT 0.77 ↓ [ 0.8 - 1.5 ]"])
    assert salida["questions"] == [] and salida["fields"] == []


def test_la_salida_no_trae_texto_ni_riesgo():
    salida = _parse_extracted_pages(["Paciente: FICTICIO\nGlucosa 91 mg/dL 70 - 99"])
    texto = json.dumps(salida, ensure_ascii=False).lower()
    assert "ficticio" not in texto
    for prohibida in ("risk", "riesgo", "mortal", "hazard", "surviv", "death", "muert", "5y"):
        assert prohibida not in texto, prohibida
