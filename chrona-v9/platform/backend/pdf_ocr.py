"""Optional Indra OCR adapter, feeding the existing conservative laboratory parser."""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import subprocess
import threading

from pdf_parser import MAX_PDF_BYTES, _parse_extracted_pages

ROOT = Path(__file__).resolve().parents[2]
_JOB = threading.Lock()


class OCRError(Exception):
    def __init__(self, message, status=422):
        super().__init__(message)
        self.status = status


def reconstruct_rows(lines):
    """Join cells on the same baseline, retaining original OCR tokens verbatim.

    Low-confidence cells reject the whole row, including its other columns.
    No decimal repair, synonym guessing or numeric imputation happens here.
    """
    rows = []
    for line in sorted(lines, key=lambda cell: (cell['box'][1], cell['box'][0])):
        text = line['text'].strip()
        if not text:
            continue
        x0, y0, x1, y1 = line['box'][:4]
        center = (y0 + y1) / 2
        match = next((row for row in reversed(rows)
                      if abs(center - row['center']) <= .35 * min(y1 - y0, row['height'])), None)
        if match is None:
            match = {'center': center, 'height': y1 - y0, 'cells': []}
            rows.append(match)
        match['cells'].append((x0, text, line['confidence']))
    accepted, rejected = [], 0
    for row in rows:
        cells = sorted(row['cells'])
        if any(confidence < .9 for _, _, confidence in cells):
            rejected += 1
        else:
            accepted.append('   '.join(text for _, text, _ in cells))
    return '\n'.join(accepted), rejected


def parse_pdf_ocr(content: bytes) -> dict:
    if len(content) > MAX_PDF_BYTES or not content.lstrip().startswith(b'%PDF-'):
        raise OCRError('Selecciona un PDF válido de hasta 10 MB.')
    executable = Path(os.environ.get('CHRONA_OCR_PYTHON', str(ROOT / 'var/ocr/venv/bin/python')))
    if not executable.is_file():
        raise OCRError('La lectura de escaneos no está instalada. Puedes usar la entrada manual.', 503)
    if not _JOB.acquire(blocking=False):
        raise OCRError('Hay otro escaneo en lectura. Inténtalo de nuevo en un momento.', 429)
    try:
        environment = {**os.environ, 'HF_HUB_OFFLINE': '1', 'HF_HUB_DISABLE_TELEMETRY': '1',
                       'OMP_NUM_THREADS': '2', 'OPENBLAS_NUM_THREADS': '2'}
        try:
            completed = subprocess.run([str(executable), str(Path(__file__).with_name('indra_worker.py'))],
                                       input=content, capture_output=True, timeout=120,
                                       env=environment, check=True)
            payload = json.loads(completed.stdout)
        except subprocess.TimeoutExpired:
            raise OCRError('El escaneo tardó demasiado. Usa un PDF más corto o la entrada manual.', 504) from None
        except (subprocess.CalledProcessError, OSError, ValueError):
            raise OCRError('No pudimos leer este escaneo. Usa un PDF de hasta 12 páginas o la entrada manual.') from None
        texts, rejected = [], 0
        for page in payload['pages']:
            text, omitted = reconstruct_rows(page['lines'])
            texts.append(text)
            rejected += omitted
        result = _parse_extracted_pages(texts, {'text_layer': False, 'text_layer_reason': 'ocr',
            'extraction_method': 'indra_ocr', 'message':
            'Lectura de escaneo. Comprueba cada valor y unidad con el original antes de confirmar.'})
        result['document'].update(content_sha256=hashlib.sha256(content).hexdigest(),
                                  ocr_rows_omitted=rejected)
        for field in result['fields'] + result['additional_fields']:
            field['extraction_method'] = 'indra_ocr'
        return result
    finally:
        _JOB.release()
