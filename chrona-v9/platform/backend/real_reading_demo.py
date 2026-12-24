"""Guided PDF exercise. A deterministic synthetic report is used across V9.
The independent control transcription checks coverage and is never an input
to extraction, review corrections, or numerical calculations.
"""
from __future__ import annotations

import io
import json
import re
import unicodedata
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from threading import Lock

import pdfplumber
from pydantic import BaseModel, Field
from fastapi import HTTPException
from fastapi.responses import Response

import lector_filas
import resolutor_marcadores
from pdf_parser import _campo_36, _texto_pagina, parse_pdf_bytes

FIXTURE = Path(__file__).resolve().parents[1] / "demo_profiles/synthetic_reading"
PAGE_NAMES = json.loads((FIXTURE / "control.json").read_text(encoding="utf-8"))["pages"]
PDF_RENDER_LOCK = Lock()


def control():
    return json.loads((FIXTURE / "control.json").read_text(encoding="utf-8"))


def manifest():
    return {"id": "synthetic-reading-v9", "person": control()["person"], "synthetic": True,
            "description": "Ejercicio de lectura con los valores ficticios del último examen de Carolina.",
            "pages": [{"number": i + 1, "label": label} for i, label in enumerate(PAGE_NAMES)],
            "pdf_url": "/api/demo-case/reading/report.pdf"}


def report_bytes():
    return (FIXTURE / "report.pdf").read_bytes()


def token(text):
    plain = unicodedata.normalize("NFKD", str(text or ""))
    return re.sub(r"[^a-z0-9<>%/.-]", "", "".join(c for c in plain if not unicodedata.combining(c)).lower())


def _reference_notes(text, label):
    """Preserve printed category text; do not turn it into a clinical target."""
    lines = [line.strip() for line in text.splitlines()]
    if "filtracion" in token(label):
        return next((re.sub(r"^Valor de Referencia TFG estimada:\s*", "", line) for line in lines
                     if line.startswith("Valor de Referencia TFG estimada:")), "")
    if "b12" in token(label):
        return " | ".join(line for line in lines if re.match(r"^(NORMAL|INDETERMINADO|DEFICIENTE)\b", line))
    if token(label) == "vitaminad":
        return " | ".join(line for line in lines if re.match(r"^(Valor Optimo|Valor Consensual|Deficiencia|Intoxicación)\b", line))
    return ""


def extract():
    content = report_bytes()
    parsed = parse_pdf_bytes(content)  # Exact same conservative parser as uploaded PDFs.
    rows = []
    with pdfplumber.open(io.BytesIO(content)) as document:
        for page_number, page in enumerate(document.pages, 1):
            # Fixed bounds belong to this reviewed fixture only. Never use them
            # to guess where clinical data start in arbitrary uploaded reports.
            text = _texto_pagina(page.crop((0, 150, 595, 730))) or ""
            for row in lector_filas.leer_filas([text]):
                # Category/reference sentences are context, not patient results.
                if re.match(r"^(Valor de Referencia|DEFICIENTE|Deficiencia|Intoxicación)\b", row.etiqueta):
                    continue
                row.pagina = page_number
                resolved = resolutor_marcadores.resolver(row.etiqueta)
                model_key = resolved["key"] if resolved["grupo"] in {"core", "supplementary"} else None
                normalized = _campo_36(model_key, row) if model_key else None
                rows.append({"id": f"p{page_number}-r{len(rows)+1}", "page": page_number,
                             "label": re.sub(r"\s*:\s*$", "", row.etiqueta), "value": row.valor,
                             "unit": row.unidad or "", "reference": row.referencia or _reference_notes(text, row.etiqueta),
                             "flag": row.bandera, "mapped_key": model_key, "normalization": normalized,
                             "kind": "numeric", "confirmed": False, "status": "pending"})
            # Qualitative observations are also part of the report and must not
            # vanish just because the scientific schema accepts numbers only.
            for label, value in re.findall(r"^(HEMATIES|LEUCOCITOS|PLAQUETAS)\s*:\s*(.+)$", text, re.M):
                rows.append({"id": f"p{page_number}-r{len(rows)+1}", "page": page_number, "label": label,
                             "value": value.strip(), "unit": "", "reference": "", "flag": None,
                             "mapped_key": None, "normalization": None, "kind": "text", "confirmed": False,
                             "status": "pending"})
    return {"manifest": manifest(), "rows": rows, "extraction": parsed,
            "reader": "text-layer", "raw_text_retained": False}


@lru_cache(maxsize=6)
def page_png(page_number):
    import pypdfium2
    if not 1 <= page_number <= len(PAGE_NAMES):
        raise ValueError("Página no disponible")
    with PDF_RENDER_LOCK, pypdfium2.PdfDocument(report_bytes()) as document:
        page = document[page_number - 1]
        try:
            bitmap = page.render(scale=1.65)
            try:
                image = bitmap.to_pil()
                buffer = io.BytesIO()
                image.save(buffer, format="PNG")
                image.close()
                return buffer.getvalue()
            finally:
                bitmap.close()
        finally:
            page.close()


class ReviewedRow(BaseModel):
    id: str = Field(max_length=80)
    page: int = Field(ge=1, le=6)
    label: str = Field(min_length=1, max_length=160)
    value: str = Field(min_length=1, max_length=250)
    unit: str = Field(default="", max_length=80)
    reference: str = Field(default="", max_length=1000)
    mapped_key: str | None = Field(default=None, max_length=80)
    confirmed: bool = False


class ReviewInput(BaseModel):
    demographics_confirmed: bool = False
    rows: list[ReviewedRow] = Field(max_length=120)


def confirm(payload: ReviewInput, analyze):
    if not payload.demographics_confirmed:
        raise ValueError("Confirma los datos del examen antes de continuar.")
    extracted = extract()
    original = {row["id"]: row for row in extracted["rows"]}
    ids = [row.id for row in payload.rows]
    if len(ids) != len(set(ids)) or not set(original).issubset(ids):
        raise ValueError("Conserva todos los resultados leídos. Hay filas duplicadas o ausentes.")
    if any(not row.confirmed for row in payload.rows):
        raise ValueError("Revisa y confirma cada resultado antes de continuar.")
    allowed = resolutor_marcadores.cargar_catalogo()["marcadores"]
    allowed = {item["key"] for item in allowed if item["grupo"] in {"core", "supplementary"}}
    reviewed, candidates, excluded = [], defaultdict(list), []
    for row in payload.rows:
        initial = original.get(row.id)
        if initial is None and not row.id.startswith("manual-"):
            raise ValueError("Resultado de origen desconocido.")
        if initial and row.page != initial["page"]:
            raise ValueError("La página de origen no puede cambiar.")
        if row.mapped_key and row.mapped_key not in allowed:
            raise ValueError("Identificación del marcador no disponible.")
        if initial and initial["kind"] == "text" and row.mapped_key:
            raise ValueError("Una observación de texto no puede entrar a los modelos.")
        final = row.model_dump()
        changes = {key: {"before": initial.get(key), "after": final[key]}
                   for key in ("label", "value", "unit", "reference", "mapped_key")
                   if initial and initial.get(key) != final[key]}
        final.update(initial_reading=initial, changes=changes,
                     status="added" if initial is None else "corrected" if changes else "confirmed")
        final["normalized"] = None
        if row.mapped_key:
            source = lector_filas.Fila(row.label, row.value, unidad=row.unit or None,
                                       referencia=row.reference or None, pagina=row.page)
            normalized = _campo_36(row.mapped_key, source)
            final["normalized"] = normalized
            if normalized["status"] == "ok" and normalized.get("value") is not None:
                candidates[row.mapped_key].append(normalized["value"])
            else:
                excluded.append({"id": row.id, "label": row.label, "reason": normalized.get("reason") or normalized["status"]})
        else:
            excluded.append({"id": row.id, "label": row.label, "reason": "not_in_models"})
        reviewed.append(final)
    values = {}
    for key, numbers in candidates.items():
        if len({round(number, 8) for number in numbers}) == 1:
            values[key] = numbers[0]
        else:
            excluded.append({"key": key, "reason": "conflicting_values"})
    person = dict(manifest()["person"])
    document = extracted["extraction"]["document"]
    # Use the confirmed age printed in the report when no birth date exists.
    # The transcription's person metadata must not supply scientific inputs.
    age = document.get("age") if document.get("age") is not None else document.get("edad_impresa")
    if age is None or document.get("sex") not in {"female", "male"} or not document.get("fecha_toma"):
        raise ValueError("Los datos del examen necesitan revisión antes del análisis.")
    person.update(age=age, sex=document["sex"], lab_date=document["fecha_toma"])
    inputs = {"age": person["age"], "sex": person["sex"], "biomarkers": values, "unit_errors": {}}
    return {"person": person, "reviewed_rows": reviewed, "inputs": inputs,
            "analysis": analyze(inputs), "excluded": excluded, "control_check": compare_control(reviewed),
            "storage": "session-only"}


def compare_control(rows):
    """Account for every printed result; never auto-correct from the control."""
    unmatched = list(rows)
    missing, different = [], []
    for page, label, value, unit, reference in control()["rows"]:
        matches = [row for row in unmatched if row["page"] == page and token(row["label"]) == token(label)]
        if not matches:
            missing.append({"page": page, "label": label})
            continue
        row = matches[0]
        unmatched.remove(row)
        # Whitespace and punctuation around category labels are layout, not data.
        plain = lambda text: re.sub(r"[\s:]", "", str(text or "")).lower()
        if any(plain(row.get(key)) != plain(expected)
               for key, expected in (("value", value), ("unit", unit), ("reference", reference))):
            different.append({"id": row["id"], "page": page, "label": label})
    return {"expected": len(control()["rows"]), "accounted_for": len(control()["rows"]) - len(missing),
            "missing": missing, "different": different, "additional": [row["id"] for row in unmatched],
            "scope": "Este documento. No mide la precisión general del lector ni valida los modelos."}


def install_routes(app, *, is_demo, analyze):
    def require_demo():
        if not is_demo():
            raise HTTPException(404, "Ejemplo de lectura no disponible")

    @app.get("/api/demo-case/reading")
    def reading_manifest():
        require_demo()
        return manifest()

    @app.get("/api/demo-case/reading/report.pdf")
    def reading_report():
        require_demo()
        return Response(report_bytes(), media_type="application/pdf",
                        headers={"Content-Disposition": 'inline; filename="chrona-examen-ejemplo.pdf"'})

    @app.get("/api/demo-case/reading/pages/{number}.png")
    def reading_page(number: int):
        require_demo()
        if not 1 <= number <= len(PAGE_NAMES):
            raise HTTPException(404, "Página no disponible")
        return Response(page_png(number), media_type="image/png")

    @app.post("/api/demo-case/reading/extract")
    def reading_extract():
        require_demo()
        return extract()

    @app.post("/api/demo-case/reading/confirm")
    def reading_confirm(payload: ReviewInput):
        require_demo()
        try:
            return confirm(payload, analyze)
        except ValueError as error:
            raise HTTPException(400, str(error)) from None
