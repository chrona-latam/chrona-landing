from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import pdfplumber
import pytest

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "platform/tests/fixtures/pdf"
sys.path.insert(0, str(ROOT / "platform/backend"))
sys.path.insert(0, str(ROOT / "platform/tests/fixtures/ingesta_c"))

from capa_texto_pdf import detectar_capa_texto, MENSAJE_SIN_TEXTO
from generar_pdf import pdf_mixto, pdf_texto


@pytest.mark.parametrize("nombre", [
    "01_limpio", "02_abreviaturas", "03_unidades_SI", "04_dos_columnas",
    "05_multipagina", "07_trampas", "08_colisiones",
])
def test_fixtures_con_texto(nombre):
    resultado = detectar_capa_texto((FIXTURES / f"{nombre}.pdf").read_bytes())
    assert resultado["text_layer"] is True
    assert resultado["reason"] is None
    assert resultado["message"] is None
    assert all(p["text_layer"] for p in resultado["pages"])


def test_escaneado_con_aviso_exacto():
    resultado = detectar_capa_texto((FIXTURES / "06_escaneado.pdf").read_bytes())
    assert resultado == {
        "text_layer": False, "reason": "pdf_sin_texto", "message": MENSAJE_SIN_TEXTO,
        "pages": [{"page": 1, "text_layer": False, "alphanumeric_count": 0}],
    }


def test_mixto_no_oculta_la_pagina_imagen_y_no_cierra_pdf_del_llamador():
    contenido = pdf_mixto()
    with pdfplumber.open(io.BytesIO(contenido)) as pdf:
        assert pdf.pages[1].images
        assert not pdf.pages[1].chars
        resultado = detectar_capa_texto(pdf)
        assert not pdf.stream.closed
    assert resultado == detectar_capa_texto(contenido)
    assert resultado["text_layer"] is False
    assert resultado["message"] == MENSAJE_SIN_TEXTO
    assert [p["text_layer"] for p in resultado["pages"]] == [True, False]


@pytest.mark.parametrize("texto,esperado", [
    ("", False), ("Pagina 1", False), ("- . / " * 20, False),
    ("A" * 19, False), ("A" * 20, True),
])
def test_umbral_tecnico_por_pagina(texto, esperado):
    resultado = detectar_capa_texto(pdf_texto([texto]))
    assert resultado["text_layer"] is esperado


def test_no_se_promedia_el_texto_entre_paginas():
    resultado = detectar_capa_texto(pdf_texto(["Texto sintetico " * 50, "2"]))
    assert resultado["text_layer"] is False
    assert [p["text_layer"] for p in resultado["pages"]] == [True, False]


def test_salida_no_contiene_texto_del_documento():
    texto = "Paciente: PERSONA SINTETICA SECRETA RUT: 11.111.111-1"
    salida = json.dumps(detectar_capa_texto(pdf_texto([texto])))
    assert "PERSONA" not in salida
    assert "11.111.111-1" not in salida


def test_pdf_invalido_no_se_confunde_con_escaneado():
    with pytest.raises(Exception):
        detectar_capa_texto(b"esto no es un PDF")
