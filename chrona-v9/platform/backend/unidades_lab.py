"""Lectura conservadora de celdas numéricas y conversión auditable, sin red.

La API recibe una key ya resuelta y celdas separadas (nunca filas del PDF).
No decide identidad, muestra, método analítico ni columna de resultados.
"""
from __future__ import annotations

import math
import re


# Copia explícita del contrato del parser, contrastada por test. No lo importa:
# este módulo puede usarse sin cargar pdfplumber ni ejecutar extracción.
CANONICAL_UNITS = {
    "albumin": "g/dL", "creatinine": "mg/dL", "bun": "mg/dL",
    "uric_acid": "mg/dL", "calcium": "mg/dL", "phosphorus": "mg/dL",
    "sodium": "mmol/L", "potassium": "mmol/L", "chloride": "mmol/L",
    "alt": "U/L", "ast": "U/L", "ggt": "U/L", "alkaline_phosphatase": "U/L",
    "bilirubin": "mg/dL", "wbc": "10^3 cells/uL", "lymphocyte_pct": "%",
    "monocyte_pct": "%", "neutrophil_pct": "%", "rbc": "10^6 cells/uL",
    "hemoglobin": "g/dL", "hematocrit": "%", "mcv": "fL", "rdw": "%",
    "platelets": "10^3 cells/uL", "hba1c": "%", "glucose": "mg/dL",
    "hdl": "mg/dL", "total_cholesterol": "mg/dL", "ldl": "mg/dL",
    "triglycerides": "mg/dL", "crp": "mg/dL", "vitamin_d_25oh": "ng/mL",
    "tsh": "uUI/mL", "free_t4": "ng/dL", "anti_tpo": "UI/mL",
    "folate_serum": "ng/mL",
}


def canonical_unit(key: str) -> str | None:
    return CANONICAL_UNITS.get(key)


def normalizar_unidad(texto: str | None) -> str | None:
    """Normaliza solo una lista cerrada de grafías; desconocida/ausente → None.

    Las escalas se mantienen distintas: /uL, 10^3/uL y 10^6/uL no
    se confunden. Las equivalencias por analito se deciden en convertir().
    """
    if not isinstance(texto, str):
        return None
    s = re.sub(r"\s+", "", texto).replace("µ", "u").replace("μ", "u")
    s = s.replace("×", "x").replace("³", "^3").replace("⁶", "^6")
    s = s.replace("⁹", "^9").replace("¹²", "^12")
    # Prefijos SI sensibles a mayúsculas: M no es m. No convertir MG ni MMOL.
    s = s.replace("cells", "").replace("cell", "").replace("células", "")
    # Grafías de recuento, no prefijos generales: K/k=miles, M/mill=millones.
    # /mm³ y /µL son el mismo volumen (aritmética SI, sin factor clínico).
    shorthand = re.fullmatch(r"(k|K|M|mill)/([uU][lL]|mm\^?3)", s)
    if shorthand:
        return "10^3 cells/uL" if shorthand[1] in {"k", "K"} else "10^6 cells/uL"
    aliases = {
        "mg/dl": "mg/dL", "mg/dL": "mg/dL", "mg%": "mg/dL",
        "mg/l": "mg/L", "mg/L": "mg/L",
        "g/dl": "g/dL", "g/dL": "g/dL", "gr/dl": "g/dL", "gr/dL": "g/dL",
        "g/l": "g/L", "g/L": "g/L",
        "mmol/l": "mmol/L", "mmol/L": "mmol/L",
        "umol/l": "umol/L", "umol/L": "umol/L",
        "mEq/l": "mEq/L", "mEq/L": "mEq/L", "meq/l": "mEq/L", "meq/L": "mEq/L",
        "U/l": "U/L", "U/L": "U/L", "UI/L": "U/L", "IU/L": "U/L",
        "UI/l": "U/L", "IU/l": "U/L", "u/l": "U/L",
        "ukat/L": "ukat/L", "ukat/l": "ukat/L",
        "ng/ml": "ng/mL", "ng/mL": "ng/mL",
        "ng/dl": "ng/dL", "ng/dL": "ng/dL",
        "UI/ml": "UI/mL", "UI/mL": "UI/mL", "IU/mL": "UI/mL", "IU/ml": "UI/mL",
        "uUI/mL": "uUI/mL", "uUI/ml": "uUI/mL",
        "uIU/mL": "uUI/mL", "uIU/ml": "uUI/mL",
        "mUI/L": "mUI/L", "mUI/l": "mUI/L", "mIU/L": "mUI/L", "mIU/l": "mUI/L",
        "fL": "fL", "fl": "fL", "%": "%",
        "/mm3": "/uL", "/mm^3": "/uL", "/uL": "/uL", "/ul": "/uL",
    }
    if s in aliases:
        return aliases[s]
    count = re.fullmatch(r"[xX]?10\^(3|6|9|12)/([uU][lL]|mm\^?3|[lL])", s)
    if count:
        power, volume = count.groups()
        volume = "ul" if volume.startswith("mm") else volume.lower()
        return {
            ("3", "ul"): "10^3 cells/uL", ("6", "ul"): "10^6 cells/uL",
            ("9", "l"): "10^9/L", ("12", "l"): "10^12/L",
        }.get((power, volume))
    return None


_OPERATORS = {
    "<": "<", "<=": "<=", ">": ">", ">=": ">=", "≤": "<=", "≥": ">=",
    "menor a": "<", "menor que": "<", "menos de": "<",
    "mayor a": ">", "mayor que": ">", "mas de": ">", "más de": ">",
    "menor o igual a": "<=", "mayor o igual a": ">=",
}
_OP_PATTERN = "|".join(re.escape(op) for op in sorted(_OPERATORS, key=len, reverse=True))
_CELL = re.compile(
    rf"(?P<op>(?i:{_OP_PATTERN}))?\s*(?P<number>[+-]?[0-9]+(?:[.,][0-9]+)*)"
    r"\s*(?P<flag>[HL*↑↓])?",
)


def parsear_numero(texto: str, key: str | None = None, unidad: str | None = None) -> dict:
    """Lee una celda completa, sin buscar números dentro de texto o rangos.

    FT4, T4L, A1c, B12 y 25-OH son etiquetas, no resultados; tampoco se
    extraen los exponentes de una celda de unidad (x 10^6/µL, 10^3/µL).
    La extracción debe conservar esas celdas completas para este control.
    El punto agrupador se admite para recuentos SIN escala; una única coma
    con tres cifras y parte entera no nula es ambigua. No se adivina el locale.
    `value` siempre es None para censurados; su número es solo el límite.
    """
    result = {"value": None, "original_value": None, "original_number": None,
              "flag": None, "censoring": None, "number_rule": None,
              "status": "en_revision", "reason": "numero_no_reconocido"}
    if not isinstance(texto, str) or len(texto) > 128:
        return result
    # No usar search/findall ni recortar letras: se perdería la procedencia
    # del número y un dígito de etiqueta/unidad podría parecer un resultado.
    match = _CELL.fullmatch(texto.strip())
    if not match:
        return result
    token = match["number"]
    result.update(original_value=token, flag=match["flag"])
    unsigned = token.lstrip("+-")
    normalized = normalizar_unidad(unidad)
    rule = "entero"
    numeric = token
    if "." in unsigned and "," in unsigned:
        # Agrupación completa y decimal explícito, p. ej. 1.234,56 o 1,234.56.
        decimal = "," if unsigned.rfind(",") > unsigned.rfind(".") else "."
        group = "." if decimal == "," else ","
        pattern = rf"[1-9][0-9]{{0,2}}(?:{re.escape(group)}[0-9]{{3}})+{re.escape(decimal)}[0-9]+"
        if not re.fullmatch(pattern, unsigned):
            result["reason"] = "agrupacion_invalida"
            return result
        numeric = token.replace(group, "").replace(decimal, ".")
        rule = "agrupacion_y_decimal_explicitos"
    elif "." in unsigned or "," in unsigned:
        sep = "." if "." in unsigned else ","
        pieces = unsigned.split(sep)
        if len(pieces) > 2:
            if not re.fullmatch(rf"[1-9][0-9]{{0,2}}(?:{re.escape(sep)}[0-9]{{3}})+", unsigned):
                result["reason"] = "agrupacion_invalida"
                return result
            numeric = token.replace(sep, "")
            rule = "miles_agrupacion_repetida"
        elif len(pieces[1]) == 3 and int(pieces[0]) != 0:
            # Convención de recuentos enteros por volumen sin prefijo de miles.
            # 7.400 /mm3 y 250.000 /uL; nunca con la escala 10^3/uL.
            # Eritrocitos: un solo grupo no permite resolver la escala.
            if (sep == "." and normalized == "/uL" and key in {"wbc", "platelets"}
                    and re.fullmatch(r"[1-9][0-9]{0,2}\.[0-9]{3}", unsigned)):
                numeric = token.replace(".", "")
                rule = "miles_punto_recuento_sin_escala"
            else:
                result["reason"] = "separador_ambiguo"
                return result
        else:
            numeric = token.replace(",", ".")
            rule = "decimal_coma" if sep == "," else "decimal_punto"
    value = float(numeric)
    if not math.isfinite(value):
        result["reason"] = "numero_no_finito"
        return result
    result.update(original_number=value, number_rule=rule, reason=None)
    if match["op"]:
        result.update(status="censored", censoring={
            "operador": _OPERATORS[match["op"].lower()], "limite": value, "unidad": unidad,
        })
    else:
        result.update(value=value, status="ok")
    return result


# Fuentes verificadas el 2026-10-06. No hay consultas de red en ejecución.
SI_SOURCE = "BIPM, SI Brochure, 9th ed., §§2.3.4, 3, 4: https://www.bipm.org/en/publications/si-brochure"
KATAL_SOURCE = "BIPM, CGPM 21 (1999), res. 12, U=1 umol/min; kat=mol/s: https://doi.org/10.59161/CGPM1999RES12E"
GLUCOSE_SOURCE = "PubChem CID 5793, molecular weight 180.16 g/mol: https://pubchem.ncbi.nlm.nih.gov/compound/5793"
LIPID_SOURCE = "KDIGO 2013 Lipids Guideline, p. ix, mg/dL to mmol/L cholesterol=0.0259: https://kdigo.org/wp-content/uploads/2017/02/KDIGO-2013-Lipids-Guideline-English.pdf"
TG_SOURCE = "CDC NHANES 2017-March 2020, P_TRIGLY, mg/dL to mmol/L=0.01129: https://wwwn.cdc.gov/nchs/data/nhanes/public/2017/datafiles/p_trigly.htm"
CREATININE_SOURCE = "NIDDK, eGFR Equations for Adults, umol/L to mg/dL divide by 88.4: https://www.niddk.nih.gov/research-funding/research-programs/kidney-clinical-research-epidemiology/laboratory/glomerular-filtration-rate-equations/adults"

# (key, unidad normalizada de entrada): (factor a canónica, fuente).
# mmol/L -> mg/dL: masa molar / 10; creatinina usa el factor clínico citado.
CONVERSIONS = {
    ("glucose", "mmol/L"): (180.16 / 10, GLUCOSE_SOURCE),
    ("creatinine", "umol/L"): (1 / 88.4, CREATININE_SOURCE),
    ("triglycerides", "mmol/L"): (1 / 0.01129, TG_SOURCE),
    ("crp", "mg/L"): (0.1, SI_SOURCE),
    ("albumin", "g/L"): (0.1, SI_SOURCE),
    ("hemoglobin", "g/L"): (0.1, SI_SOURCE),
    ("alkaline_phosphatase", "ukat/L"): (60.0, KATAL_SOURCE),
    ("tsh", "mUI/L"): (1.0, SI_SOURCE),
}
for _key in ("hdl", "ldl", "total_cholesterol"):
    CONVERSIONS[(_key, "mmol/L")] = (1 / 0.0259, LIPID_SOURCE)
for _key in ("sodium", "potassium", "chloride"):
    CONVERSIONS[(_key, "mEq/L")] = (1.0, "Ion monovalente: 1 mmol = 1 mEq (carga absoluta = 1)")
for _key in ("wbc", "platelets"):
    CONVERSIONS[(_key, "/uL")] = (0.001, SI_SOURCE)
    CONVERSIONS[(_key, "10^9/L")] = (1.0, SI_SOURCE)
CONVERSIONS[("rbc", "/uL")] = (0.000001, SI_SOURCE)
CONVERSIONS[("rbc", "10^12/L")] = (1.0, SI_SOURCE)


def convertir(key: str, numero: float, unidad: str | None) -> dict:
    """Convierte un número ya desambiguado. No evalúa plausibilidad ni censura.

    Usar interpretar_resultado para celdas extraídas. PCR queda siempre pendiente
    de confirmación humana del método, incluso con unidad canónica.
    """
    result = {"value": None, "unit": canonical_unit(key), "original_number": numero,
              "original_unit": unidad, "conversion_applied": None,
              "status": "requiere_revision", "reason": None,
              "method_unconfirmed": key == "crp"}
    if isinstance(numero, bool) or not isinstance(numero, (int, float)):
        result.update(status="en_revision", reason="numero_no_valido", original_number=None)
        return result
    try:
        finite = math.isfinite(numero)
    except OverflowError:
        finite = False
    if not finite:
        result.update(status="en_revision", reason="numero_no_finito", original_number=None)
        return result
    normalized = normalizar_unidad(unidad)
    if result["unit"] is None:
        result["reason"] = "key_desconocida"
        return result
    if normalized is None:
        result["reason"] = "unidad_ausente_o_desconocida"
        return result
    if normalized == result["unit"]:
        value = float(numero)
    else:
        conversion = CONVERSIONS.get((key, normalized))
        if conversion is None:
            result["reason"] = "conversion_sin_fuente_o_unidad_incompatible"
            return result
        factor, source = conversion
        value = numero * factor
        result["conversion_applied"] = {"factor": factor, "from_unit": unidad,
                                        "to_unit": result["unit"], "source": source}
    if not math.isfinite(value):
        result.update(status="en_revision", reason="conversion_no_finita")
        return result
    result.update(value=value, status="method_unconfirmed" if key == "crp" else "ok",
                  reason="metodo_pcr_no_confirmado" if key == "crp" else None)
    return result


def interpretar_resultado(key: str, texto_valor: str, texto_unidad: str | None) -> dict:
    """Campo del contrato B, sin LOINC; entrada: key y celdas separadas.

    Única API de aceptación: lectura, censura, conversión y plausibilidad.
    El integrador agrega page desde la geometría y filtra SOLO status == ok.
    Jamás calcula con original_number ni con el límite de censoring.
    """
    from plausibilidad_lab import evaluar_plausibilidad

    parsed = parsear_numero(texto_valor, key, texto_unidad)
    field = {"key": key, "value": None, "unit": canonical_unit(key),
             "original_value": parsed["original_value"],
             "original_number": parsed["original_number"], "original_unit": texto_unidad,
             "conversion_applied": None, "status": parsed["status"],
             "censoring": parsed["censoring"], "flag": parsed["flag"],
             "lab_flag": parsed["flag"], "page": None,
             "number_rule": parsed["number_rule"], "reason": parsed["reason"],
             "method_unconfirmed": key == "crp", "plausibility": None,
             "needs_clinical_review": False}
    if parsed["status"] == "en_revision":
        return field
    if parsed["censoring"] is not None:
        # La cota permanece en su unidad impresa; ni se convierte ni se somete
        # a la guarda de un resultado exacto. Aun una unidad sin soporte no
        # debe hacer perder el comparador o convertirlo en valor calculable.
        normalized = normalizar_unidad(texto_unidad)
        if field["unit"] is None:
            field["reason"] = "key_desconocida"
        elif normalized is None:
            field["reason"] = "unidad_ausente_o_desconocida"
        elif normalized != field["unit"] and (key, normalized) not in CONVERSIONS:
            field["reason"] = "conversion_sin_fuente_o_unidad_incompatible"
        return field
    conversion = convertir(key, parsed["original_number"], texto_unidad)
    field.update(conversion)
    if conversion["value"] is None:
        return field
    plausibility = evaluar_plausibilidad(key, conversion["value"])
    field["plausibility"] = plausibility
    if not plausibility["accepted"]:
        field.update(value=None, status="en_revision", reason=plausibility["reason"],
                     needs_clinical_review=True)
    return field
