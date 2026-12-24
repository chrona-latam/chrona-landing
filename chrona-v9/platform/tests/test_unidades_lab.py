from __future__ import annotations

import math
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from pdf_parser import EXPECTED_UNITS
from unidades_lab import CANONICAL_UNITS, canonical_unit, convertir, interpretar_resultado, normalizar_unidad, parsear_numero


@pytest.mark.parametrize("text", ["4.870", "5.100"])
@pytest.mark.parametrize("unit", ["/mm3", "/uL", "/µL"])
def test_rbc_con_un_solo_grupo_no_asume_miles(text, unit):
    result = interpretar_resultado("rbc", text, unit)
    assert result["status"] == "en_revision"
    assert result["reason"] == "separador_ambiguo"
    assert result["value"] is None
    assert result["original_number"] is None
    assert result["original_value"] == text
    assert result["original_unit"] == unit
    assert result["conversion_applied"] is None


@pytest.mark.parametrize("text", ["4.870.000", "4870000"])
@pytest.mark.parametrize("unit", ["/mm3", "/uL"])
def test_rbc_con_recuento_explicito_conserva_escala(text, unit):
    result = interpretar_resultado("rbc", text, unit)
    assert result["status"] == "ok"
    assert result["value"] == pytest.approx(4.87)
    assert result["original_number"] == 4870000
    assert result["original_value"] == text
    assert result["original_unit"] == unit


@pytest.mark.parametrize("text", ["5 l", "5 h", "5l", "menor a 5 l"])
def test_bandera_minuscula_no_se_acepta(text):
    result = interpretar_resultado("glucose", text, "mg/dL")
    assert result["status"] == "en_revision"
    assert result["reason"] == "numero_no_reconocido"
    assert result["value"] is None
    assert result["flag"] is None


@pytest.mark.parametrize("key,text,unit,token,number,flag,expected", [
    ("triglycerides", "168 ↑", "mg/dL", "168", 168, "↑", 168),
    ("triglycerides", "168↑", "mg/dL", "168", 168, "↑", 168),
    ("triglycerides", " 168\t↑ ", "mg/dL", "168", 168, "↑", 168),
    ("ldl", "112 ↑", "mg/dL", "112", 112, "↑", 112),
    ("free_t4", "1,21 ↓", "ng/dL", "1,21", 1.21, "↓", 1.21),
    ("free_t4", "1.21↓", "ng/dL", "1.21", 1.21, "↓", 1.21),
    ("rbc", "5.12 ↓", "x 10^6/µL", "5.12", 5.12, "↓", 5.12),
    ("wbc", "7.400 ↑", "/mm3", "7.400", 7400, "↑", 7.4),
    ("platelets", "250 *", "10^3/µL", "250", 250, "*", 250),
    ("glucose", "104 H", "mg/dL", "104", 104, "H", 104),
    ("glucose", "104H", "mg/dL", "104", 104, "H", 104),
    ("wbc", "4.1L", "K/uL", "4.1", 4.1, "L", 4.1),
    ("glucose", "104 L", "mg/dL", "104", 104, "L", 104),
    ("glucose", "5.1 ↑", "mmol/L", "5.1", 5.1, "↑", 91.8816),
    ("hemoglobin", "135 ↓", "g/L", "135", 135, "↓", 13.5),
    ("crp", "1,4 ↑", "mg/L", "1,4", 1.4, "↑", .14),
])
def test_r4_d_bandera_impresa_no_altera_numero(key, text, unit, token, number, flag, expected):
    parsed = parsear_numero(text, key, unit)
    assert parsed["value"] == number
    assert parsed["flag"] == flag
    assert parsed["original_value"] == token
    result = interpretar_resultado(key, text, unit)
    assert result["status"] == ("method_unconfirmed" if key == "crp" else "ok")
    assert result["value"] == pytest.approx(expected)
    assert result["original_number"] == number
    assert result["original_value"] == token
    assert result["flag"] == result["lab_flag"] == flag
    unflagged = interpretar_resultado(key, token, unit)
    assert unflagged["flag"] is None and unflagged["lab_flag"] is None
    assert result["value"] == unflagged["value"]
    assert result["conversion_applied"] == unflagged["conversion_applied"]


@pytest.mark.parametrize("text,op,token,limit,flag", [
    ("<0,5 ↓", "<", "0,5", .5, "↓"), ("<= 1,0↓", "<=", "1,0", 1, "↓"),
    ("≤1 ↓", "<=", "1", 1, "↓"), (">2000↑", ">", "2000", 2000, "↑"),
    (">=2000 ↑", ">=", "2000", 2000, "↑"), ("≥2 ↑", ">=", "2", 2, "↑"),
    ("MENOR A 0,5 ↓", "<", "0,5", .5, "↓"),
    ("mayor o igual a 9 ↑", ">=", "9", 9, "↑"),
    ("Menor que 0,5 L", "<", "0,5", .5, "L"),
    (">2000 H", ">", "2000", 2000, "H"), ("<0,5*", "<", "0,5", .5, "*"),
])
def test_r4_d_bandera_no_convierte_censura_en_valor(text, op, token, limit, flag):
    result = interpretar_resultado("crp", text, "mg/L")
    assert result["status"] == "censored" and result["value"] is None
    assert result["original_value"] == token
    assert result["original_number"] == limit
    assert result["censoring"] == {"operador": op, "limite": limit, "unidad": "mg/L"}
    assert result["flag"] == result["lab_flag"] == flag
    assert result["conversion_applied"] is None
    assert result["method_unconfirmed"] is True


@pytest.mark.parametrize("text", [
    "168 ↑↓", "168 H ↑", "168↑↑", "168 h", "168 l", "168 high", "168 bajo",
    "168 alto", "168 low", "↑ 168", "168 ↓ mg/dL", "168 ↑ 151", "168* H",
])
def test_r4_d_banderas_ambiguas_y_otras_celdas_se_retienen(text):
    result = interpretar_resultado("triglycerides", text, "mg/dL")
    assert result["status"] == "en_revision" and result["value"] is None
    assert result["reason"] == "numero_no_reconocido"
    assert result["original_number"] is None
    assert result["flag"] is None and result["lab_flag"] is None


@pytest.mark.parametrize("key,text,unit,flag,reason", [
    ("glucose", "300 ↑", "mg/dL", "↑", "fuera_de_percentiles_referencia"),
    ("hemoglobin", "0 ↓", "g/dL", "↓", "fuera_de_percentiles_referencia"),
    ("rbc", "4,87 ↓", "/mm3", "↓", "fuera_de_percentiles_referencia"),
    ("wbc", "7,4 L", "/mm3", "L", "fuera_de_percentiles_referencia"),
    ("rbc", "4.870 ↑", "/mm3", "↑", "separador_ambiguo"),
    ("rbc", "4.870 ↓", "/mm3", "↓", "separador_ambiguo"),
    ("glucose", "1.234 H", "mg/dL", "H", "separador_ambiguo"),
    ("glucose", "-1 *", "mg/dL", "*", "fuera_de_plausibilidad"),
])
def test_r4_d_bandera_se_conserva_en_revision_sin_aceptar_numero(key, text, unit, flag, reason):
    result = interpretar_resultado(key, text, unit)
    assert result["status"] == "en_revision" and result["value"] is None
    assert result["reason"] == reason
    assert result["flag"] == result["lab_flag"] == flag


def test_unidades_canonicas_coinciden_exactamente_con_parser():
    assert CANONICAL_UNITS == EXPECTED_UNITS
    assert all(canonical_unit(k) == v for k, v in EXPECTED_UNITS.items())
    assert canonical_unit("inventado") is None


@pytest.mark.parametrize("source,expected", [
    ("mg/dl", "mg/dL"), ("mg%", "mg/dL"), (" µmol / L ", "umol/L"),
    ("μmol/L", "umol/L"), ("umol/L", "umol/L"), ("10^3/uL", "10^3 cells/uL"),
    ("x10^9/L", "10^9/L"), ("×10⁹/L", "10^9/L"), ("/mm3", "/uL"),
    ("/mm³", "/uL"), ("cells/µL", "/uL"), ("mEq/L", "mEq/L"),
    ("10³ cells/µL", "10^3 cells/uL"), ("x10¹²/L", "10^12/L"),
    ("M/uL", "10^6 cells/uL"), ("mIU/L", "mUI/L"), ("µUI/mL", "uUI/mL"),
])
def test_normalizacion(source, expected):
    assert normalizar_unidad(source) == expected


@pytest.mark.parametrize("unit,key,text,expected,canonical", [
    ("K/uL", "wbc", "7.4", 7.4, "10^3 cells/uL"),
    ("K/UL", "platelets", "250", 250, "10^3 cells/uL"),
    ("k/ul", "wbc", "7.4", 7.4, "10^3 cells/uL"),
    ("meq/L", "sodium", "140", 140, "mEq/L"),
    (" meq / L ", "potassium", "4.2", 4.2, "mEq/L"),
    ("X10^3/UL", "platelets", "250", 250, "10^3 cells/uL"),
    ("x10^3/mm3", "wbc", "7.4", 7.4, "10^3 cells/uL"),
    ("×10³/mm³", "wbc", "7.4", 7.4, "10^3 cells/uL"),
    ("mill/mm3", "rbc", "5.12", 5.12, "10^6 cells/uL"),
    ("mill / mm³", "rbc", "5.12", 5.12, "10^6 cells/uL"),
    ("x 10^6/µL", "rbc", "5.12", 5.12, "10^6 cells/uL"),
    ("10^3/µL", "platelets", "250", 250, "10^3 cells/uL"),
    ("x 10^3/µL", "platelets", "250", 250, "10^3 cells/uL"),
    ("X10^6/UL", "rbc", "5.12", 5.12, "10^6 cells/uL"),
    ("10³ células/mm3", "wbc", "7.4", 7.4, "10^3 cells/uL"),
    ("10^3 cells/UL", "platelets", "250", 250, "10^3 cells/uL"),
    ("x 10⁶/μL", "rbc", "5.12", 5.12, "10^6 cells/uL"),
    ("M/uL", "rbc", "5.12", 5.12, "10^6 cells/uL"),
    ("/mm3", "wbc", "7400", 7.4, "/uL"),
])
def test_m3_grafias_preservan_escala_y_originales(unit, key, text, expected, canonical):
    assert normalizar_unidad(unit) == canonical
    result = interpretar_resultado(key, text, unit)
    assert result["status"] == "ok"
    assert result["value"] == pytest.approx(expected)
    assert result["original_unit"] == unit
    assert result["original_value"] == text
    assert result["original_number"] == float(text)
    if result["conversion_applied"] is not None:
        assert result["conversion_applied"]["source"]


@pytest.mark.parametrize("key,unit", [
    ("rbc", "K/uL"), ("wbc", "mill/mm3"), ("platelets", "X10^6/UL"),
    ("lymphocyte_pct", "X10^3/UL"), ("calcium", "meq/L"),
    ("rbc", "m/uL"), ("wbc", "10^3/mL"), ("platelets", "x10^9/mm3"),
    ("wbc", "K/uL 4-10"), ("rbc", "mill/mm3/h"), ("rbc", "mill/mL"),
])
def test_m3_no_inventa_equivalencias_por_grafia(key, unit):
    result = interpretar_resultado(key, "5.12", unit)
    assert result["status"] == "requiere_revision"
    assert result["value"] is None
    assert result["reason"]


@pytest.mark.parametrize("unit", [None, "", "m/ul", "MG/dL", "MMOL/L", "mg/dL 70-100",
                                       "mg/dL/h", "mg/kg", "mg/mL", "10^9/uL"])
def test_unidad_no_se_adivina(unit):
    assert normalizar_unidad(unit) is None
    result = convertir("glucose", 92, unit)
    assert result["status"] == "requiere_revision"
    assert result["value"] is None


@pytest.mark.parametrize("text,key,unit,number,rule,flag", [
    ("7.400", "wbc", "/mm3", 7400, "miles_punto_recuento_sin_escala", None),
    ("6.500", "wbc", "/mm3", 6500, "miles_punto_recuento_sin_escala", None),
    ("250.000", "platelets", "/uL", 250000, "miles_punto_recuento_sin_escala", None),
    ("0,82", "creatinine", "mg/dL", .82, "decimal_coma", None),
    ("1,05", "creatinine", "mg/dL", 1.05, "decimal_coma", None),
    ("5.1", "glucose", "mmol/L", 5.1, "decimal_punto", None),
    ("104 H", "glucose", "mg/dL", 104, "entero", "H"),
    ("221 *", "total_cholesterol", "mg/dL", 221, "entero", "*"),
    ("4.1L", "wbc", "10^3/uL", 4.1, "decimal_punto", "L"),
    ("0.123", None, None, .123, "decimal_punto", None),
    ("1.234,56", None, None, 1234.56, "agrupacion_y_decimal_explicitos", None),
    ("1,234.56", None, None, 1234.56, "agrupacion_y_decimal_explicitos", None),
    ("4.500.000", "rbc", "/mm3", 4500000, "miles_agrupacion_repetida", None),
])
def test_numero_con_regla(text, key, unit, number, rule, flag):
    result = parsear_numero(text, key, unit)
    assert result["status"] == "ok"
    assert result["value"] == number
    assert result["original_number"] == number
    assert result["number_rule"] == rule
    assert result["flag"] == flag
    assert result["original_value"] == text.split()[0].removesuffix("L")


@pytest.mark.parametrize("text,key,unit", [
    ("1.234", None, None), ("1,234", "wbc", "/mm3"),
    ("250.000", "platelets", "10^3/uL"), ("7.400", "glucose", "mg/dL"),
    ("1234.567", "wbc", "/mm3"), ("01.234", "wbc", "/mm3"),
    ("1.2.3", None, None), ("12.34,56", None, None),
    ("-", None, None), ("s/r", None, None), ("nan", None, None),
    ("inf", None, None), ("1e3", None, None), ("92 70-100", "glucose", "mg/dL"),
    ("PCR <= 1,0", "crp", "mg/L"), ("92 mg/dL", "glucose", "mg/dL"),
    ("Paciente 92", "glucose", "mg/dL"), ("1/2", None, None),
    ("1\n2", None, None), ("0..5", None, None), ("< = 1", None, None),
])
def test_ambiguedad_y_texto_no_producen_valor(text, key, unit):
    result = parsear_numero(text, key, unit)
    assert result["status"] == "en_revision"
    assert result["value"] is None and result["original_number"] is None
    assert result["reason"]


@pytest.mark.parametrize("text", [
    "FT4", "ft4", "(FT4)", "T4", "T4L", "t4l", "A1c", "A1C", "B12", "b12",
    "25-OH", "25-oh", "25–OH", "25-OH-Vitamina D", "Vitamina D 25-OH",
    "25-hydroxy vitamin D", "Hemoglobina glicosilada A1c", "Hemoglobin A1c",
    "Tiroxina Libre (FT4) ng/dL 1.21", "T4 libre (FT4)", "Free T4 1.21",
    "Vitamin B12: 450", "1-Hemoglobina", "1-hemoglobin", "25-OH H", "<FT4",
])
def test_r4_c_numeros_en_etiquetas_no_son_resultados(text):
    parsed = parsear_numero(text)
    field = interpretar_resultado("free_t4", text, "ng/dL")
    for result in (parsed, field):
        assert result["status"] == "en_revision"
        assert result["reason"] == "numero_no_reconocido"
        assert result["value"] is None
        assert result["original_number"] is None
        assert result["original_value"] is None
        assert result["flag"] is None
        assert result["censoring"] is None


@pytest.mark.parametrize("text", [
    "x 10^6/µL", "10^3/µL", "x10^9/L", "X10^3/UL", "×10⁶/μL",
    "10³ células/mm³", "10^3 cells/uL", "x10^3/mm3", "10^12/L",
    "/mm3", "K/uL", "mill/mm3", "10^3", "10⁶", "x 10^6/µL 5.12",
    "5.12 x 10^6/µL", "250 10^3/µL", "1.21 ng/dL",
])
def test_r4_c_celda_de_unidad_o_celdas_mezcladas_no_dan_numero(text):
    parsed = parsear_numero(text, "rbc", "x 10^6/µL")
    field = interpretar_resultado("rbc", text, "x 10^6/µL")
    for result in (parsed, field):
        assert result["status"] == "en_revision"
        assert result["reason"] == "numero_no_reconocido"
        assert result["value"] is None
        assert result["original_number"] is None
        assert result["original_value"] is None
        assert result["censoring"] is None


# Celdas sintéticas de 09_formato_unidad_primero y 10_numeros_en_etiqueta.
# La etiqueta es contexto de la prueba; el carril B no resuelve identidades
# ni separa columnas. El valor proviene de la celda Resultado, no de la fila.
@pytest.mark.parametrize("label,key,text,unit,expected", [
    ("Tiroxina Libre (FT4)", "free_t4", "1.21", "ng/dL", 1.21),
    ("T4 libre (FT4)", "free_t4", "1.21", "ng/dL", 1.21),
    ("25-OH-Vitamina D", "vitamin_d_25oh", "27.3", "ng/mL", 27.3),
    ("Vitamina D 25-OH", "vitamin_d_25oh", "27.3", "ng/mL", 27.3),
    ("Hemoglobina glicosilada A1c", "hba1c", "5.4", "%", 5.4),
    ("Eritrocitos", "rbc", "5.12", "x 10^6/µL", 5.12),
    ("Recuento de eritrocitos", "rbc", "5.12", "x 10^6/µL", 5.12),
    ("Plaquetas", "platelets", "250", "x 10^3/µL", 250),
    ("Recuento de plaquetas", "platelets", "250", "10^3/µL", 250),
    ("Recuento de leucocitos", "wbc", "7.4", "x 10^3/µL", 7.4),
    ("Free T4", "free_t4", "1,21", "ng/dL", 1.21),
    ("Hemoglobin A1c", "hba1c", "5,4", "%", 5.4),
])
def test_r4_c_resultado_separado_de_etiqueta_y_unidad(label, key, text, unit, expected):
    result = interpretar_resultado(key, text, unit)
    assert result["status"] == "ok"
    assert result["value"] == expected
    assert result["original_number"] == expected
    assert result["original_value"] == text
    assert result["original_unit"] == unit
    for mixed in (f"{label} {unit} {text}", f"{label} {text} {unit}"):
        rejected = interpretar_resultado(key, mixed, unit)
        assert rejected["status"] == "en_revision"
        assert rejected["value"] is None
        assert rejected["original_number"] is None


def test_r4_c_b12_solo_lee_numero_de_resultado_sin_inventar_conversion():
    assert parsear_numero("Vitamina B12")["original_number"] is None
    assert parsear_numero("450")["original_number"] == 450
    result = interpretar_resultado("vitamin_b12", "450", "pg/mL")
    assert result["original_number"] == 450
    assert result["value"] is None
    assert result["status"] == "requiere_revision"
    assert result["reason"] == "key_desconocida"


@pytest.mark.parametrize("text,op,limit", [
    ("< 0,5", "<", .5), ("<0,5", "<", .5), (">2000", ">", 2000),
    ("<= 1,0", "<=", 1), (">=1.0", ">=", 1), ("≤1", "<=", 1), ("≥2", ">=", 2),
    ("menor a 0,5", "<", .5), ("menor que 0,5", "<", .5),
    ("menor o igual a 0,5", "<=", .5), ("mayor o igual a 9", ">=", 9),
    ("MAYOR A 2000", ">", 2000), (">2000 H", ">", 2000),
])
def test_censurado_nunca_es_exacto(text, op, limit):
    result = parsear_numero(text, "crp", "mg/L")
    assert result["status"] == "censored"
    assert result["value"] is None
    assert result["censoring"] == {"operador": op, "limite": limit, "unidad": "mg/L"}
    assert result["original_number"] == limit
    assert "<" not in result["original_value"]
    assert parsear_numero("0,5", "crp", "mg/L")["value"] == .5


# Valores de ida conocidos y factores de retorno independientes publicados.
# No se construye la expectativa usando la tabla de factores de la implementación.
@pytest.mark.parametrize("key,number,unit,expected,inverse", [
    ("glucose", 5.1, "mmol/L", 91.8816, 10 / 180.16),
    ("total_cholesterol", 5.2, "mmol/L", 200.7722007722, .0259),
    ("hdl", 1.5, "mmol/L", 57.9150579151, .0259),
    ("ldl", 3.1, "mmol/L", 119.6911196911, .0259),
    ("triglycerides", 1.4, "mmol/L", 124.0035429584, .01129),
    ("creatinine", 68, "umol/L", .7692307692, 88.4),
    ("albumin", 43, "g/L", 4.3, 10),
    ("hemoglobin", 135, "g/L", 13.5, 10),
    ("alkaline_phosphatase", 1.25, "ukat/L", 75, 1/60),
    ("crp", 1.4, "mg/L", .14, 10),
    ("sodium", 140, "mEq/L", 140, 1),
    ("potassium", 4.2, "mEq/L", 4.2, 1),
    ("chloride", 101, "mEq/L", 101, 1),
    ("wbc", 7400, "/mm3", 7.4, 1000),
    ("platelets", 250000, "/uL", 250, 1000),
    ("rbc", 4500000, "/µL", 4.5, 1000000),
    ("wbc", 7.4, "x10^9/L", 7.4, 1),
    ("platelets", 250, "x10^9/L", 250, 1),
    ("rbc", 4.5, "x10^12/L", 4.5, 1),
    ("tsh", 2.5, "mUI/L", 2.5, 1),
])
def test_conversion_ida_y_vuelta_y_procedencia(key, number, unit, expected, inverse):
    result = convertir(key, number, unit)
    assert result["value"] == pytest.approx(expected)
    assert result["value"] * inverse == pytest.approx(number)
    assert result["original_number"] == number
    assert result["original_unit"] == unit
    conversion = result["conversion_applied"]
    assert conversion["from_unit"] == unit
    assert conversion["to_unit"] == CANONICAL_UNITS[key]
    assert conversion["source"]
    assert result["status"] == ("method_unconfirmed" if key == "crp" else "ok")


@pytest.mark.parametrize("key,unit", list(CANONICAL_UNITS.items()))
def test_identidad_canonica(key, unit):
    result = convertir(key, 1.25, unit)
    assert result["value"] == 1.25
    assert result["conversion_applied"] is None
    assert result["method_unconfirmed"] == (key == "crp")


@pytest.mark.parametrize("key,unit", [
    ("calcium", "mEq/L"), ("albumin", "mmol/L"), ("bun", "mmol/L"),
    ("lymphocyte_pct", "/mm3"), ("wbc", "10^6/uL"), ("rbc", "10^9/L"),
    ("anti_tpo", "U/L"), ("tsh", "UI/mL"), ("free_t4", "pmol/L"),
    ("vitamin_d_25oh", "nmol/L"), ("inventado", "mg/dL"),
])
def test_conversion_no_autorizada(key, unit):
    result = convertir(key, 10, unit)
    assert result["value"] is None
    assert result["status"] == "requiere_revision"
    assert result["conversion_applied"] is None


@pytest.mark.parametrize("number", [True, "5.1", None, math.nan, math.inf, -math.inf, 10**1000])
def test_numero_invalido_no_sale_a_json(number):
    result = convertir("glucose", number, "mmol/L")
    assert result["value"] is None
    assert result["original_number"] is None
    assert result["status"] == "en_revision"
