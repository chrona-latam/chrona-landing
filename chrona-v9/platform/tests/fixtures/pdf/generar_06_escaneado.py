"""Genera 06_escaneado.pdf: 01_limpio.pdf rasterizado, SOLO imagen, sin capa de texto.

Simula un informe fotografiado o escaneado. Usa solo el .venv del repo (pdfplumber/pypdfium2
para rasterizar, PIL y reportlab para armar el PDF). La salida es determinista: el lienzo de
reportlab se crea con ``invariant=1`` (sin fecha de creación ni ID aleatorio).

Uso (desde la raíz del repo):
    .venv/bin/python platform/tests/fixtures/pdf/generar_06_escaneado.py

Al terminar comprueba que pdfplumber no extrae texto ni caracteres del PDF generado.
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import pdfplumber
from PIL import Image
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

AQUI = Path(__file__).resolve().parent
ORIGEN = AQUI / "01_limpio.pdf"
DESTINO = AQUI / "06_escaneado.pdf"
RESOLUCION_DPI = 150


def rasterizar(origen: Path) -> list[tuple[Image.Image, float, float]]:
    paginas = []
    with pdfplumber.open(origen) as pdf:
        for page in pdf.pages:
            imagen = page.to_image(resolution=RESOLUCION_DPI).original.convert("L")
            paginas.append((imagen, float(page.width), float(page.height)))
    return paginas


def escribir_pdf_solo_imagen(paginas, destino: Path) -> None:
    lienzo = canvas.Canvas(str(destino), invariant=1)
    for imagen, ancho, alto in paginas:
        lienzo.setPageSize((ancho, alto))
        buffer = io.BytesIO()
        imagen.save(buffer, format="PNG", optimize=True)
        buffer.seek(0)
        lienzo.drawImage(ImageReader(buffer), 0, 0, width=ancho, height=alto)
        lienzo.showPage()
    lienzo.save()


def comprobar_sin_texto(destino: Path) -> None:
    with pdfplumber.open(destino) as pdf:
        for numero, page in enumerate(pdf.pages, start=1):
            texto = (page.extract_text() or "").strip()
            if texto or page.chars:
                raise SystemExit(f"{destino.name}: la página {numero} tiene capa de texto")
            if not page.images:
                raise SystemExit(f"{destino.name}: la página {numero} no tiene imagen")


def main() -> int:
    escribir_pdf_solo_imagen(rasterizar(ORIGEN), DESTINO)
    comprobar_sin_texto(DESTINO)
    print(f"{DESTINO.name}: solo imagen, sin capa de texto")
    return 0


if __name__ == "__main__":
    sys.exit(main())
