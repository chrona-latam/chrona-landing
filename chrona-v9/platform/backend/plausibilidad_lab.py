"""Revisión de ingesta con percentiles existentes, sin reglas clínicas nuevas.

Lee los dos JSON locales de referencia, sin escribir ni acceder a la red.
Fuera de sus extremos se pide confirmación; no se corrige ni imputa el valor.
La envolvente sin sexo/edad no es un intervalo clínico ni un percentil personal.
"""
from __future__ import annotations

from copy import deepcopy
import json
import math
from pathlib import Path

from unidades_lab import CANONICAL_UNITS


# Propuestas operativas (NO fuentes clínicas). La tarea permite límites
# pendientes siempre que cada uno lleve needs_clinical_review=True.
# Todos los valores se expresan en la unidad canónica del analito.
_PROPOSED_CEILINGS = {
    "albumin": 20, "creatinine": 100, "bun": 1000, "uric_acid": 100,
    "calcium": 100, "phosphorus": 100, "sodium": 300, "potassium": 30,
    "chloride": 300, "alt": 100000, "ast": 100000, "ggt": 100000,
    "alkaline_phosphatase": 100000, "bilirubin": 200, "wbc": 1000,
    "lymphocyte_pct": 100, "monocyte_pct": 100, "neutrophil_pct": 100,
    "rbc": 30, "hemoglobin": 40, "hematocrit": 100, "mcv": 300,
    "rdw": 1000, "platelets": 5000, "hba1c": 100, "glucose": 3000,
    "hdl": 1000, "total_cholesterol": 5000, "ldl": 5000,
    "triglycerides": 20000, "crp": 1000, "vitamin_d_25oh": 10000,
    "tsh": 10000, "free_t4": 1000, "anti_tpo": 1000000, "folate_serum": 10000,
}
# Decisión 6 / ronda 4: extremos de metadata.percentiles (hoy 2.5 y 97.5).
# reference_ranges.json: biomarkers y supplementary_biomarkers, bands y
# superseded_bands (NHANES conservado cuando ENS reemplaza una banda).
# ens_reference_aggregates.json: markers.<key>.bands (ENS publicado).
# No se usan percentile_ci, excluded_reference_groups ni datos individuales.
_REFERENCE_FILES = (
    ("reference_ranges.json", ("biomarkers", "supplementary_biomarkers"),
     ("bands", "superseded_bands")),
    ("ens_reference_aggregates.json", ("markers",), ("bands",)),
)


def _finite_number(value) -> bool:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(value)
    except OverflowError:
        return False


def _cargar_limites() -> dict:
    """Carga una vez por proceso; una fuente ilegible no habilita el piso 0."""
    limits = {
        key: {"min": 0.0, "max": float(ceiling), "unit": CANONICAL_UNITS[key],
              "source": None, "sources": [], "verified": False,
              "needs_clinical_review": True,
              "basis": "guarda_operativa_amplia_no_intervalo_clinico",
              "reference_status": "sin_percentiles_pendiente"}
        for key, ceiling in _PROPOSED_CEILINGS.items()
    }
    sources = {key: [] for key in limits}
    try:
        for filename, sections, band_sections in _REFERENCE_FILES:
            data = json.loads(Path(__file__).with_name(filename).read_text(encoding="utf-8"))
            percentiles = data["metadata"]["percentiles"]
            if (len(percentiles) < 2 or
                    not all(_finite_number(p) and 0 <= p <= 100 for p in percentiles)):
                raise ValueError("percentiles_invalidos")
            extremes = [min(percentiles), max(percentiles)]
            if extremes[0] == extremes[1]:
                raise ValueError("percentiles_sin_extremos")
            low_key, high_key = ["p" + f"{p:g}".replace(".", "_") for p in extremes]
            for section in sections:
                for key, marker in data[section].items():
                    if key not in limits:
                        continue
                    for band_section in band_sections:
                        bands = marker.get(band_section, [])
                        if not bands:
                            continue
                        # No asumir otra unidad ni convertir referencias sin fuente.
                        if marker["unit"] != CANONICAL_UNITS[key]:
                            raise ValueError("unidad_de_referencia_incompatible")
                        for band in bands:
                            low, high = band[low_key], band[high_key]
                            if not (_finite_number(low) and _finite_number(high) and low <= high):
                                raise ValueError("extremos_invalidos")
                        sources[key].append({
                            "file": "platform/backend/" + filename,
                            "section": f"{section}.{key}.{band_section}",
                            "percentiles": extremes,
                            "min": min(b[low_key] for b in bands),
                            "max": max(b[high_key] for b in bands),
                        })
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        # Un despliegue incompleto o una fuente dañada exige revisión explícita.
        # No confundirlo con una key sin percentiles en archivos válidos.
        for entry in limits.values():
            entry["reference_status"] = "referencias_no_disponibles"
        return limits
    for key, entries in sources.items():
        if entries:
            limits[key].update(
                min=min(entry["min"] for entry in entries),
                max=max(entry["max"] for entry in entries),
                source="; ".join(f'{entry["file"]}#{entry["section"]}' for entry in entries),
                sources=entries, basis="extremos_percentiles_disponibles",
                reference_status="disponibles",
            )
    return limits


LIMITS = _cargar_limites()


def evaluar_plausibilidad(key: str, valor: float) -> dict:
    """Evalúa un número exacto ya convertido a la unidad canónica.

    `accepted` solo indica que pasa esta guarda, no normalidad ni validación
    clínica. No usar con límites censurados; el límite no es una observación.
    """
    limits = LIMITS.get(key)
    result = {"accepted": False, "status": "en_revision", "reason": None,
              "limits": deepcopy(limits) if limits else None,
              "needs_clinical_review": True, "verified": False}
    if limits is None:
        result["reason"] = "plausibilidad_sin_regla"
        return result
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        result["reason"] = "numero_no_valido"
        return result
    try:
        finite = math.isfinite(valor)
    except OverflowError:
        finite = False
    if not finite:
        result["reason"] = "numero_no_finito"
    elif limits["reference_status"] == "referencias_no_disponibles":
        result["reason"] = "referencias_no_disponibles"
    elif valor < 0 or valor > _PROPOSED_CEILINGS[key]:
        result["reason"] = "fuera_de_plausibilidad"
    elif not limits["min"] <= valor <= limits["max"]:
        result["reason"] = ("fuera_de_percentiles_referencia"
                            if limits["sources"] else "fuera_de_plausibilidad")
    else:
        result.update(accepted=True, status="ok")
    return result
