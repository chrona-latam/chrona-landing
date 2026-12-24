"""Synthetic PDF with visible image and selectable text that disagree, never a patient document."""
import io
from PIL import Image, ImageDraw
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas
from pdf_parser import parse_pdf_bytes

def make_pdf(with_image=True):
    output=io.BytesIO()
    pdf=Canvas(output)
    pdf.drawString(32,770,'Fecha toma de muestra: 19/10/2026')
    pdf.drawString(32,735,'GLUCOSA 91 mg/dL 70 - 100')
    if with_image:
        image=Image.new('RGB',(600,70),'white')
        ImageDraw.Draw(image).text((5,10),'GLUCOSA 19 mg/dL 70 - 100',fill='black')
        pdf.drawImage(ImageReader(image),30,728,width=310,height=31)
    pdf.save()
    return output.getvalue()

def test_mixed_page_requires_separate_verification():
    reply=parse_pdf_bytes(make_pdf())
    assert reply['document']['pages_with_images']==[1]
    assert reply['biomarkers']=={'glucose':91}
    assert reply['fields'][0]['page']==1
    assert reply['raw_text_retained'] is False

def test_digital_page_not_flagged():
    assert parse_pdf_bytes(make_pdf(False))['document']['pages_with_images']==[]

