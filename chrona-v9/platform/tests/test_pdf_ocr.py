"""OCR never replaces decimal evidence, trusts an incomplete row or bypasses auth."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
import pdf_ocr


def cell(text, x=0, y=0, confidence=.99):
    return {'text': text, 'box': [x, y, x + 50, y + 10], 'confidence': confidence}


def test_cells_retain_row_order_decimals_and_operators():
    text, rejected = pdf_ocr.reconstruct_rows([
        cell('mg/dL', 120), cell('91,5', 60, 1), cell('Glucosa'),
        cell('PCR', 0, 20), cell('< 0,5', 60, 20), cell('mg/L', 120, 20)])
    assert text == 'Glucosa   91,5   mg/dL\nPCR   < 0,5   mg/L'
    assert rejected == 0


def test_low_confidence_result_discards_entire_row_not_just_its_number():
    text, rejected = pdf_ocr.reconstruct_rows([
        cell('Glucosa'), cell('9?', 60, confidence=.6), cell('70 - 100', 150),
        cell('Creatinina', y=20), cell('0.8', 60, 20), cell('mg/dL', 120, 20)])
    assert 'Glucosa' not in text and '70 - 100' not in text
    assert 'Creatinina' in text and rejected == 1


def test_adapter_uses_existing_parser_and_keeps_ocr_provenance(monkeypatch):
    lines = [cell('GLUCOSA 91 mg/dL 70 - 100'),
             cell('CREATININA 0.8 mg/dL 0.5 - 1.1', y=20)]
    def worker(*args, **kwargs):
        assert kwargs['input'] == b'%PDF-synthetic'
        assert kwargs['env']['HF_HUB_OFFLINE'] == '1'
        assert kwargs['timeout'] == 120
        return subprocess.CompletedProcess(args, 0, json.dumps({'pages': [{'lines': lines}]}).encode(), b'')
    monkeypatch.setenv('CHRONA_OCR_PYTHON', sys.executable)
    monkeypatch.setattr(pdf_ocr.subprocess, 'run', worker)
    result = pdf_ocr.parse_pdf_ocr(b'%PDF-synthetic')
    assert result['biomarkers'] == {'creatinine': .8, 'glucose': 91}
    assert result['document']['text_layer'] is False
    assert result['document']['extraction_method'] == 'indra_ocr'
    assert all(f['extraction_method'] == 'indra_ocr' for f in result['fields'])
    assert result['raw_text_retained'] is False and 'text' not in result


def test_busy_missing_invalid_and_timeout_do_not_leak_content(monkeypatch):
    monkeypatch.setenv('CHRONA_OCR_PYTHON', '/not-installed/python')
    with pytest.raises(pdf_ocr.OCRError) as missing:
        pdf_ocr.parse_pdf_ocr(b'%PDF-test')
    assert missing.value.status == 503
    with pytest.raises(pdf_ocr.OCRError):
        pdf_ocr.parse_pdf_ocr(b'private-patient-data')
    monkeypatch.setenv('CHRONA_OCR_PYTHON', sys.executable)
    pdf_ocr._JOB.acquire()
    try:
        with pytest.raises(pdf_ocr.OCRError) as busy:
            pdf_ocr.parse_pdf_ocr(b'%PDF-test')
        assert busy.value.status == 429
    finally:
        pdf_ocr._JOB.release()
    def timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired('private-patient-data', 120)
    monkeypatch.setattr(pdf_ocr.subprocess, 'run', timeout)
    with pytest.raises(pdf_ocr.OCRError) as error:
        pdf_ocr.parse_pdf_ocr(b'%PDF-test')
    assert error.value.status == 504 and 'private-patient-data' not in str(error.value)
    assert not pdf_ocr._JOB.locked()


def synthetic_scan():
    from reportlab.pdfgen import canvas
    import pypdfium2
    original = io.BytesIO()
    page = canvas.Canvas(original)
    for index, line in enumerate([
        'LABORATORIO DE PRUEBA', 'Fecha toma de muestra: 19/10/2026',
        'GLUCOSA 91 mg/dL 70 - 100', 'CREATININA 0.8 mg/dL 0.5 - 1.1',
        'HEMOGLOBINA 13.8 g/dL 12 - 16', 'HEMATOCRITO 41 % 37 - 46']):
        page.drawString(40, 780 - index * 35, line)
    page.save()
    scan = io.BytesIO()
    with pypdfium2.PdfDocument(original.getvalue()) as doc:
        image = doc[0].render(scale=200 / 72).to_pil()
        image.convert('RGB').save(scan, format='PDF', resolution=200)
    return scan.getvalue()


@pytest.mark.skipif(os.environ.get('CHRONA_TEST_OCR') != '1', reason='Optional local OCR model integration')
def test_real_raster_scan_recovers_known_values():
    from pdf_parser import parse_pdf_bytes
    content = synthetic_scan()
    assert parse_pdf_bytes(content)['biomarkers'] == {}
    result = pdf_ocr.parse_pdf_ocr(content)
    assert result['biomarkers'] == {'glucose': 91, 'creatinine': .8, 'hemoglobin': 13.8, 'hematocrit': 41}
    assert result['document']['fecha_toma'] == '2026-10-19'


def test_ocr_endpoint_preserves_auth_and_selects_only_explicit_method(monkeypatch):
    from fastapi.testclient import TestClient
    from _authenticated_client import AuthenticatedClient
    import server
    calls = []
    monkeypatch.setattr(server, 'parse_pdf_ocr', lambda data: calls.append(data) or {'ocr': True})
    with TestClient(server.app) as public:
        assert public.post('/api/pdf/extract?method=ocr', files={'file': ('scan.pdf', b'%PDF-test')}).status_code == 401
    with AuthenticatedClient(server.app) as client:
        result = client.post('/api/pdf/extract?method=ocr', files={'file': ('scan.pdf', b'%PDF-test')})
        assert result.status_code == 200 and result.json() == {'ocr': True}
        invalid = client.post('/api/pdf/extract?method=arbitrary', files={'file': ('scan.pdf', b'%PDF-test')})
        assert invalid.status_code == 400
    assert calls == [b'%PDF-test']
