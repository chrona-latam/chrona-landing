from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas
from reportlab.lib.units import cm
import sys; sys.path.insert(0,'.')
c=canvas.Canvas("07_trampas.pdf",pagesize=A4)
c.setFont("Helvetica-Bold",13); c.drawString(2*cm,27.5*cm,"LABORATORIO TRAMPAS")
c.setFont("Helvetica",9)
c.drawString(2*cm,26.8*cm,"Nombre: PACIENTE FICTICIA   Edad: 47 Años   Sexo: FEMENINO   F. Nac: 02/05/1979")
rows=[("Hemoglobina","13,4","g/dL","12,0 - 16,0"),("Hematocrito","40,1","%","36 - 46"),
("Recuento eritrocitos","4,52","x10^6/uL","4,0 - 5,2"),("Recuento de plaquetas","250.000","/mm3","150.000 - 400.000"),
("Recuento de leucocitos","6.500","/mm3","4.500 - 11.000"),("Neutrófilos","58","%","40 - 70"),("Linfocitos","32","%","20 - 40"),
("Monocitos","7","%","2 - 10"),("Nitrógeno ureico (BUN)","14","mg/dL","7 - 20"),("Ácido úrico","4,6","mg/dL","2,4 - 5,7"),
("Sodio","140","mEq/L","136 - 145"),("Potasio","4,2","mEq/L","3,5 - 5,1"),("Cloro","103","mEq/L","98 - 107"),
("Calcio","9,4","mg/dL","8,6 - 10,2"),("Fósforo","3,5","mg/dL","2,5 - 4,5"),("Bilirrubina total","0,6","mg/dL","0,2 - 1,2"),
("Hemoglobina glicosilada","5,4","%","4,0 - 5,6"),("PCR ultrasensible","< 0,5","mg/L","< 3,0"),
("TSH","2,1","uUI/mL","0,4 - 4,0"),("Vitamina D 25-OH","24","ng/mL","30 - 100"),
("Glucosa","92  (70 - 110)","mg/dL",""),("Colesterol LDL","118","mg/dL","< 130")]
y=25.5
c.setFont("Helvetica-Bold",9)
for x,h in zip((2,8.5,11.5,14),("Examen","Resultado","Unidad","Referencia")): c.drawString(x*cm,y*cm,h)
c.setFont("Helvetica",9)
for r in rows:
    y-=0.5
    for x,v in zip((2,8.5,11.5,14),r): c.drawString(x*cm,y*cm,v)
c.save()
