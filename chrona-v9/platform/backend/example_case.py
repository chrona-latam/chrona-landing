"""Complete, explicitly synthetic case. Predictions always come from the real analyzer."""
from __future__ import annotations

import io
import json
from datetime import date
from pathlib import Path

CASE_PATH = Path(__file__).resolve().parents[1] / "demo_profiles/female_complete_demo.json"


def _printed_unit(unit: str) -> str:
    return {"10^3 cells/uL": "k/µL", "10^6 cells/uL": "M/µL"}.get(unit, unit.replace("uL", "µL"))


def build_case(analyze, ranges: dict) -> dict:
    case = json.loads(CASE_PATH.read_text(encoding="utf-8"))
    specs = {**ranges["biomarkers"], **ranges.get("supplementary_biomarkers", {})}
    birthday = date.fromisoformat(case["birth_date"])
    entries = []
    for measurement in case["measurements"]:
        taken = date.fromisoformat(measurement["labDate"])
        age = taken.year - birthday.year - ((taken.month, taken.day) < (birthday.month, birthday.day))
        values = measurement["biomarkers"]
        confirmed = {
            key: {"value": value, "unit": specs[key]["unit"], "source": "demo", "confirmed": True,
                  "unitError": None, "conflict": False, "pending": None}
            for key, value in values.items()
        }
        references = {}
        for key, (low, high) in case["laboratory_limits"].items():
            text = f"{low:g} - {high:g}" if low is not None and high is not None else (
                f"Menor o igual a {high:g}" if low is None else f"Mayor o igual a {low:g}")
            flag = "L" if low is not None and values[key] < low else "H" if high is not None and values[key] > high else ""
            references[key] = {"texto": text, "unit": specs[key]["unit"], "flag": flag,
                               "min": low, "max": high,
                               "tipo": "intervalo" if low is not None and high is not None else (
                                   "menor_igual" if low is None else "mayor_igual"),
                               "synthetic": True}
        entries.append({
            "id": measurement["id"], "synthetic": True,
            "savedAt": f"{taken.isoformat()}T12:00:00Z", "labDate": taken.isoformat(),
            "profile": {"id": case["id"], "label": case["person_name"], "personName": case["person_name"], "sex": case["sex"],
                        "ageYears": age, "labDate": taken.isoformat(), "contextFlags": []},
            "biomarkers": {key: row for key, row in confirmed.items() if key in ranges["biomarkers"]},
            "supplementary": {key: row for key, row in confirmed.items() if key not in ranges["biomarkers"]},
            "labReferences": references,
            "inputEvidence": {key: {"printedValue": str(value), "printedUnit": _printed_unit(specs[key]["unit"]),
                                      "page": 1, "laboratory": case["laboratory"], "method": case["method"]}
                              for key, value in values.items()},
            "derived": analyze({"age": age, "sex": case["sex"], "biomarkers": values, "unit_errors": {}}),
            "examplePdf": f"/api/demo-case/{measurement['id']}.pdf",
        })
    return {"enabled": True, "synthetic": True, "id": case["id"], "label": case["label"], "personName": case["person_name"],
            "description": case["description"], "laboratory": case["laboratory"], "entries": entries}


def report_pdf(case: dict, entry: dict, ranges: dict) -> bytes:
    """Make a readable original of the synthetic values; never accepts uploaded files."""
    from reportlab.lib.pagesizes import A4
    from reportlab.pdfgen import canvas

    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    pdf.setTitle("CHRONA - Informe de Carolina Muñoz")
    pdf.setAuthor("CHRONA")
    width, height = A4
    pdf.setFont("Helvetica-Bold", 17)
    pdf.drawString(40, height - 45, "CHRONA - INFORME DE LABORATORIO")
    pdf.setFont("Helvetica", 10)
    pdf.drawString(40, height - 67, case["personName"])
    pdf.drawString(40, height - 87, f"Fecha de toma: {entry['labDate']}  |  Sexo: femenino  |  Edad: {entry['profile']['ageYears']} años")
    pdf.drawString(40, height - 105, case["laboratory"])
    pdf.setFont("Helvetica-Bold", 9)
    for x, text in ((40, "Resultado"), (245, "Valor"), (300, "Unidad"), (408, "Referencia del informe")):
        pdf.drawString(x, height - 135, text)
    specs = {**ranges["biomarkers"], **ranges.get("supplementary_biomarkers", {})}
    pdf.setFont("Helvetica", 8)
    for index, (key, row) in enumerate({**entry["biomarkers"], **entry["supplementary"]}.items()):
        y = height - 155 - index * 15
        pdf.drawString(40, y, specs[key]["label"] + (" total" if key == "bilirubin" else ""))
        pdf.drawString(245, y, f"{row['value']:g}")
        pdf.drawString(300, y, _printed_unit(row["unit"]))
        reference = entry["labReferences"].get(key, {})
        pdf.drawString(408, y, reference.get("texto", "No informado"))
        if reference.get("flag"):
            pdf.drawString(width - 32, y, reference["flag"])
    pdf.setFont("Helvetica", 8)
    pdf.drawString(40, 105, "Las referencias impresas son ilustrativas. No son recomendaciones clínicas.")
    pdf.drawString(40, 91, "Documento de demostración CHRONA.")
    pdf.drawString(40, 77, "H: por encima de la referencia del informe. L: por debajo de la referencia del informe.")
    pdf.save()
    return buffer.getvalue()
