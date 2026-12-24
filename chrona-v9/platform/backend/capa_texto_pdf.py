"""Diagnóstico local de texto extraíble; no hace OCR ni conserva texto."""
from __future__ import annotations

import io

import pdfplumber


# Umbral técnico, no clínico: descarta páginas con solo número o pie breve.
MIN_CARACTERES_ALFANUMERICOS = 20
MENSAJE_SIN_TEXTO = (
    "Este PDF parece una foto o un escaneo. Pide el PDF digital a tu laboratorio "
    "o ingresa los valores a mano."
)


def detectar_capa_texto(pdf: bytes | bytearray | memoryview | pdfplumber.pdf.PDF) -> dict:
    """Acepta un buffer o PDF abierto. False si alguna página tiene <20 alfanuméricos.

    El llamador conserva la propiedad de un PDF abierto. Los errores de lectura
    se propagan: un documento inválido no se clasifica como escaneo.
    """
    if isinstance(pdf, (bytes, bytearray, memoryview)):
        with pdfplumber.open(io.BytesIO(pdf)) as document:
            return _diagnosticar(document)
    return _diagnosticar(pdf)


def _diagnosticar(pdf: pdfplumber.pdf.PDF) -> dict:
    paginas = []
    for numero, pagina in enumerate(pdf.pages, 1):
        texto = pagina.extract_text() or ""
        cantidad = sum(caracter.isalnum() for caracter in texto)
        paginas.append({
            "page": numero,
            "text_layer": cantidad >= MIN_CARACTERES_ALFANUMERICOS,
            "alphanumeric_count": cantidad,
        })
    suficiente = bool(paginas) and all(p["text_layer"] for p in paginas)
    return {
        "text_layer": suficiente,
        "reason": None if suficiente else "pdf_sin_texto",
        "message": None if suficiente else MENSAJE_SIN_TEXTO,
        "pages": paginas,
    }
