"""One in-memory CPU OCR job. Input PDF on stdin, internal JSON on stdout.

Runs in the separate OCR environment; no patient document or text is written to disk.
"""
import json
import sys


def main(mode='ocr'):
    import resource
    resource.setrlimit(resource.RLIMIT_AS, (6 * 1024**3, 6 * 1024**3))
    resource.setrlimit(resource.RLIMIT_CPU, (110, 110))
    import indra_ocr
    import indra_ocr.document
    import pypdfium2 as pdfium
    import cv2
    cv2.setNumThreads(2)
    indra_ocr.document.MAX_PAGE_PIXELS = 12_000_000

    content = sys.stdin.buffer.read(10 * 1024 * 1024 + 1)
    if len(content) > 10 * 1024 * 1024 or not content.lstrip().startswith(b'%PDF-'):
        raise ValueError('invalid_pdf')
    converter = indra_ocr.load(threads=2, mode=mode, dpi=200,
                               providers=['CPUExecutionProvider'], furniture=True)
    pages = []
    with pdfium.PdfDocument(content) as doc:
        if not 1 <= len(doc) <= 12:
            raise ValueError('page_limit')
        for index in range(len(doc)):
            page = converter.pdf_page('', doc, index)
            if page.source == 'error':
                raise ValueError('page_failed')
            pages.append({'lines': [{'text': line.text, 'box': line.box,
                                     'confidence': float(line.conf)} for line in page.lines],
                          'rotation': page.rotation, 'source': page.source,
                          'processing_ms': page.timings.get('total_ms')})
    print(json.dumps({'pages': pages}, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # Neither exception strings nor library output may expose document content.
        sys.exit(1)
