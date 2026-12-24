"""plataforma-v2: cierre de B5 (ronda 4, carril C) y rótulos nuevos de fecha de toma y nacimiento.

Casos tomados de `orquesta/olas/ingesta/hallazgos/auditoria_ola1_claude_c_r4.md` (B5: notas tras un encabezado de
tabla no reconocido; F01-F04: la fecha de un control anterior usada como toma). Toda salida debe ser el valor impreso
en el encabezado o null con motivo, nunca un valor de otra parte del informe.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from demografia_pdf import extraer_demografia  # noqa: E402


ENCABEZADOS_NO_RECONOCIDOS = [
    "Exámenes Resultado Unidad Referencia",
    "Determinaciones Resultados Unidades",
    "Pruebas Resultado Unidad",
    "Tests Results Units Reference",
    "Investigation Result Unit Reference range",
    "Estudio Resultado Unidad Rango",
    "Descripción Resultado Unidades",
    "Parámetros Valores Referencia",
    "Analitos Resultado Unidad",
    "Prestación Resultado Unidad",
    "Nombre del examen Resultado Unidad",
    "Código Examen Resultado Unidad",
    "Item Valor Unidad",
    "BIOQUIMICA",
]


@pytest.mark.parametrize("encabezado", ENCABEZADOS_NO_RECONOCIDOS)
def test_b5_sexo_de_una_nota_posterior_no_cuenta(encabezado):
    salida = extraer_demografia([f"Edad: 40\n{encabezado}\nGlucosa 92 mg/dL 70 - 100", "Sexo: Masculino"])
    assert salida["sex"] is None
    assert salida["sex_reason"] == "sexo_no_encontrado"


def test_b5_misma_pagina():
    s01 = extraer_demografia(["Edad: 40\nExámenes Resultado Unidad\nGlucosa 92 mg/dL\nSexo: Masculino"])
    assert s01["sex"] is None
    s02 = extraer_demografia(["Sexo: F\nPruebas Resultado Unidad\nGlucosa 92 mg/dL\nEdad: 65"])
    assert s02["edad_impresa"] is None and s02["sex"] == "female"
    s03 = extraer_demografia(["F. Nacimiento: 14/06/1985\nExámenes Resultado Unidad\nGlucosa 92 mg/dL\n"
                              "Fecha de toma: 11/09/24"])
    assert s03["age"] is None and s03["fecha_toma"] is None
    assert s03["age_reason"] == "falta_fecha_toma"


def test_f01_control_anterior_en_otra_pagina_no_es_la_toma():
    salida = extraer_demografia([
        "F. Nacimiento: 01/01/1985 Sexo: M\nToma de muestra: 03/03/2025\nExámenes Resultado Unidad\nGlucosa 92 mg/dL",
        "Control anterior\nFecha de toma: 25/09/2024\nGlucosa 88 mg/dL",
    ])
    # «Toma de muestra:» ahora se reconoce: la toma vigente es la del encabezado y la edad a esa fecha es 40.
    assert salida["fecha_toma"] == "2025-03-03"
    assert salida["age"] == 40
    assert salida["sex"] == "male"


def test_f02_sin_toma_en_el_encabezado_queda_null():
    salida = extraer_demografia([
        "F. Nacimiento: 01/01/1985 Sexo: M\nExámenes Resultado Unidad\nGlucosa 92 mg/dL\nControl anterior\n"
        "Fecha de toma: 25/09/2024"
    ])
    assert salida["fecha_toma"] is None and salida["age"] is None
    assert salida["age_reason"] == "falta_fecha_toma"


def test_f03_ingles_previous_no_es_la_toma():
    salida = extraer_demografia([
        "DOB: 1985-01-01 Sex: M\nTests Results Units\nGlucose 92 mg/dL",
        "Previous\nCollection date: 2024-09-25",
    ])
    assert salida["fecha_toma"] is None and salida["age"] is None


def test_f04_nacimiento_de_otra_persona_en_el_cuerpo_no_cuenta():
    salida = extraer_demografia([
        "Sexo: M\nFecha toma muestra: 03/03/2025\nExámenes Resultado Unidad\nGlucosa 92 mg/dL",
        "Datos del titular\nF. Nacimiento: 01/01/1960",
    ])
    assert salida["fecha_nacimiento"] is None and salida["age"] is None
    assert salida["age_reason"] == "falta_fecha_nacimiento"


@pytest.mark.parametrize("rotulo", ["Toma de muestra:", "F. Toma:", "Fecha toma muestra:", "Toma de Muestra :"])
def test_rotulos_de_toma(rotulo):
    salida = extraer_demografia([f"Fecha de Nac.: 14/06/1985\n{rotulo} 03/03/2025 08:12\nExamen Resultado Unidad"])
    assert salida["fecha_toma"] == "2025-03-03"
    assert salida["age"] == 39


@pytest.mark.parametrize("rotulo", ["Fecha Nac.:", "Fecha de Nac.:", "F. Nacimiento:", "Fecha de nacimiento:"])
def test_rotulos_de_nacimiento(rotulo):
    salida = extraer_demografia([f"{rotulo} 14/06/1985\nF. Toma: 03/03/25 8:12\nExamen Resultado Unidad"])
    assert salida["fecha_nacimiento"] == "1985-06-14"
    assert salida["age"] == 39


def test_una_direccion_del_membrete_no_abre_el_cuerpo():
    salida = extraer_demografia(["LABORATORIO EJEMPLO\nAv. Siempre Viva 742 Santiago\nSexo: F\n"
                                 "Fecha de nacimiento: 14/06/1985\nFecha toma muestra: 03/03/2025\n"
                                 "Examen Resultado Unidad\nGlucosa 92 mg/dL"])
    assert salida["sex"] == "female"
    assert salida["age"] == 39
