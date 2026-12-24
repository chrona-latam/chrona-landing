"""Formatos vistos en informes reales de laboratorio (2026-10-18), reproducidos con líneas ficticias.

Los informes originales no se copian al repositorio (datos de salud de personas reales); aquí solo queda la forma
de cada línea, con valores y encabezados inventados:
- flechas ↑ ↓ impresas con la fuente Symbol, que pdfplumber decodifica como «›» y «ﬂ»;
- la flecha impresa ANTES del resultado («Hematíes ↓ 3940000 /mm3»);
- rótulos con puntos («G.O.T. :»), con prefijo de sección («TIROIDES TSH:») y abreviados («Ancho Dist. Eritrocitario»);
- «Vol.Plaq.Medio» y «Antígeno CA 19-9», que no son plaquetas ni calcio;
- cabecera sin rótulos con sexo y edad («F      61a      AV0000 …»).
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "platform" / "backend"))

from demografia_pdf import extraer_demografia  # noqa: E402
from lector_filas import leer_filas  # noqa: E402
from pdf_parser import _parse_extracted_pages, _texto_pagina  # noqa: E402
from resolutor_marcadores import resolver  # noqa: E402


class _PaginaFalsa:
    def __init__(self, chars):
        self.chars = chars

    def extract_text(self):
        return "".join(char["text"] for char in self.chars)


def test_flechas_de_la_fuente_symbol_se_leen_como_flechas():
    chars = [{"text": t, "fontname": "Helvetica"} for t in "Glucosa mg/dL 104 "]
    chars += [{"text": "›", "fontname": "ABCDEF+Symbol"}, {"text": " ", "fontname": "Helvetica"},
              {"text": "ﬂ", "fontname": "Symbol"}, {"text": "›", "fontname": "Helvetica"}]
    assert _texto_pagina(_PaginaFalsa(chars)) == "Glucosa mg/dL 104 ↑ ↓›"


@pytest.mark.parametrize("linea,etiqueta,valor,bandera,referencia", [
    ("Hematíes ↓ 3940000 /mm3 4200000 - 5100000", "Hematíes", "3940000", "↓", "4200000 - 5100000"),
    ("Hematocrito ↓ 36.9 % 37 - 45", "Hematocrito", "36.9", "↓", "37 - 45"),
    ("Glucosa mg/dL 104 ↑ [ 70 - 99 ] [ 96 20/03/24 10:21 ] Enzimático. Cobas (Roche)",
     "Glucosa", "104", "↑", "70 - 99"),
    ("SGPT U/L 121 ↑ [ Hasta 50 ] [ 20 20/03/24 10:21 ] Enzimático UV", "SGPT", "121", "↑", "Hasta 50"),
    ("Triglicéridos mg/dL 277 ↑ 235 20/03/24 10:21 Enzimático", "Triglicéridos", "277", "↑", None),
    # Delante del número solo cuentan flechas y asterisco: una letra suelta puede ser parte del nombre.
    ("Vitamina H 5 mg/dL", "Vitamina H", "5", None, None),
])
def test_bandera_antes_o_despues_del_resultado(linea, etiqueta, valor, bandera, referencia):
    (fila,) = leer_filas([linea])
    assert (fila.etiqueta, fila.valor, fila.bandera, fila.referencia) == (etiqueta, valor, bandera, referencia)


@pytest.mark.parametrize("etiqueta,key", [
    ("G.O.T. :", "ast"), ("G.P.T. :", "alt"), ("G.G.T. :", "ggt"),
    ("TIROIDES TSH:", "tsh"), ("TIROIDES T4 LIBRE:", "free_t4"),
    ("Ancho Dist. Eritrocitario", "rdw"), ("Proteína Total :", "total_proteins"),
    # Sin cambios: «eritrocitario» sigue descartando el contenido intracelular de los demás analitos.
    ("Potasio eritrocitario", None), ("Folato eritrocitario", None),
    # «Colesterol» sin «total» sigue sin asumirse (etiquetas_resolutor.json).
    ("Colesterol :", None),
    ("Vol.Plaq.Medio", None), ("Antígeno CA 19-9 .", None), ("CA 125", None),
])
def test_rotulos_de_informes_reales(etiqueta, key):
    assert resolver(etiqueta)["key"] == key


def test_vol_plaq_medio_y_ca_19_9_no_generan_preguntas():
    salida = _parse_extracted_pages([
        "HEMOGRAMA\nPlaquetas 208000 /mm3 140000 - 440000\nVol.Plaq.Medio 9.70\n"
        "Antígeno CA 19-9 . U/mL 5.9 [ Hasta 34.0 ] [ ]\nCalcio : 9.68 mg/dL 8.6 - 10.2"
    ])
    assert salida["questions"] == []
    valores = {campo["key"]: campo["original_value"] for campo in salida["fields"] if campo.get("original_value")}
    assert valores == {"platelets": "208000", "calcium": "9.68"}


def test_bandera_impresa_llega_a_la_respuesta():
    salida = _parse_extracted_pages(["RESULTADO\nHematocrito ↓ 36.9 % 37 - 45\nGlucosa mg/dL 104 ↑ [ 70 - 99 ]"])
    campos = {campo["key"]: campo for campo in salida["fields"]}
    assert campos["hematocrit"]["lab_flag"] == "↓"
    assert campos["glucose"]["lab_flag"] == "↑"
    assert campos["glucose"]["lab_reference"]["texto"] == "70 - 99"


def test_cabecera_sin_rotulos_con_sexo_y_edad():
    salida = extraer_demografia([
        "LABORATORIO CLINICO\nPERSONA FICTICIA INGRESO: 01/02/2026 08:00:00\nF 61a AV0000 0000000000\n"
        "MUESTRA: Sang s/AC 01/02/2026 08:10\nRESULTADO DE EXAMENES\nGlucosa : 92 mg/dL 70 - 100"
    ])
    assert salida["sex"] == "female" and salida["sex_raw"] == "F"
    assert salida["edad_impresa"] == 61
    # Sin fecha de nacimiento no hay edad calculada: la persona la confirma.
    assert salida["age"] is None


def test_letra_y_edad_en_el_cuerpo_no_cuentan():
    salida = extraer_demografia(["Sexo: M\nExamen Resultado Unidad\nGlucosa 92 mg/dL\nF 61a"])
    assert salida["sex"] == "male" and salida["edad_impresa"] is None
