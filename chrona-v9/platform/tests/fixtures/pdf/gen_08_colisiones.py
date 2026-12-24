# Fixture sintético 08_colisiones (datos ficticios): filas cuyo nombre CONTIENE el de otro analito con unidad
# compatible. Verdad: solo colesterol total, triglicéridos, HbA1c, hemoglobina y bilirrubina total tienen key;
# «no HDL», «VLDL», «glucosa post carga», «creatinina en orina», «sodio urinario» y «bilirrubina directa» NO se
# asignan a ninguna key (en particular, no-HDL y VLDL no son hdl ni ldl). No hay filas de HDL, LDL, glucosa en
# ayunas, creatinina sérica ni sodio sérico: un alias por substring produciría un valor incorrecto, no un conflicto.
# invariant=1: el PDF sale idéntico byte a byte en cada corrida (la Puerta 0 compara su sha256).
import sys
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.units import cm

OUT = sys.argv[1] if len(sys.argv) > 1 else "08_colisiones.pdf"
FILAS = ["LÍPIDOS",
         ("Colesterol total", "182", "mg/dL", "< 200"),
         ("Colesterol no HDL", "130", "mg/dL", "< 160"),
         ("Colesterol VLDL", "25", "mg/dL", "< 30"),
         ("Triglicéridos", "125", "mg/dL", "< 150"),
         "HEMATOLOGÍA Y GLICEMIA",
         ("Hemoglobina glicosilada", "5,4", "%", "4,0 - 5,6"),
         ("Hemoglobina", "13,5", "g/dL", "13,0 - 17,0"),
         ("Glucosa post carga (120 min)", "128", "mg/dL", "< 140"),
         "ORINA",
         ("Creatinina en orina", "95", "mg/dL", ""),
         ("Sodio urinario", "80", "mEq/L", ""),
         "PERFIL HEPÁTICO",
         ("Bilirrubina directa", "0,2", "mg/dL", "< 0,3"),
         ("Bilirrubina total", "0,7", "mg/dL", "0,2 - 1,2")]

c = canvas.Canvas(OUT, pagesize=A4, invariant=1)
c.setFont("Helvetica-Bold", 14); c.drawString(2 * cm, 27.5 * cm, "LABORATORIO COLISIONES DEMO")
c.setFont("Helvetica", 9)
c.drawString(2 * cm, 26.8 * cm, "Paciente: PACIENTE FICTICIO DE PRUEBA   RUT: 11.111.111-1")
c.drawString(2 * cm, 26.3 * cm, "Edad: 58 años   Sexo: Masculino   Fecha toma muestra: 14/03/2026")
y = 24.5
cols = (2, 8.5, 11.5, 14)
c.setFont("Helvetica-Bold", 9)
for x, h in zip(cols, ("Examen", "Resultado", "Unidad", "Valor de referencia")):
    c.drawString(x * cm, y * cm, h)
y -= 0.55
for fila in FILAS:
    if isinstance(fila, str):
        c.setFont("Helvetica-Bold", 9); c.drawString(cols[0] * cm, y * cm, fila); c.setFont("Helvetica", 9)
    else:
        c.setFont("Helvetica", 9)
        for x, v in zip(cols, fila):
            c.drawString(x * cm, y * cm, v)
    y -= 0.5
c.save()
