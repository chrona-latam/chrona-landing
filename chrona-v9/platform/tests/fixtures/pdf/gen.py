# Synthetic, fictitious lab PDFs for parser testing. Values are made-up fixtures.
import json
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.units import cm
OUT="./"
truth={}

def header(c, lab, edad_txt, sexo_txt, y=27.5):
    c.setFont("Helvetica-Bold",14); c.drawString(2*cm,y*cm,lab)
    c.setFont("Helvetica",9)
    c.drawString(2*cm,(y-0.7)*cm,"Paciente: PACIENTE FICTICIO DE PRUEBA   RUT: 11.111.111-1")
    c.drawString(2*cm,(y-1.2)*cm,f"{edad_txt}   {sexo_txt}   Fecha toma muestra: 14/03/2026   Folio: 2026031400417")
    c.drawString(2*cm,(y-1.7)*cm,"Médico: DR. EJEMPLO   Procedencia: Ambulatorio")

def table(c, rows, y, cols=(2,8.5,11.5,14), font=9, hdr=("Examen","Resultado","Unidad","Valor de referencia")):
    c.setFont("Helvetica-Bold",font)
    for x,h in zip(cols,hdr): c.drawString(x*cm,y*cm,h)
    y-=0.55; c.setFont("Helvetica",font)
    for r in rows:
        if isinstance(r,str):
            c.setFont("Helvetica-Bold",font); c.drawString(cols[0]*cm,y*cm,r); c.setFont("Helvetica",font)
        else:
            for x,v in zip(cols,r): c.drawString(x*cm,y*cm,str(v))
        y-=0.5
    return y

# 1 clean
c=canvas.Canvas(OUT+"01_limpio.pdf",pagesize=A4)
header(c,"LABORATORIO CLÍNICO EJEMPLO","Edad: 51 años","Sexo: Femenino")
table(c,["BIOQUÍMICA",
 ("Glucosa","92","mg/dL","70 - 100"),("Creatinina","0.78","mg/dL","0.51 - 0.95"),
 ("Albúmina","4.3","g/dL","3.5 - 5.2"),("Fosfatasa alcalina","81","U/L","35 - 104"),
 ("Proteína C reactiva","1.4","mg/L","< 5.0"),"LÍPIDOS",
 ("Colesterol total","208","mg/dL","< 200"),("Colesterol HDL","58","mg/dL","> 50"),
 ("Triglicéridos","121","mg/dL","< 150"),"HEMOGRAMA",
 ("Leucocitos","6.2","10^3/uL","4.0 - 10.0"),("Linfocitos","31","%","20 - 40"),
 ("VCM","89","fL","80 - 100"),("RDW","13.1","%","11.5 - 14.5")],24.5)
c.save()
truth["01_limpio"]=dict(age=51,sex="female",glucose=92,creatinine=0.78,albumin=4.3,alp=81,crp=1.4,total_chol=208,hdl=58,tg=121,wbc=6.2,lymph_pct=31,mcv=89,rdw=13.1)

# 2 abbreviations + flags
c=canvas.Canvas(OUT+"02_abreviaturas.pdf",pagesize=A4)
header(c,"CENTRO MÉDICO DEMO","Edad: 62a 4m","Sexo: M")
table(c,["PERFIL BIOQUÍMICO",
 ("GLICEMIA","104 H","mg/dl","74 - 106"),("CREA","1,05","mg/dl","0,67 - 1,17"),
 ("ALB","4,1","g/dl","3,5 - 5,2"),("FA","95","UI/L","40 - 129"),("PCR us","3,8","mg/L","0 - 5"),
 ("GOT/AST","27","UI/L","< 40"),("GPT/ALT","33","UI/L","< 41"),("GGT","45","UI/L","10 - 71"),
 "PERFIL LIPÍDICO",("CT","221 *","mg/dl","< 200"),("Col. HDL","44","mg/dl","> 40"),
 ("TGL","168 *","mg/dl","< 150"),("Col. LDL (calc)","143","mg/dl","< 130"),
 "HEMOGRAMA",("Hb","14,9","g/dl","13,0 - 17,0"),("Hcto","44,2","%","40 - 52"),
 ("GB","7.400","/mm3","4.500 - 11.000"),("LINF %","27","%","20 - 45"),("VCM","91,3","fL","80 - 98"),("ADE","13,6","%","11,5 - 14,5")],24.5)
c.save()
truth["02_abreviaturas"]=dict(age=62,sex="male",glucose=104,creatinine=1.05,albumin=4.1,alp=95,crp=3.8,ast=27,alt=33,ggt=45,total_chol=221,hdl=44,tg=168,ldl=143,hb=14.9,hct=44.2,wbc=7.4,lymph_pct=27,mcv=91.3,rdw=13.6)

# 3 SI units
c=canvas.Canvas(OUT+"03_unidades_SI.pdf",pagesize=A4)
header(c,"INTERNATIONAL LAB SAMPLE","Age: 45 years","Sex: Female")
table(c,["CHEMISTRY",
 ("Glucose","5.1","mmol/L","3.9 - 5.6"),("Creatinine","68","umol/L","45 - 84"),
 ("Albumin","43","g/L","35 - 52"),("Alkaline phosphatase","1.25","ukat/L","0.58 - 1.74"),
 ("C-reactive protein","0.9","mg/L","< 5"),"LIPIDS",("Total cholesterol","5.3","mmol/L","< 5.2"),
 ("HDL cholesterol","1.6","mmol/L","> 1.3"),("Triglycerides","1.2","mmol/L","< 1.7"),
 "HEMATOLOGY",("WBC","5.8","x10^9/L","4.0 - 10.0"),("Lymphocytes","1.9","x10^9/L","1.0 - 4.0"),
 ("MCV","87","fL","80 - 100"),("RDW-CV","12.8","%","11.5 - 14.5"),("Hemoglobin","132","g/L","120 - 155")],24.5,
 hdr=("Test","Result","Units","Reference"))
c.save()
truth["03_unidades_SI"]=dict(age=45,sex="female",glucose_mgdl=round(5.1*18.016,0),creatinine_mgdl=round(68/88.42,2),albumin_gdl=4.3,alp_UL=round(1.25*60,0),crp=0.9,total_chol_mgdl=round(5.3*38.67,0),hdl_mgdl=round(1.6*38.67,0),tg_mgdl=round(1.2*88.57,0),wbc=5.8,lymph_abs=1.9,mcv=87,rdw=12.8,hb_gdl=13.2)

# 4 two-column layout
c=canvas.Canvas(OUT+"04_dos_columnas.pdf",pagesize=A4)
header(c,"LABORATORIO DOS COLUMNAS","Edad: 38","Sexo: Femenino")
table(c,["QUÍMICA",("Glucosa","88","mg/dL",""),("Creatinina","0,71","mg/dL",""),("Albúmina","4,5","g/dL",""),
 ("Fosfatasa alcalina","64","U/L",""),("PCR","0,6","mg/L","")],24.5,cols=(1.5,5.5,7,8.5),hdr=("Examen","Res.","Unid.",""))
table(c,["HEMOGRAMA",("Leucocitos","5.900","/uL",""),("Linfocitos","35","%",""),("Linfocitos abs.","2.065","/uL",""),
 ("VCM","86","fL",""),("RDW","12,4","%","")],24.5,cols=(11,15,16.5,18.5),hdr=("Examen","Res.","Unid.",""))
c.save()
truth["04_dos_columnas"]=dict(age=38,sex="female",glucose=88,creatinine=0.71,albumin=4.5,alp=64,crp=0.6,wbc=5.9,lymph_pct=35,mcv=86,rdw=12.4)

# 5 multipage, ref range before result, notes with numbers
c=canvas.Canvas(OUT+"05_multipagina.pdf",pagesize=A4)
header(c,"LAB MULTIPÁGINA","Edad: 55 años","Sexo: Femenino")
c.setFont("Helvetica",9)
c.drawString(2*cm,24*cm,"Nota: ayuno de 12 horas. Muestra recibida a las 08:15. Ver página 2 para hemograma.")
table(c,["BIOQUÍMICA",("Glucosa en ayunas","(70 - 100)","97","mg/dL"),("Creatinina","(0.5 - 0.9)","0.84","mg/dL"),
 ("Albúmina","(3.5 - 5.2)","4.0","g/dL"),("Fosfatasa alcalina","(35 - 105)","112 H","U/L"),
 ("Proteína C Reactiva Ultrasensible","(< 3.0)","2.2","mg/L"),("Hemoglobina glicosilada A1c","(4.0 - 5.6)","5.7","%")],22.5,
 cols=(2,8.5,12,14),hdr=("Examen","Rango ref.","Resultado","Unidad"))
c.drawString(2*cm,2*cm,"Página 1 de 2"); c.showPage()
header(c,"LAB MULTIPÁGINA","Edad: 55 años","Sexo: Femenino")
table(c,["HEMOGRAMA",("Recuento de leucocitos","(4.0 - 10.0)","6.8","10^3/uL"),("Linfocitos","(20 - 40)","29","%"),
 ("Volumen corpuscular medio","(80 - 100)","92","fL"),("Amplitud de distribución eritrocitaria","(11.5 - 14.5)","14.2","%")],24.5,
 cols=(2,8.5,12,14),hdr=("Examen","Rango ref.","Resultado","Unidad"))
c.drawString(2*cm,2*cm,"Página 2 de 2"); c.save()
truth["05_multipagina"]=dict(age=55,sex="female",glucose=97,creatinine=0.84,albumin=4.0,alp=112,crp=2.2,hba1c=5.7,wbc=6.8,lymph_pct=29,mcv=92,rdw=14.2)

# 6 SAME limpio rendered as scanned image (no text layer)
json.dump(truth,open(OUT+"truth_01_05.json","w"),indent=1)
