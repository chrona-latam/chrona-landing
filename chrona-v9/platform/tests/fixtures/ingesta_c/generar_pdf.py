"""PDFs exclusivamente sintéticos en memoria, sin archivos temporales."""
import io

from PIL import Image, ImageDraw
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas


def pdf_texto(paginas):
    salida = io.BytesIO()
    pdf = canvas.Canvas(salida, invariant=1)
    for texto in paginas:
        for indice, linea in enumerate(texto.splitlines()):
            pdf.drawString(40, 800 - indice * 18, linea)
        pdf.showPage()
    pdf.save()
    return salida.getvalue()


def pdf_mixto():
    salida = io.BytesIO()
    pdf = canvas.Canvas(salida, invariant=1)
    pdf.drawString(40, 800, "Laboratorio sintetico. Edad: 51 anos Sexo: F")
    pdf.drawString(40, 780, "Glucosa 92 mg/dL")
    pdf.showPage()
    imagen = Image.new("RGB", (600, 200), "white")
    ImageDraw.Draw(imagen).text((20, 20), "Glucosa 92 mg/dL - solo imagen sintetica", fill="black")
    pdf.drawImage(ImageReader(imagen), 40, 500, width=500, height=170)
    pdf.showPage()
    pdf.save()
    return salida.getvalue()
