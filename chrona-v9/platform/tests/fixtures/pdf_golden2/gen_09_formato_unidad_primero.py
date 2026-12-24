"""Genera 09_formato_unidad_primero.pdf: informe de laboratorio SINTÉTICO.

Imita la DISPOSICIÓN de un informe real chileno (columna de unidad ANTES del
resultado, doble unidad en una segunda fila, resultado anterior con fecha,
columna de método, analitos repetidos entre páginas, índices y notas con
números) pero TODOS los datos son inventados: nombre, RUT, fechas, valores,
médicos y laboratorio. No contiene marcas ni logos de ningún prestador real.

Los valores son datos de prueba, no referencias clínicas.
Uso:  python3 gen_09_formato_unidad_primero.py  [carpeta_salida]

Copia del generador entregado por el usuario el 2026-10-07 (orquesta/olas/ingesta/fixture_09/). Único cambio:
invariant=1 en el canvas, para que el PDF salga idéntico byte a byte en cada corrida (la puerta fija su sha256).
"""
import json
import sys
from pathlib import Path

from reportlab.lib.colors import white, black, HexColor
from reportlab.lib.pagesizes import letter
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

FONT_DIR = "/usr/share/fonts/truetype/dejavu/"
pdfmetrics.registerFont(TTFont("S", FONT_DIR + "DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("SB", FONT_DIR + "DejaVuSans-Bold.ttf"))
pdfmetrics.registerFont(TTFont("SI", FONT_DIR + "DejaVuSans-Oblique.ttf"))

W, H = letter
GRIS = HexColor("#666666")

# --- Encabezado del paciente (todo inventado) -------------------------------
PACIENTE = {
    "nombre": "PRUEBA SINTETICA, PACIENTE FICTICIO",
    "rut": "11111111-1",
    "nacimiento": "14/06/1985",
    "sexo": "M",
    "procedencia": "Sede Ficticia Centro",
    "medico": "MEDICO, FICTICIO",
    "orden": "SP0000000001",
    "muestra_n": "00000001",
    "fecha_atencion": "03/03/25",
}
TOMA = "03/03/25 8:12"
ANTERIOR = "11/09/24 09:05"
ANTERIOR_CORTA = "11/09/24"
IMPRESION = "2 de octubre de 2026"
TOTAL_PAG = 9

X_EXAMEN, X_UNIDAD, X_RES, X_FLECHA = 42, 128, 192, 222
X_REF, X_ANT, X_FECHA, X_METODO = 248, 326, 360, 440


def blanco(c, x, y, txt):
    """Texto invisible (blanco), como el relleno 'mmm' / '.' del informe real."""
    c.setFillColor(white)
    c.setFont("S", 4)
    c.drawString(x, y, txt)
    c.setFillColor(black)


def encabezado(c, pag, recepcion, validacion, validado_por):
    c.setFont("SB", 11)
    c.drawString(42, H - 50, "Laboratorio Clínico Ficticio")
    c.setFont("S", 7)
    c.setFillColor(GRIS)
    c.drawRightString(W - 42, H - 50, "Documento sintético de prueba · datos inventados")
    c.setFillColor(black)
    y = H - 80
    filas = [
        ("Nombre", PACIENTE["nombre"]),
        ("RUT - Pasaporte", PACIENTE["rut"] + "   -"),
        ("F. Nacimiento", PACIENTE["nacimiento"]),
        ("Procedencia", PACIENTE["procedencia"]),
        ("Médico Solicitante", PACIENTE["medico"]),
    ]
    for i, (k, v) in enumerate(filas):
        c.setFont("SB" if i == 0 else "S", 7.5)
        c.drawString(42, y, k)
        c.drawString(118, y, ": " + v)
        if k == "F. Nacimiento":
            c.drawString(190, y, "Sexo:  " + PACIENTE["sexo"])
        y -= 9
    der = [("Nº Orden de Atención", PACIENTE["orden"]),
           ("Nº de Muestra", PACIENTE["muestra_n"]),
           ("Fecha O.Atención", PACIENTE["fecha_atencion"])]
    yy = H - 80
    for k, v in der:
        c.setFont("S", 7.5)
        c.drawString(345, yy, k)
        c.drawString(445, yy, ": " + v)
        yy -= 9
    c.setStrokeColor(GRIS)
    c.line(42, y - 2, W - 42, y - 2)
    y -= 14
    bloque = [("Muestra", "Sangre"), ("Fecha Toma de Muestra", TOMA),
              ("Fecha Recepción Laboratorio", recepcion), ("Fecha Validación", validacion)]
    der2 = [("Médico Jefe:", "Dr. Nombre Ficticio"), ("Laboratorio:", "Bioquímica Ficticia"),
            ("Validado por:", validado_por)]
    for i, (k, v) in enumerate(bloque):
        c.setFont("S", 7.5)
        c.drawString(42, y, k)
        c.drawString(165, y, ": " + v)
        if 1 <= i <= 3:
            kk, vv = der2[i - 1]
            c.drawRightString(410, y, kk)
            c.drawString(414, y, vv)
        y -= 9
    blanco(c, 42, y + 2, ".")
    c.line(42, y, W - 42, y)
    return y - 6


def pie(c, pag):
    c.setFont("SI", 6.5)
    c.drawString(42, 70, "Nota: Todo resultado de examen debe ser interpretado en el contexto clínico del paciente")
    c.setFont("S", 6.5)
    c.drawString(42, 62, "Fecha Impresión:     " + IMPRESION)
    c.drawRightString(W - 42, 62, f"Página:{pag}/{TOTAL_PAG}")
    c.setFillColor(GRIS)
    c.drawString(42, 48, "Laboratorio Clínico Ficticio · documento sintético para pruebas de software")
    c.setFillColor(black)


def cabecera_tabla(c, y, con_metodo=True, con_ref=True, con_unidad=True):
    c.setFont("S", 7)
    if con_unidad:
        c.drawString(X_UNIDAD, y + 8, "Unidad de")
    if con_ref:
        c.drawString(X_REF + 12, y + 8, "Intervalo de")
    c.drawString(X_ANT + 10, y + 8, "Resultado Anterior")
    c.setFont("SB", 7.5)
    c.drawString(X_EXAMEN, y, "Examen")
    c.setFont("S", 7)
    if con_unidad:
        c.drawString(X_UNIDAD, y, "Medida")
    c.setFont("SB", 7.5)
    c.drawString(X_RES, y, "Resultado")
    c.setFont("S", 7)
    if con_ref:
        c.drawString(X_REF + 14, y, "Referencia")
    c.drawString(X_ANT, y, "Valor   Fecha  Hora")
    if con_metodo:
        c.drawString(X_METODO + 40, y, "Método")
    c.line(42, y - 4, W - 42, y - 4)
    blanco(c, 42, y - 10, "mmm")
    return y - 20


def fila(c, y, examen, unidad, valor, ref, ant, metodo="", flecha="",
         unidad2=None, valor2=None, ref2=None):
    c.setFont("SB", 7.5)
    c.drawString(X_EXAMEN, y, examen)
    c.setFont("S", 7.5)
    if unidad:
        c.drawString(X_UNIDAD, y, unidad)
    c.setFont("SB", 7.5)
    c.drawString(X_RES, y, valor)
    if flecha:
        c.setFont("S", 8)
        c.drawString(X_FLECHA, y, flecha)
    c.setFont("S", 7.5)
    if ref:
        c.drawString(X_REF, y, ref)
    if ant is not None:
        c.drawString(X_ANT, y, f"[ {ant}" if ant else "[")
        c.drawString(X_FECHA, y, (ANTERIOR + " ]") if ant else "]")
    if metodo:
        c.setFont("SI", 6.5)
        c.drawString(X_METODO, y, metodo)
    if unidad2:
        y -= 8
        blanco(c, X_EXAMEN, y, ".")
        c.setFont("SI", 6.5)
        c.drawString(X_UNIDAD, y, unidad2)
        c.drawString(X_RES, y, valor2)
        if ref2:
            c.drawString(X_REF, y, ref2)
        if ant:
            blanco(c, X_ANT, y, f"[ {valor2} {ANTERIOR_CORTA} ]")
    return y - 15


# key, valor, unidad, rango impreso (texto), min, max, tipo, bandera impresa, (unidad SI, valor SI)
PRINCIPALES = [
    ("glucose", 91, "mg/dL", "70 - 99", 70, 99, "intervalo", None, ("mmol/L", 5.05)),
    ("ast", 24, "U/L", "Hasta 50", None, 50, "hasta", None, ("ukat/L", 0.40)),
    ("alt", 31, "U/L", "Hasta 50", None, 50, "hasta", None, ("ukat/L", 0.52)),
    ("ggt", 22, "U/L", "Hasta 60", None, 60, "hasta", None, ("ukat/L", 0.37)),
    ("alkaline_phosphatase", 72, "U/L", "45 - 115", 45, 115, "intervalo", None, ("ukat/L", 1.20)),
    ("total_cholesterol", 198, "mg/dL", "Menor a 200", None, 200, "menor_a", None, ("mmol/L", 5.12)),
    ("bilirubin", 0.71, "mg/dL", "Hasta 1.0", None, 1.0, "hasta", None, ("umol/L", 12.1)),
    ("albumin", 4.4, "g/dL", "3.5 - 5.0", 3.5, 5.0, "intervalo", None, ("g/L", 44)),
    ("bun", 13.2, "mg/dL", "8.0 - 25.0", 8.0, 25.0, "intervalo", None, ("mmol/L", 4.7)),
    ("uric_acid", 6.2, "mg/dL", "3.6 - 8.5", 3.6, 8.5, "intervalo", None, ("umol/L", 369)),
    ("calcium", 9.6, "mg/dL", "8.5 - 10.5", 8.5, 10.5, "intervalo", None, ("mmol/L", 2.40)),
    ("phosphorus", 3.4, "mg/dL", "2.5 - 4.5", 2.5, 4.5, "intervalo", None, ("mmol/L", 1.10)),
    ("creatinine", 0.94, "mg/dL", "0.70 - 1.20", 0.70, 1.20, "intervalo", None, ("umol/L", 83)),
    ("triglycerides", 168, "mg/dL", None, None, None, "sin_rango", "alto", ("mmol/L", 1.90)),
    ("hdl", 52, "mg/dL", None, None, None, "sin_rango", None, ("mmol/L", 1.34)),
    ("ldl", 112, "mg/dL", None, None, None, "sin_rango", "alto", ("mmol/L", 2.90)),
    ("tsh", 1.85, "uUI/mL", "0.27 - 4.20", 0.27, 4.20, "intervalo", None, None),
    ("free_t4", 1.21, "ng/dL", "0.93 - 1.70", 0.93, 1.70, "intervalo", None, None),
    ("vitamin_d_25oh", 27.3, "ng/mL", "20 - 50", 20, 50, "intervalo", None, None),
    ("rbc", 5.12, "x10^6/uL", "4.50 - 5.90", 4.50, 5.90, "intervalo", None, None),
    ("hemoglobin", 15.1, "g/dL", "13.5 - 17.5", 13.5, 17.5, "intervalo", None, None),
    ("hematocrit", 45.2, "%", "41.0 - 53.0", 41.0, 53.0, "intervalo", None, None),
    ("mcv", 87.6, "fL", "80.0 - 100.0", 80.0, 100.0, "intervalo", None, None),
    ("rdw", 12.7, "%", "11.6 - 14.6", 11.6, 14.6, "intervalo", None, None),
    ("wbc", 7.4, "x10^3/uL", "4.5 - 11.0", 4.5, 11.0, "intervalo", None, None),
    ("neutrophil_pct", 58.2, "%", "50.0 - 70.0", 50.0, 70.0, "intervalo", None, None),
    ("lymphocyte_pct", 31.1, "%", "25.0 - 40.0", 25.0, 40.0, "intervalo", None, None),
    ("monocyte_pct", 7.6, "%", "4.0 - 12.0", 4.0, 12.0, "intervalo", None, None),
    ("platelets", 250, "x10^3/uL", "140 - 400", 140, 400, "intervalo", None, None),
]
ADICIONALES = [
    ("ldh", 180, "U/L", "135 - 225", 135, 225, "intervalo", None, ("ukat/L", 3.00)),
    ("total_proteins", 7.1, "g/dL", "6.0 - 8.0", 6.0, 8.0, "intervalo", None, ("g/L", 71)),
    ("direct_bilirubin", 0.21, "mg/dL", "Hasta 0.3", None, 0.3, "hasta", None, ("umol/L", 3.59)),
    ("inr", 1.0, "", None, None, None, "sin_rango", None, None),
    ("vldl", 34, "mg/dL", None, None, None, "sin_rango", None, ("mmol/L", 0.88)),
]


def _esperados(filas):
    out = {}
    for key, v, u, txt, lo, hi, tipo, bandera, si in filas:
        out[key] = {
            "valor": v, "unidad": u,
            "rango_laboratorio": None if tipo == "sin_rango" else
            {"texto": txt, "min": lo, "max": hi, "tipo": tipo},
            "bandera_laboratorio": bandera,
            "fila_unidad_si": None if si is None else {"unidad": si[0], "valor": si[1]},
        }
    return out


def generar(salida: Path):
    salida.mkdir(parents=True, exist_ok=True)
    pdf = salida / "09_formato_unidad_primero.pdf"
    c = canvas.Canvas(str(pdf), pagesize=letter, invariant=1)
    c.setTitle("Informe sintetico de prueba")

    # Página 1: cualitativos (no deben asignarse a ningún marcador)
    y = encabezado(c, 1, "03/03/25 15:09", "04/03/25 16:18", "TM Ficticio Uno")
    y = cabecera_tabla(c, y, con_metodo=False, con_ref=False, con_unidad=False)
    c.setFont("SB", 7.5); c.drawString(42, y, "Ac. Anti DNA")
    c.drawString(X_RES + 20, y, "Negativo a dilucion 1/10"); y -= 12
    c.setFont("S", 7); c.drawString(42, y, "Nota: Dilución de Tamizaje 1/10"); y -= 10
    c.setFont("SI", 6.5); c.drawString(42, y, "Método:  Inmunofluorescencia indirecta."); y -= 16
    c.setFont("SB", 7.5); c.drawString(42, y, "Ac. Antinucleares (ANA)"); y -= 9
    c.setFont("S", 7.5); c.drawString(110, y, "Patrón")
    c.setFont("SB", 7.5); c.drawString(X_RES + 20, y, "Negativo a dilucion 1/80")
    pie(c, 1); c.showPage()

    # Página 2: bioquímica con doble unidad
    y = encabezado(c, 2, "03/03/25 14:32", "03/03/25 16:56", "TM Ficticio Dos")
    y = cabecera_tabla(c, y)
    m = "Enzimático. Analizador X"
    filas2 = [
        ("Glucosa", "mg/dL", "91", "[  70  -  99 ]", "88", m, "", "mmol/L", "5.05", "[ 3.89 - 5.49 ]"),
        ("SGOT", "U/L", "24", "[ Hasta   50 ]", "22", m, "", "ukat/L", "0.40", "[ Hasta  0.84 ]"),
        ("LDH", "U/L", "180", "[ 135  -  225 ]", "171", "Cinético UV. Analizador X", "", "ukat/L", "3.00", "[ 2.25 - 3.76 ]"),
        ("Fosf. Alcalinas", "U/L", "72", "[  45  -  115 ]", "70", m, "", "ukat/L", "1.20", "[ 0.75 - 1.92 ]"),
        ("Colesterol Total", "mg/dL", "198", "[ Menor a 200 ]", "205", m, "", "mmol/L", "5.12", "[ Menor a 5.18 ]"),
        ("Bilirrubina Total", "mg/dL", "0.71", "[ Hasta  1.0 ]", "0.66", "Colorimétrico. Analizador X", "", "umol/L", "12.1", "[ Hasta 17.1 ]"),
        ("Proteinas Totales", "g/dL", "7.1", "[ 6.0  -  8.0 ]", "7.0", "Colorimétrico. Analizador X", "", "g/L", "71", "[  60  -  80 ]"),
        ("Albúmina", "g/dL", "4.4", "[ 3.5  -  5.0 ]", "4.5", "Colorimétrico. Analizador X", "", "g/L", "44", "[  35  -  50 ]"),
        ("Nitrógeno Ureico", "mg/dL", "13.2", "[ 8.0  - 25.0 ]", "12.1", "Cinético UV. Analizador X", "", "mmol/L", "4.7", "[ 2.9 - 8.9 ]"),
        ("Urea", "g/L", "0.28", "[ 0.17 - 0.54 ]", "0.26", "Cinético UV. Analizador X", "", "mmol/L", "4.66", "[ 2.8 - 9.0 ]"),
        ("Acido Urico", "mg/dL", "6.2", "[ 3.6  -  8.5 ]", "5.9", m, "", "umol/L", "369", "[ 214 - 506 ]"),
        ("Calcio", "mg/dL", "9.6", "[ 8.5  - 10.5 ]", "9.4", "Colorimétrico. Analizador X", "", "mmol/L", "2.40", "[ 2.12 - 2.62 ]"),
        ("Fósforo", "mg/dL", "3.4", "[ 2.5  -  4.5 ]", "3.1", m, "", "mmol/L", "1.10", "[ 0.81 - 1.45 ]"),
    ]
    for f in filas2:
        y = fila(c, y, *f[:7], unidad2=f[7], valor2=f[8], ref2=f[9])
    pie(c, 2); c.showPage()

    # Página 3: pruebas hepáticas (SGOT, FA y bilirrubina se repiten con el mismo valor)
    y = encabezado(c, 3, "03/03/25 14:32", "03/03/25 16:56", "TM Ficticio Dos")
    y = cabecera_tabla(c, y)
    c.setFont("SB", 8); c.drawString(42, y, "PRUEBAS HEPÁTICAS COMPLETAS"); y -= 15
    y = fila(c, y, "SGOT", "U/L", "24", "[ Hasta   50 ]", "22", m, "", "ukat/L", "0.40", "[ Hasta  0.84 ]")
    y = fila(c, y, "SGPT", "U/L", "31", "[ Hasta   50 ]", "28", m, "", "ukat/L", "0.52", "[ Hasta  0.84 ]")
    y = fila(c, y, "Ind. SGOT/SGPT", "", "0.77", "[ 0.8  -  1.5 ]", "0.79", "Fórmula", "↓")
    y = fila(c, y, "GGT", "U/L", "22", "[ Hasta   60 ]", "20", m, "", "ukat/L", "0.37", "[ Hasta  1.00 ]")
    y = fila(c, y, "Fosf. Alcalinas", "U/L", "72", "[  45  -  115 ]", "70", m, "", "ukat/L", "1.20", "[ 0.75 - 1.92 ]")
    y = fila(c, y, "Bilirrubina Total", "mg/dL", "0.71", "[ Hasta  1.0 ]", "0.66", "Colorimétrico. Analizador X", "", "umol/L", "12.1", "[ Hasta 17.1 ]")
    y = fila(c, y, "Bilirrubina Directa", "mg/dL", "0.21", "[ Hasta  0.3 ]", "0.19", "Colorimétrico. Analizador X", "", "umol/L", "3.59", "[ Hasta 5.13 ]")
    c.setFont("SB", 7.5); c.drawString(42, y, "Tiempo de")
    c.setFont("S", 7.5); c.drawString(X_UNIDAD, y, "%")
    c.setFont("SB", 7.5); c.drawString(X_RES, y, "98")
    c.setFont("S", 7.5); c.drawString(X_REF, y, "[  70  -  120 ]")
    c.drawString(X_ANT, y, "[ 101"); c.drawString(X_FECHA, y, ANTERIOR + " ]")
    c.setFont("SI", 6.5); c.drawString(X_METODO, y, "Coagulométrico")
    y -= 8; c.setFont("SB", 7.5); c.drawString(42, y, "Protrombina"); y -= 9
    c.drawString(42, y, "INR"); c.drawString(X_RES, y, "1.0")
    c.setFont("S", 7.5); c.drawString(X_ANT, y, "[ 1.0"); c.drawString(X_FECHA, y, ANTERIOR + " ]")
    y -= 9; c.setFont("S", 7); c.drawString(42, y, "(INR : International Normalized Ratio)"); y -= 18
    c.line(42, y + 8, W - 42, y + 8)
    y = fila(c, y, "Indice FIB-4", "", "0.67", "[ Ver Tabla ]", "0.61", "Fórmula")
    c.setFont("S", 7)
    for a, b in [("< 1.30", "Interpretación A"), ("1.30 - 2.67", "Interpretación B"), ("> 2.67", "Interpretación C")]:
        c.drawString(160, y, a); c.drawString(300, y, b); y -= 9
    y -= 6
    c.drawString(42, y, "Nota 1: Los puntos de corte de la tabla son de un texto de referencia ficticio."); y -= 9
    c.drawString(42, y, "Nota 2: El cálculo del Índice FIB-4 requiere de la SGOT, SGPT, Recuento de Plaquetas y se aplica a individuos mayores"); y -= 9
    c.drawString(42, y, "de 18 años.")
    pie(c, 3); c.showPage()

    # Página 4: perfil lipídico (sin columna de referencia) + tabla de referencia con "años"
    y = encabezado(c, 4, "03/03/25 15:08", "03/03/25 16:56", "TM Ficticio Dos")
    c.setFont("SB", 8); c.drawCentredString(W / 2, y - 4, "PERFIL LIPIDICO"); y -= 22
    y = cabecera_tabla(c, y, con_ref=False)
    lip = [("Colesterol Total", "198", "", "205", "5.12"),
           ("Triglicéridos", "168", "↑", "151", "1.90"),
           ("Colesterol HDL", "52", "", "49", "1.34"),
           ("Colesterol LDL Calculado", "112", "↑", "126", "2.90"),
           ("Colesterol VLDL Calculado", "34", "", "30", "0.88"),
           ("Colesterol No-HDL", "146", "", "156", "3.78")]
    for ex, v, fl, ant, v2 in lip:
        c.setFont("SB", 7.5); c.drawString(42, y, ex)
        c.setFont("S", 7.5); c.drawString(X_UNIDAD + 30, y, "mg/dL")
        c.setFont("SB", 7.5); c.drawString(X_RES + 30, y, v)
        if fl:
            c.setFont("S", 8); c.drawString(X_FLECHA + 30, y, fl)
        c.setFont("S", 7.5); c.drawString(X_ANT, y, ant); c.drawString(X_FECHA + 10, y, ANTERIOR)
        c.setFont("SI", 6.5); c.drawString(X_METODO, y, "Fórmula" if "Calculado" in ex or "No-HDL" in ex else "Enzimático. Analizador X")
        y -= 8; c.drawString(X_UNIDAD + 30, y, "mmol/L"); c.drawString(X_RES + 30, y, v2); y -= 15
    c.line(42, y + 6, W - 42, y + 6); y -= 6
    c.setFont("S", 7); c.drawCentredString(W / 2, y, "Valores de Referencia del Perfil Lipídico Adulto (>=20 años)"); y -= 14
    c.drawString(160, y, "Bajo     Deseable     Límite alto     Alto"); y -= 9
    for nombre, vals in [("Colesterol Total  (mg/dL)", "-      < 200       200 - 239     >= 240"),
                         ("Triglicéridos      (mg/dL)", "-      < 150       150 - 199     200 - 499"),
                         ("HDL Colesterol   (mg/dL)", "< 40   >= 60        -              -"),
                         ("LDL Colesterol   (mg/dL)", "-      < 100       130 - 159     160 - 189")]:
        c.drawString(60, y, nombre); c.drawString(160, y, vals); y -= 9
    y -= 4
    c.drawString(42, y, "[1]Limitaciones en el cálculo del LDL y VLDL Colesterol: Triglicéridos > 400 mg/dL.")
    pie(c, 4); c.showPage()

    # Página 5: creatinina + eGFR + resultados anteriores
    y = encabezado(c, 5, "03/03/25 15:08", "03/03/25 16:51", "TM Ficticio Tres")
    y = cabecera_tabla(c, y)
    y = fila(c, y, "Creatinina", "mg/dL", "0.94", "[ 0.70 - 1.20 ]", "0.97", "Colorimétrico. Analizador X", "",
             "umol/L", "83", "[  62  -  106 ]")
    c.setFont("SB", 7.5); c.drawString(42, y, "Filtrado Glomerular Estimado (GFR) por:"); y -= 12
    c.drawString(42, y, "CKD-EPI (IDMS*)"); c.setFont("S", 7); c.drawString(110, y, "mL/min/1.73 m2")
    c.setFont("SB", 7.5); c.drawString(170, y, "106"); y -= 14
    c.setFont("SI", 6.5); c.drawString(42, y, "* Creatinina estandarizada contra método de referencia (IDMS)."); y -= 16
    c.setFont("S", 7.5); c.drawString(110, y, "Resultados Anteriores Creatinina (mg/dL)"); y -= 9
    c.drawString(110, y, "(No incluye Valor actual)"); y -= 12
    c.drawString(112, y, "11/09/24  0.97")
    pie(c, 5); c.showPage()

    # Página 6: confidencial
    encabezado(c, 6, "03/03/25 15:04", "03/03/25 16:43", "TM Ficticio Cuatro")
    c.setFont("S", 7.5); c.drawString(42, H - 190, "Examen Confidencial. No disponible en página WEB")
    pie(c, 6); c.showPage()

    # Página 7: tiroides (sin doble unidad)
    y = encabezado(c, 7, "03/03/25 15:08", "03/03/25 16:51", "TM Ficticio Tres")
    y = cabecera_tabla(c, y, con_metodo=False)
    y = fila(c, y, "Hormona Estimulante de la Tiroides (TSH)", "", "", "", None)
    y += 15
    c.setFont("S", 7.5); c.drawString(X_UNIDAD + 90, y, "uUI/mL")
    c.setFont("SB", 7.5); c.drawString(X_RES + 70, y, "1.85")
    c.setFont("S", 7.5); c.drawString(X_REF + 60, y, "[ 0.27  -  4.20 ]")
    c.drawString(X_ANT + 60, y, "[ 1.92   " + ANTERIOR + " ]"); y -= 14
    c.setFont("SI", 6.5); c.drawString(42, y, "Método :  ECLIA. Analizador X."); y -= 18
    c.setFont("SB", 7.5); c.drawString(42, y, "Tiroxina Libre (FT4)")
    c.setFont("S", 7.5); c.drawString(X_UNIDAD + 90, y, "ng/dL")
    c.setFont("SB", 7.5); c.drawString(X_RES + 70, y, "1.21")
    c.setFont("S", 7.5); c.drawString(X_REF + 60, y, "[ 0.93  -  1.70 ]")
    c.drawString(X_ANT + 60, y, "[                    ]"); y -= 14
    c.setFont("SI", 6.5); c.drawString(42, y, "Método :  ECLIA. Analizador X")
    pie(c, 7); c.showPage()

    # Página 8: vitamina D
    y = encabezado(c, 8, "03/03/25 15:08", "03/03/25 18:52", "TM Ficticio Dos")
    y = cabecera_tabla(c, y, con_metodo=False)
    c.setFont("SB", 7.5); c.drawString(42, y, "25-OH-Vitamina D")
    c.setFont("S", 7.5); c.drawString(X_UNIDAD + 90, y, "ng/mL")
    c.setFont("SB", 7.5); c.drawString(X_RES + 70, y, "27.3")
    c.setFont("S", 7.5); c.drawString(X_REF + 60, y, "[  20   -   50  ]")
    c.drawString(X_ANT + 60, y, "[ 24.8   " + ANTERIOR + " ]"); y -= 14
    c.setFont("SI", 6.5); c.drawString(42, y, "Método :  Inmunoensayo. Analizador X")
    pie(c, 8); c.showPage()

    # Página 9: hemograma (leucocitos sin corchetes, recuentos absolutos R.A.)
    y = encabezado(c, 9, "03/03/25 14:32", "03/03/25 15:45", "TM Ficticio Cinco")
    c.setFont("SB", 8); c.drawCentredString(W / 2, y - 4, "HEMOGRAMA - VHS"); y -= 22
    y = cabecera_tabla(c, y, con_metodo=False)

    def hrow(y, ex, un, v, ref, ant, fl="", corchetes=True):
        c.setFont("SB", 7.5); c.drawString(42, y, ex)
        c.setFont("S", 7.5); c.drawString(X_UNIDAD + 36, y, un)
        c.setFont("SB", 7.5); c.drawString(X_RES + 26, y, v)
        if fl:
            c.setFont("S", 8); c.drawString(X_FLECHA + 30, y, fl)
        c.setFont("S", 7.5)
        c.drawString(X_REF + 26, y, f"[ {ref} ]" if corchetes else ref)
        if ant:
            c.drawString(X_ANT + 50, y, ant); c.drawString(X_ANT + 80, y, ANTERIOR)
        return y - 9

    for r in [("Eritrocitos", "x 10^6/µL", "5.12", "4.50  -  5.90", "5.03"),
              ("Hemoglobina", "g/dL", "15.1", "13.5  -  17.5", "14.8"),
              ("Hematocrito", "%", "45.2", "41.0  -  53.0", "44.1"),
              ("VCM", "fL", "87.6", "80.0  -  100.0", "88.0"),
              ("HCM", "pg", "29.5", "26.0  -  34.0", "29.4"),
              ("CHCM", "g/dL", "33.4", "31.0  -  37.0", "33.4"),
              ("RDW", "%", "12.7", "11.6  -  14.6", "12.9")]:
        y = hrow(y, *r)
    c.line(42, y + 4, W - 42, y + 4); y -= 4
    for r in [("Leucocitos", "x 10^3/µL", "7.4", "4.5  -  11.0", "6.8"),
              ("Basófilos", "%", "0.5", "0.0  -  1.0", ""),
              ("Eosinófilos", "%", "2.6", "2.0  -  4.0", ""),
              ("Neutrófilos (Segmentados)", "%", "58.2", "50.0  -  70.0", ""),
              ("Linfocitos", "%", "31.1", "25.0  -  40.0", ""),
              ("Monocitos", "%", "7.6", "4.0  -  12.0", ""),
              ("R.A. Neutrófilos", "x 10^3/µL", "4.31", "1.8  -  7.7", "3.95"),
              ("R.A. Linfocitos", "x 10^3/µL", "2.30", "1.0  -  4.8", "2.10"),
              ("R.A. Eosinófilos", "x 10^3/µL", "0.19", "0.1  -  0.5", "0.22")]:
        y = hrow(y, *r, corchetes=False)
    c.line(42, y + 4, W - 42, y + 4); y -= 4
    y = hrow(y, "Plaquetas", "x 10^3/µL", "250", "140  -  400", "241")
    y = hrow(y, "VPM", "fL", "9.8", "7.5  -  11.2", "9.6")
    c.line(42, y + 4, W - 42, y + 4); y -= 4
    y = hrow(y, "VHS", "mm/hr", "6", "1  -  14", "5")
    y -= 10
    c.setFont("SB", 7.5); c.drawString(42, y, "Características Morfológicas:"); y -= 12
    c.drawString(42, y, "Eritrocitos"); c.drawString(200, y, "Leucocitos"); c.drawString(420, y, "Plaquetas"); y -= 9
    c.setFont("S", 7.5); c.drawString(42, y, "Normales"); c.drawString(200, y, "Normales"); c.drawString(420, y, "Normales")
    pie(c, 9); c.showPage()
    c.save()

    verdad = {
        "_descripcion": "Respuestas esperadas para 09_formato_unidad_primero.pdf (sintético). "
                        "Valores de prueba inventados, no referencias clínicas. Las keys siguen los "
                        "nombres internos de Chrona vistos en el reporte de ingesta; el agente debe "
                        "verificarlas contra el catálogo y adaptar este archivo al formato de truth.json.",
        "demografia": {
            "fecha_nacimiento": "1985-06-14",
            "fecha_toma_muestra": "2025-03-03",
            "sexo": "male",
            "edad_en_la_toma": 39,
            "trampas": [
                "No hay campo 'Edad': se calcula con F. Nacimiento y Fecha Toma de Muestra.",
                "Fecha Toma con año de 2 dígitos y hora ('03/03/25 8:12').",
                "'Fecha Impresión: 2 de octubre de 2026' NO es la fecha de la muestra (daría 41).",
                "Fechas de 'Resultado Anterior' (11/09/24) NO son la fecha de la muestra.",
                "'Sexo: M' va en la misma línea que 'F. Nacimiento'.",
                "Notas con edad que NO son del paciente: 'mayores de 18 años', 'Adulto (>=20 años)'.",
            ],
        },
        "_rango_laboratorio": "Cada esperado trae el rango IMPRESO por el laboratorio (texto tal cual, "
                              "límites y tipo) y la bandera impresa. Es un dato del informe, no una "
                              "referencia de Chrona: nunca se mezcla con ENS/NHANES ni entra a cálculos. "
                              "tipo: intervalo | hasta | menor_a | sin_rango. 'menor_a' en lípidos es un "
                              "límite de decisión, no un intervalo poblacional. sin_rango = la fila no trae "
                              "columna de referencia (la tabla de categorías del perfil lipídico NO se asigna "
                              "como rango de ningún marcador).",
        "esperados": _esperados(PRINCIPALES),
        "adicionales_esperados": _esperados(ADICIONALES),
        "no_asignar": [
            "Ind. SGOT/SGPT 0.77 (razón: no es AST ni ALT)",
            "Colesterol No-HDL 146 (no es HDL)",
            "R.A. Linfocitos 2.30 (recuento absoluto: no es lymphocyte_pct)",
            "R.A. Neutrófilos 4.31 (no es neutrophil_pct)",
            "Urea 0.28 g/L (no es bun)",
            "Indice FIB-4 0.67 (índice calculado; nunca input)",
            "CKD-EPI 106 (eGFR calculado; nunca input)",
            "Segunda fila en unidad SI (mmol/L, ukat/L, umol/L, g/L): es el MISMO resultado, no otro valor",
            "Columna 'Resultado Anterior' (88, 22, 205...): es otro examen de otra fecha",
            "Columna 'Intervalo de Referencia'",
            "Tabla 'Valores de Referencia del Perfil Lipídico' (200, 150, 40...)",
            "Ac. Anti DNA / ANA: cualitativos",
        ],
        "repetidos_mismo_valor": ["ast", "alkaline_phosphatase", "bilirubin", "total_cholesterol"],
        "faltan_para_phenoage": ["crp"],
    }
    (salida / "09_formato_unidad_primero_truth.json").write_text(
        json.dumps(verdad, ensure_ascii=False, indent=2), encoding="utf-8")
    return pdf


if __name__ == "__main__":
    print(generar(Path(sys.argv[1] if len(sys.argv) > 1 else ".")))
