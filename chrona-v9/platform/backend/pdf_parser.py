from __future__ import annotations

import io
import hashlib
import re
import unicodedata

import pdfplumber

import capa_texto_pdf
import demografia_pdf
import lector_filas
import resolutor_marcadores
import unidades_lab


MAX_PDF_BYTES = 10 * 1024 * 1024

# Keep this order aligned with the frozen 31-field comparator schema. Missing
# fields are returned in this order so the response is deterministic.
SUPPORTED_FIELDS = (
    "albumin",
    "creatinine",
    "bun",
    "uric_acid",
    "calcium",
    "phosphorus",
    "sodium",
    "potassium",
    "chloride",
    "alt",
    "ast",
    "ggt",
    "alkaline_phosphatase",
    "bilirubin",
    "wbc",
    "lymphocyte_pct",
    "monocyte_pct",
    "neutrophil_pct",
    "rbc",
    "hemoglobin",
    "hematocrit",
    "mcv",
    "rdw",
    "platelets",
    "hba1c",
    "glucose",
    "hdl",
    "total_cholesterol",
    "ldl",
    "triglycerides",
    "crp",
)

EXPECTED_UNITS = {
    "albumin": "g/dL",
    "creatinine": "mg/dL",
    "bun": "mg/dL",
    "uric_acid": "mg/dL",
    "calcium": "mg/dL",
    "phosphorus": "mg/dL",
    "sodium": "mmol/L",
    "potassium": "mmol/L",
    "chloride": "mmol/L",
    "alt": "U/L",
    "ast": "U/L",
    "ggt": "U/L",
    "alkaline_phosphatase": "U/L",
    "bilirubin": "mg/dL",
    "wbc": "10^3 cells/uL",
    "lymphocyte_pct": "%",
    "monocyte_pct": "%",
    "neutrophil_pct": "%",
    "rbc": "10^6 cells/uL",
    "hemoglobin": "g/dL",
    "hematocrit": "%",
    "mcv": "fL",
    "rdw": "%",
    "platelets": "10^3 cells/uL",
    "hba1c": "%",
    "glucose": "mg/dL",
    "hdl": "mg/dL",
    "total_cholesterol": "mg/dL",
    "ldl": "mg/dL",
    "triglycerides": "mg/dL",
    "crp": "mg/dL",
    # Supplementary markers ("Tiroides y micronutrientes"). Units are the ones
    # documented in the ENS 2016-2017 laboratory technical sheets ("Pdf 25
    # hidroxi", "Pdf TSH", "Pdf TF4", "Pdf Anti TPO", "Pdf folato serico").
    "vitamin_d_25oh": "ng/mL",
    "tsh": "uUI/mL",
    "free_t4": "ng/dL",
    "anti_tpo": "UI/mL",
    "folate_serum": "ng/mL",
}

# Parsed like the core fields but kept outside the frozen 31-field schema: they
# are returned under "supplementary_biomarkers" and never count toward
# supported_total, recognized_count or the comparator coverage.
SUPPLEMENTARY_FIELDS = ("vitamin_d_25oh", "tsh", "free_t4", "anti_tpo", "folate_serum")


def _fold(text: str) -> str:
    """Uppercase labels and remove accents without changing numeric content."""
    normalized = unicodedata.normalize("NFKD", text or "")
    return "".join(char for char in normalized if not unicodedata.combining(char)).upper()


# Aliases are deliberately anchored at the beginning of a result row. This
# prevents prose and reference-range explanations later in a report from being
# interpreted as measurements.
ALIASES = {
    "albumin": (r"ALBUMINA\b", r"ALBUMIN\b"),
    "creatinine": (r"CREATININA\b", r"CREATININE\b"),
    "bun": (r"NITROGENO\s+UREICO\b", r"UREA\s+NITROGEN\b", r"BUN\b"),
    "uric_acid": (r"ACIDO\s+URICO\b", r"URIC\s+ACID\b"),
    "calcium": (r"CALCIO\b", r"CALCIUM\b"),
    "phosphorus": (r"FOSFORO\b", r"PHOSPHORUS\b"),
    "sodium": (r"SODIO\b", r"SODIUM\b"),
    "potassium": (r"POTASIO\b", r"POTASSIUM\b"),
    "chloride": (r"CLORO\b", r"CLORURO\b", r"CHLORIDE\b"),
    "alt": (
        r"TRANSAMINASA\s+PIRUVICA(?:\s*\(\s*GPT\s*\))?\b",
        r"ALANINA\s+AMINOTRANSFERASA\b",
        r"ALT(?:\s*[/\-]\s*GPT)?\b",
        r"GPT\b",
    ),
    "ast": (
        r"TRANSAMINASA\s+OXALOACETICA(?:\s*\(\s*(?:GOT|AST|LDH)\s*\))?\b",
        r"ASPARTATO\s+AMINOTRANSFERASA\b",
        r"AST(?:\s*[/\-]\s*GOT)?\b",
        r"GOT\b",
    ),
    "ggt": (
        r"GAMA\s+GLUTAMIL\s+TRANSPEPTIDASA\b",
        r"GAMMA\s+GLUTAMIL\s+TRANSFERASA\b",
        r"GGT\b",
    ),
    "alkaline_phosphatase": (r"FOSFATASA\s+ALCALINA\b", r"ALKALINE\s+PHOSPHATASE\b", r"ALP\b"),
    "bilirubin": (r"BILIRRUBINA\s+TOTAL\b", r"TOTAL\s+BILIRUBIN\b"),
    "wbc": (r"RECUENTO\s+DE\s+LEUCOCITOS\b", r"WHITE\s+BLOOD\s+CELLS?\b", r"WBC\b"),
    "lymphocyte_pct": (r"LINFOCITOS\b", r"LYMPHOCYTES?\b"),
    "monocyte_pct": (r"MONOCITOS\b", r"MONOCYTES?\b"),
    "neutrophil_pct": (r"SEGMENTADOS\b", r"NEUTROFILOS\b", r"NEUTROPHILS?\b"),
    "rbc": (r"RECUENTO\s+DE\s+ERITROCITOS\b", r"RED\s+BLOOD\s+CELLS?\b", r"RBC\b"),
    "hemoglobin": (r"HEMOGLOBINA\b", r"HEMOGLOBIN\b"),
    "hematocrit": (r"HEMATOCRITO\b", r"HEMATOCRIT\b"),
    "mcv": (r"V\s*\.?\s*C\s*\.?\s*M\s*\.?\b", r"MCV\b"),
    "rdw": (r"R\s*\.?\s*D\s*\.?\s*W\s*\.?\b",),
    "platelets": (r"RECUENTO\s+DE\s+PLAQUETAS\b", r"PLAQUETAS\b", r"PLATELETS?\b"),
    "hba1c": (
        r"HEMOGLOBINA\s+GLICOSILADA\b",
        r"HEMOGLOBINA\s+GLICADA\b",
        r"HBA\s*1C\b",
        r"A1C\b",
    ),
    "glucose": (r"GLUCOSA(?:\s+(?:BASAL|EN\s+AYUNAS))?\b", r"GLUCOSE\b"),
    "hdl": (r"COLESTEROL\s+HDL\b", r"HDL(?:\s+CHOLESTEROL)?\b"),
    "total_cholesterol": (r"COLESTEROL\s+TOTAL\b", r"TOTAL\s+CHOLESTEROL\b"),
    "ldl": (r"COLESTEROL\s+LDL\b", r"LDL(?:\s+CHOLESTEROL)?\b"),
    "triglycerides": (r"TRIGLICERIDOS\b", r"TRIGLYCERIDES?\b"),
    "crp": (
        r"PROTEINA\s+C\s+REACTIVA\b",
        r"P\s*\.?\s*C\s*\.?\s*R\s*\.?\b",
        r"C\s*[- ]?\s*REACTIVE\s+PROTEIN\b",
        r"CRP\b",
    ),
    "vitamin_d_25oh": (
        r"25\s*-?\s*(?:OH|HIDROXI)\s*-?\s*VITAMINA\s+D(?:\s*\(?\s*D2\s*\+\s*D3\s*\)?)?\b",
        r"VITAMINA\s+D\b",
    ),
    "tsh": (
        r"HORMONA\s+TIROESTIMULANTE\b",
        r"HORMONA\s+ESTIMULANTE\s+DE\s+(?:LA\s+)?TIROIDES\b",
        r"TIROTROPINA\b",
        r"TSH\b",
    ),
    "free_t4": (
        r"TIROXINA\s+LIBRE\b",
        r"T4\s+LIBRE\b",
        r"T4L\b",
        r"FT4\b",
        r"FREE\s+T4\b",
    ),
    "anti_tpo": (
        r"ANTICUERPOS?\s+ANTI\s*-?\s*PEROXIDASA(?:\s+TIROIDEA)?\b",
        r"ANTI\s*-?\s*TPO\b",
    ),
    "folate_serum": (
        r"FOLATO\b(?!\s+(?:ERITROCITARIO|INTRAERITROCITARIO))",
        r"ACIDO\s+FOLICO\b(?!\s+(?:ERITROCITARIO|INTRAERITROCITARIO))",
        r"FOLATE\b",
    ),
}

_COMPILED_ALIASES = {
    field: tuple(re.compile(rf"^\s*(?:{alias})", re.IGNORECASE) for alias in aliases)
    for field, aliases in ALIASES.items()
}

# These assays can be present in a laboratory report but are intentionally not
# mapped into the frozen 31-field CHRONA schema. We report only their normalized
# names (never their values or source rows) so the UI can explain that they were
# seen but not used.
UNSUPPORTED_ALIASES = {
    "vitamin_b12": (r"VITAMINA\s+B\s*12\b",),
    "ferritin": (r"FERRITINA\b",),
    "vldl": (r"COLESTEROL\s+VLDL\b", r"VLDL\b"),
    "direct_bilirubin": (r"BILIRRUBINA\s+DIRECTA\b",),
    "indirect_bilirubin": (r"BILIRRUBINA\s+INDIRECTA\b",),
    "prothrombin_time": (r"TPO\.?\s+PROTROMBINA\b", r"TIEMPO\s+DE\s+PROTROMBINA\b"),
    "prothrombin_pct": (r"PROTROMBINA\s*\(\s*%\s*\)\b",),
    "inr": (r"INR\b",),
    "uremia": (r"UREMIA\b",),
    "total_proteins": (r"PROTEINAS\s+TOTALES\b",),
    "ldh": (r"DESHIDROGENASA\s+LACTICA\b", r"LDH\b"),
    "homa_ir": (r"HOMA(?:\s*\(\s*IR\s*\)|\s*[- ]?IR)?\b",),
    "fasting_insulin": (r"INSULINA\s+BASAL\b",),
    # Total thyroxine is not free T4: it is seen but never mapped to free_t4.
    "total_t4": (
        r"T4\s+TOTAL\b",
        r"TIROXINA\s+TOTAL\b",
        r"TIROXINA\s*\(\s*T4\s*\)",
        r"T4\b(?!\s*(?:LIBRE|L\b))",
    ),
}
_COMPILED_UNSUPPORTED = {
    field: tuple(re.compile(rf"^\s*(?:{alias})", re.IGNORECASE) for alias in aliases)
    for field, aliases in UNSUPPORTED_ALIASES.items()
}

def _unit_key(unit: str) -> str:
    key = unicodedata.normalize("NFKC", unit or "")
    key = key.replace("µ", "u").replace("μ", "u").replace("Μ", "u")
    key = key.replace("³", "^3").replace("⁶", "^6")
    key = re.sub(r"\s+", "", key).lower()
    key = key.replace("cells", "cells")
    return key


def _safe_unit_display(unit: str) -> str:
    compact = re.sub(r"\s+", "", unicodedata.normalize("NFKC", unit or ""))
    conventional = {
        "g/dl": "g/dL",
        "gr/dl": "gr/dL",
        "mg/dl": "mg/dL",
        "mmol/l": "mmol/L",
        "meq/l": "mEq/L",
        "u/l": "U/L",
        "ui/l": "UI/L",
        "iu/l": "IU/L",
        "k/ul": "k/uL",
        "m/ul": "M/uL",
        "fl": "fL",
        "%": "%",
        "ng/ml": "ng/mL",
        "ng/dl": "ng/dL",
        "pg/ml": "pg/mL",
        "uui/ml": "uUI/mL",
        "uiu/ml": "uIU/mL",
        "mui/l": "mUI/L",
        "mui/ml": "mUI/mL",
        "ui/ml": "UI/mL",
        "iu/ml": "IU/mL",
        "u/ml": "U/mL",
        "nmol/l": "nmol/L",
        "pmol/l": "pmol/L",
    }
    return conventional.get(_unit_key(compact), compact)



# --------------------------------------------------------------------------- lectura v2 (plataforma-v2)
#
# Integra los carriles de la corrida «ingesta»:
# - lector_filas: parte cada línea en etiqueta / unidad / resultado / referencia / anterior, en cualquier orden;
# - resolutor_marcadores (A): etiqueta -> key, o None + motivo y candidatas;
# - unidades_lab + plausibilidad_lab (B): lectura del número, censura, conversión con fuente y plausibilidad;
# - capa_texto_pdf + demografia_pdf (C): aviso de PDF sin texto, fechas, edad (toma − nacimiento) y sexo.
# Contrato de salida: «Contrato B» de orquesta/olas/ingesta/ESPEC.md (schema_version 2) más las claves antiguas.

SCHEMA_VERSION = 2
MENSAJE_SIN_TEXTO = capa_texto_pdf.MENSAJE_SIN_TEXTO
_CATALOGO = resolutor_marcadores.cargar_catalogo()
_LOINC = {
    marcador["key"]: (marcador.get("loinc_code") if marcador.get("loinc_verified") else None,
                      bool(marcador.get("loinc_verified") and marcador.get("loinc_code")))
    for marcador in _CATALOGO["marcadores"]
}
_GRUPO_CORE = set(SUPPORTED_FIELDS)
_GRUPO_SUPP = set(SUPPLEMENTARY_FIELDS)


def _has_percent_differential_context(page_text: str) -> bool:
    folded = _fold(page_text)
    return bool(
        re.search(r"RESULTADO\s*%", folded)
        and re.search(r"(?:RCTO\.?|RECUENTO)\s+ABSOLUTO", folded)
    )


def _es_razon_o_indice(etiqueta: str) -> bool:
    tokens = resolutor_marcadores.tokens(etiqueta)
    return any(
        token in resolutor_marcadores.TOKENS_RAZON_INDICE
        or token.startswith(resolutor_marcadores.RAICES_RAZON_INDICE)
        for token in tokens
    )


def _factor_rango(key: str, campo: dict, adicional: bool) -> float | None:
    """Factor del rango impreso: el MISMO que el valor. Sin factor, el rango queda solo como texto."""
    if adicional:
        return 1.0
    if campo.get("conversion_applied"):
        return campo["conversion_applied"]["factor"]
    unidad = unidades_lab.normalizar_unidad(campo.get("original_unit"))
    canonica = unidades_lab.canonical_unit(key)
    if unidad is not None and unidad == canonica:
        return 1.0
    if campo.get("status") == "censored" and unidad is not None:
        conversion = unidades_lab.CONVERSIONS.get((key, unidad))
        return conversion[0] if conversion else None
    return None


def _lab_reference(texto: str | None, key: str | None, campo: dict, adicional: bool) -> dict | None:
    if not texto:
        return None
    tipo, token_min, token_max = lector_filas.tipo_y_limites(texto)
    referencia = {"texto": texto, "min": None, "max": None, "tipo": tipo}
    factor = _factor_rango(key, campo, adicional) if tipo != "otro" else None
    if factor is None:
        return referencia
    limites = {}
    for nombre, token in (("min", token_min), ("max", token_max)):
        if token is None:
            limites[nombre] = None
            continue
        leido = unidades_lab.parsear_numero(token, None if adicional else key, campo.get("original_unit"))
        if leido["original_number"] is None:
            return referencia  # separador ambiguo: solo texto
        limites[nombre] = leido["original_number"] * factor
    referencia.update(limites)
    return referencia


def _campo_36(key: str, fila: lector_filas.Fila) -> dict:
    texto_valor = fila.valor if fila.bandera is None else f"{fila.valor} {fila.bandera}"
    campo = unidades_lab.interpretar_resultado(key, texto_valor, fila.unidad)
    if campo.get("plausibility") and not campo["plausibility"].get("accepted"):
        # El valor convertido queda a la espera de la confirmación explícita de la persona; nunca entra solo.
        convertido = unidades_lab.convertir(key, campo["original_number"], fila.unidad)
        campo["valor_por_confirmar"] = convertido.get("value")
    loinc_code, loinc_verified = _LOINC.get(key, (None, False))
    campo.update(page=fila.pagina, loinc_code=loinc_code, loinc_verified=loinc_verified,
                 grupo="core" if key in _GRUPO_CORE else "supplementary")
    campo["lab_reference"] = _lab_reference(fila.referencia, key, campo, adicional=False)
    return campo


def _campo_adicional(key: str, fila: lector_filas.Fila) -> dict:
    texto_valor = fila.valor if fila.bandera is None else f"{fila.valor} {fila.bandera}"
    leido = unidades_lab.parsear_numero(texto_valor, None, fila.unidad)
    campo = {
        "key": key, "grupo": "adicional", "value": leido["value"], "unit": fila.unidad,
        "original_value": leido["original_value"], "original_number": leido["original_number"],
        "original_unit": fila.unidad, "conversion_applied": None, "status": leido["status"],
        "censoring": leido["censoring"], "flag": leido["flag"], "lab_flag": leido["flag"],
        "reason": leido["reason"], "page": fila.pagina, "loinc_code": None, "loinc_verified": False,
        "in_calculations": False,
    }
    campo["lab_reference"] = _lab_reference(fila.referencia, key, campo, adicional=True)
    return campo


def _identidad(campo: dict):
    if campo.get("censoring"):
        c = campo["censoring"]
        return ("c", c["operador"], c["limite"], unidades_lab.normalizar_unidad(c.get("unidad")))
    if campo.get("value") is not None:
        return ("v", round(float(campo["value"]), 6))
    return ("o", campo.get("original_number"), unidades_lab.normalizar_unidad(campo.get("original_unit")))


def _fusionar(key: str, candidatos: list[dict], notas: list[str]) -> tuple[dict, bool]:
    """Un analito repetido con el mismo valor cuenta como uno; con valores distintos es una pregunta."""
    compatibles = [c for c in candidatos if c["status"] != "requiere_revision"]
    pool = compatibles or candidatos
    distintos = {_identidad(c) for c in pool}
    if len(distintos) > 1:
        notas.append(f"duplicate_candidates:{key}:{len(candidatos)}:conflicting:not_autocompleted")
        base = pool[0]
        return {
            "key": key, "grupo": base.get("grupo"), "value": None, "unit": base.get("unit"),
            "original_value": None, "original_number": None, "original_unit": None, "conversion_applied": None,
            "status": "en_revision", "censoring": None, "flag": None, "lab_flag": None, "lab_reference": None,
            "reason": "conflicto_valores", "page": base.get("page"), "loinc_code": base.get("loinc_code"),
            "loinc_verified": base.get("loinc_verified", False),
            "candidatas_valores": [
                {"original_value": c.get("original_value"), "original_unit": c.get("original_unit"),
                 "value": c.get("value"), "page": c.get("page")}
                for c in pool
            ],
        }, True
    elegido = dict(pool[0])
    if elegido.get("lab_reference") is None:
        elegido["lab_reference"] = next((c["lab_reference"] for c in pool if c.get("lab_reference")), None)
    if elegido.get("lab_flag") is None:
        bandera = next((c["lab_flag"] for c in pool if c.get("lab_flag")), None)
        elegido["lab_flag"] = elegido["flag"] = bandera
    if len(candidatos) > 1:
        tipo = "identical" if len({_identidad(c) for c in candidatos}) == 1 else "mixed_units"
        notas.append(f"duplicate_candidates:{key}:{len(candidatos)}:{tipo}:selected_unit_compatible_then_earliest")
    return elegido, False


def _parse_extracted_pages(page_texts: list[str], text_layer: dict | None = None) -> dict:
    # El texto crudo existe solo durante esta función: nunca se devuelve ni se escribe a disco.
    if text_layer is None:
        text_layer = {"text_layer": True, "text_layer_reason": None, "message": None}
    notas: list[str] = ["Extraccion automatica conservadora: revise los valores detectados antes de analizarlos."]
    por_key: dict[str, list[dict]] = {}
    adicionales: dict[str, list[dict]] = {}
    preguntas: list[dict] = []
    contexto_porcentaje = {i + 1: _has_percent_differential_context(t) for i, t in enumerate(page_texts)}

    # Se lee todo texto disponible. El aviso de escaneo (capa_texto_pdf) se informa aparte: una página corta legítima
    # (M3 de la ronda 4) no debe perder sus filas, y un escaneo real no trae texto que leer.
    filas = lector_filas.leer_filas(page_texts)
    for fila in filas:
        resolucion = resolutor_marcadores.resolver(fila.etiqueta)
        key = resolucion["key"]
        if key is None:
            candidatas = [k for k in resolucion.get("candidatas") or [] if k in _GRUPO_CORE | _GRUPO_SUPP]
            if candidatas and not _es_razon_o_indice(fila.etiqueta):
                preguntas.append({
                    "tipo": "etiqueta_ambigua", "reason": resolucion["reason"], "candidatas": candidatas,
                    "original_value": fila.valor, "original_unit": fila.unidad, "page": fila.pagina,
                })
            continue
        if resolucion["grupo"] == resolutor_marcadores.GRUPO_ADICIONAL:
            adicionales.setdefault(key, []).append(_campo_adicional(key, fila))
            continue
        if resolucion["requiere_porcentaje"]:
            unidad = unidades_lab.normalizar_unidad(fila.unidad)
            if unidad is None and fila.unidad is None and contexto_porcentaje.get(fila.pagina):
                fila.unidad = "%"
            elif unidad != "%":
                notas.append(f"recuento_absoluto_descartado:{key}")
                continue
        campo = _campo_36(key, fila)
        if resolucion.get("metodo"):
            campo["metodo"] = resolucion["metodo"]
        por_key.setdefault(key, []).append(campo)

    fields: list[dict] = []
    conflicted_fields: list[str] = []
    for key in list(SUPPORTED_FIELDS) + list(SUPPLEMENTARY_FIELDS):
        if key not in por_key:
            continue
        campo, conflicto = _fusionar(key, por_key[key], notas)
        if conflicto:
            conflicted_fields.append(key)
        elif campo["status"] == "requiere_revision":
            notas.append(f"unit_review_required:{key}")
        fields.append(campo)

    additional_fields = []
    for key, candidatos in adicionales.items():
        campo, conflicto = _fusionar(key, candidatos, notas)
        additional_fields.append(campo)

    biomarkers = {c["key"]: c["value"] for c in fields if c["key"] in _GRUPO_CORE and c["status"] == "ok"}
    supplementary = {c["key"]: c["value"] for c in fields if c["key"] in _GRUPO_SUPP and c["status"] == "ok"}
    unit_errors = {}
    detected_units = {}
    for c in fields:
        if c["status"] == "requiere_revision":
            unidad = _safe_unit_display(c.get("original_unit") or "") or "sin unidad"
            unit_errors[c["key"]] = f"Unidad reportada {unidad}; se esperaba {EXPECTED_UNITS[c['key']]}."
            detected_units[c["key"]] = unidad
        elif c.get("value") is not None or c.get("original_number") is not None:
            detected_units[c["key"]] = c.get("unit") or EXPECTED_UNITS[c["key"]]
    con_valor = [c["key"] for c in additional_fields if c.get("original_number") is not None]

    demografia = demografia_pdf.extraer_demografia(page_texts)
    identificadores = demografia_pdf.detectar_identificadores(page_texts)
    folded_text = _fold("\n".join(page_texts))
    document = dict(text_layer)
    document.update(demografia)
    document.setdefault("age", None)
    document.setdefault("sex", None)
    document["requiere_confirmacion"] = {"age": True, "sex": True, "fecha_nacimiento": True}

    return {
        "schema_version": SCHEMA_VERSION,
        "document": document,
        "fields": fields,
        "additional_fields": additional_fields,
        "questions": preguntas,
        "age": document.get("age"),
        "sex": document.get("sex"),
        "fecha_toma": document.get("fecha_toma"),
        "biomarkers": biomarkers,
        "unit_errors": unit_errors,
        "detected_units": detected_units,
        "supported_total": len(SUPPORTED_FIELDS),
        "recognized_count": len(biomarkers),
        "missing_fields": [key for key in SUPPORTED_FIELDS if key not in biomarkers],
        "conflicted_fields": conflicted_fields,
        "supplementary_fields": list(SUPPLEMENTARY_FIELDS),
        "supplementary_biomarkers": supplementary,
        "supplementary_missing_fields": [key for key in SUPPLEMENTARY_FIELDS if key not in supplementary],
        "unsupported_detected": con_valor,
        "unsupported_detected_count": len(con_valor),
        "pages": len(page_texts),
        "text_layer": document.get("text_layer"),
        "contains_direct_identifiers": bool(
            identificadores["contains_direct_identifiers"]
            or re.search(r"\b(?:RUT(?:/ID)?|NOMBRE|F\.?\s*NAC|FECHA\s+DE\s+NACIMIENTO)\b", folded_text)
        ),
        "raw_text_retained": False,
        "extraction_notes": notas,
    }


# Algunos laboratorios imprimen las flechas ↑ ↓ y los signos ≤ ≥ con la fuente Symbol sin tabla de caracteres:
# pdfplumber los decodifica con StandardEncoding y salen como «›», «ﬂ», «£», «‡». Solo se corrigen en esa fuente.
_SYMBOL_STANDARD = {"›": "↑", "ﬂ": "↓", "£": "≤", "‡": "≥"}


def _texto_pagina(page) -> str:
    for char in page.chars:
        if "symbol" in str(char.get("fontname", "")).lower() and char["text"] in _SYMBOL_STANDARD:
            char["text"] = _SYMBOL_STANDARD[char["text"]]
    return page.extract_text()


def parse_pdf_bytes(content: bytes) -> dict:
    if len(content) > MAX_PDF_BYTES:
        raise ValueError("El PDF supera el limite de 10 MB")
    # Check the actual bytes, independently of the extension and declared MIME type.
    if not content.lstrip().startswith(b"%PDF-"):
        raise ValueError("El archivo no contiene un PDF válido")
    with pdfplumber.open(io.BytesIO(content)) as pdf:
        page_texts = [(_texto_pagina(page) or "") for page in pdf.pages]
        capa = capa_texto_pdf.detectar_capa_texto(pdf)
        # A page with both pictures and text may carry hidden OCR. This only
        # restricts the review UI, never changes the parsed values or units.
        illustrated = [i for i, page in enumerate(pdf.pages, 1) if page.images]
    text_layer = {
        "text_layer": bool(capa.get("text_layer")),
        "text_layer_reason": capa.get("reason"),
        "message": capa.get("message"),
    }
    result = _parse_extracted_pages(page_texts, text_layer)
    result["document"]["pages_with_images"] = illustrated
    result["document"]["content_sha256"] = hashlib.sha256(content).hexdigest()
    return result
