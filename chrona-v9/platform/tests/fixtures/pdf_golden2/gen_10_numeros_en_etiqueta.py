# Fixture sintético 10_numeros_en_etiqueta (datos ficticios, sin paciente): filas cuyo nombre o unidad CONTIENE un
# número que no es el resultado: «(FT4)», «T4», «25-OH», «A1c», «B12», «x 10^6/µL», «10^3/µL». Regla (decisión del
# usuario del 2026-10-07): un número que forma parte de la etiqueta o de la unidad nunca es un valor.
# Verdad (truth.json de esta carpeta): free_t4 1.21, vitamin_d_25oh 27.3, hba1c 5.4, rbc 5.12, platelets 250, wbc 7.4
# y el adicional vitamin_b12 450. Ninguna fila trae rango de referencia ni bandera. Los valores son datos de prueba
# (los de 09 y 07 donde existen), no referencias clínicas.
# Tabla 1: la unidad va ANTES del resultado (como en 09). Tabla 2: el resultado va antes de la unidad.
# invariant=1: el PDF sale idéntico byte a byte en cada corrida (la puerta compara su sha256).
import sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.units import cm

OUT = sys.argv[1] if len(sys.argv) > 1 else "10_numeros_en_etiqueta.pdf"
UNIDAD_PRIMERO = [("T4 libre (FT4)", "ng/dL", "1.21"),
                  ("Vitamina D 25-OH", "ng/mL", "27.3"),
                  ("Hemoglobina glicosilada A1c", "%", "5.4"),
                  ("Vitamina B12", "pg/mL", "450"),
                  ("Recuento de eritrocitos", "x 10^6/µL", "5.12"),
                  ("Recuento de plaquetas", "10^3/µL", "250")]
RESULTADO_PRIMERO = [("Recuento de leucocitos", "7.4", "x 10^3/µL")]

c = canvas.Canvas(OUT, pagesize=A4, invariant=1)
c.setFont("Helvetica-Bold", 14); c.drawString(2 * cm, 27.5 * cm, "LABORATORIO NUMEROS DEMO")
c.setFont("Helvetica", 9)
c.drawString(2 * cm, 26.8 * cm, "Documento sintético de prueba: números dentro de etiquetas y unidades (sin datos de paciente)")
y = 25.0
for encabezado, filas in ((("Examen", "Unidad", "Resultado"), UNIDAD_PRIMERO),
                          (("Examen", "Resultado", "Unidad"), RESULTADO_PRIMERO)):
    cols = (2, 9.5, 13)
    c.setFont("Helvetica-Bold", 9)
    for x, h in zip(cols, encabezado):
        c.drawString(x * cm, y * cm, h)
    c.setFont("Helvetica", 9)
    for fila in filas:
        y -= 0.5
        for x, v in zip(cols, fila):
            c.drawString(x * cm, y * cm, v)
    y -= 1.2
c.save()
