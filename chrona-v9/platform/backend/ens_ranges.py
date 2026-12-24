"""Merge ENS 2016-2017 aggregate bands into the platform reference registry.

``build_ens_ranges.py`` turns the ENS microdata into cell-level aggregates
(``ens_reference_aggregates.json``). This module only reads those aggregates, so
``build_reference_ranges.py`` can rebuild ``reference_ranges.json`` without
access to the microdata or to pyreadstat.

Every band in the registry carries its own provenance:

- ``source``: "ENS 2016-2017" or "NHANES 2005-2018";
- ``n``: unweighted persons in the cell;
- ``weighted``: True when percentiles use survey expansion factors;
- ``percentile_ci``: design-based 95% CI of each percentile, or None when the
  source has none (NHANES analytic sample).

Band choice is resolved from the user's age (see chrona_ranges._find_band): an
ENS band that contains the age wins; otherwise the NHANES band is used.
NHANES bands whose whole age range is covered by ENS bands of the same sex are
kept under ``superseded_bands`` for audit, never for evaluation.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

ENS_SOURCE = "ENS 2016-2017"
NHANES_SOURCE = "NHANES 2005-2018"
SOURCE_COUNTRY = {ENS_SOURCE: "Chile", NHANES_SOURCE: "EE.UU."}
ENS_AGGREGATES_PATH = Path(__file__).resolve().parent / "ens_reference_aggregates.json"
PERCENTILE_KEYS = ("p2_5", "p10", "p25", "p50", "p75", "p90", "p97_5")
ENS_MIN_N = 120
MAX_AGE = 100

# Provisional panel subgroup for markers that are NOT part of the 31-field
# comparator schema and NOT part of any of the six system scores.
SUPPLEMENTARY_GROUP = {
    "id": "thyroid_micronutrients",
    "label": "Tiroides y micronutrientes",
    "provisional": True,
    "in_system_scores": False,
    "needs_clinical_review": True,
}
SUPPLEMENTARY_FIELDS = ("vitamin_d_25oh", "tsh", "free_t4", "anti_tpo", "folate_serum")
SUPPLEMENTARY_LABELS = {
    "vitamin_d_25oh": "25-OH vitamina D",
    "tsh": "TSH",
    "free_t4": "T4 libre",
    "anti_tpo": "Anti-TPO",
    "folate_serum": "Folato sérico",
}


def load_ens_aggregates(path: str | Path = ENS_AGGREGATES_PATH) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def file_sha256(path: str | Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _ages(band: dict) -> range:
    upper = MAX_AGE if band.get("age_max") is None else int(band["age_max"])
    return range(int(band["age_min"]), upper + 1)


def _covered_by(band: dict, others: list[dict]) -> bool:
    covered = set()
    for other in others:
        if other["sex"] == band["sex"]:
            covered.update(_ages(other))
    return all(age in covered for age in _ages(band))


def nhanes_band(band: dict) -> dict:
    return {**band, "source": NHANES_SOURCE, "weighted": False, "percentile_ci": None}


def ens_band(band: dict, entry: dict) -> dict:
    record = {
        "sex": band["sex"],
        "age_band": band["age_band"],
        "age_min": band["age_min"],
        "age_max": band["age_max"],
        "n": int(band["n"]),
        "merged_from_nominal_bands": bool(band["merged_from_nominal_bands"]),
        **{key: float(band[key]) for key in PERCENTILE_KEYS},
        "source": ENS_SOURCE,
        "weighted": True,
        "percentile_ci": band["percentile_ci"],
        "n_expanded": band["n_expanded"],
        "clipped_to_measured_ages": bool(band["clipped_to_measured_ages"]),
    }
    if entry.get("population_note"):
        record["population_note"] = entry["population_note"]
    if entry.get("censoring_note"):
        record["censoring_note"] = entry["censoring_note"]
    return record


def _inventory(entry: dict | None) -> dict:
    if entry is None:
        return {"measured_in_ens_2016_2017": False, "used_for_bands": False}
    return {key: value for key, value in entry.items() if key not in {"bands", "cells_below_minimum"}} | {
        "cells_below_minimum": entry.get("cells_below_minimum", []),
    }


def _review_extra(source: str, weighted: bool, status: str, ci: dict | None) -> dict:
    return {
        "source": source,
        "weighted": weighted,
        "band_status": status,
        "p50_ci_low": ci["p50"][0] if ci else None,
        "p50_ci_high": ci["p50"][1] if ci else None,
    }


def _ens_review_row(field: str, unit: str, band: dict, status: str, note: str) -> dict:
    """Review row with the same columns as build_reference_ranges.review_row."""
    anchors = {key: band.get(key) for key in PERCENTILE_KEYS} if status == "active" else None
    row = {
        "biomarker": field,
        "unit": unit,
        "sex": band["sex"],
        "age_band": band["age_band"],
        "age_min": band["age_min"],
        "age_max": band["age_max"],
        "n": band["n"],
        "range_available": anchors is not None,
        "merged_from_nominal_bands": bool(band.get("merged_from_nominal_bands", False)),
        "reference_source_datasets": ENS_SOURCE,
        "optimal_min": None,
        "optimal_max": None,
        "evidence_tier": None,
        "needs_clinical_review": True,
        "optimal_source_name": "",
        "optimal_source_year": "",
        "optimal_source_document": "",
        "optimal_source_publisher": "",
        "optimal_source_url": "",
        "review_note": note,
    }
    for key in PERCENTILE_KEYS:
        row[key] = anchors.get(key) if anchors else None
    row.update(_review_extra(ENS_SOURCE, True, status, band.get("percentile_ci")))
    return row


def apply_ens_overlay(result: dict, review_rows: list[dict], aggregates: dict, aggregates_path: Path) -> None:
    """Mutate the NHANES-only registry so every band declares its provenance."""
    markers = aggregates["markers"]
    for row in review_rows:
        row.update(_review_extra(NHANES_SOURCE, False, "active" if row["range_available"] else "unavailable", None))

    for field, spec in result["biomarkers"].items():
        entry = markers.get(field)
        spec["ens_2016_2017"] = _inventory(entry)
        nhanes = [nhanes_band(band) for band in spec["bands"]]
        ens = [ens_band(band, entry) for band in entry["bands"]] if entry and entry["used_for_bands"] else []
        if any(band["n"] < ENS_MIN_N for band in ens):
            raise ValueError(f"ENS band below n={ENS_MIN_N} for {field}")
        active_nhanes = [band for band in nhanes if not _covered_by(band, ens)]
        superseded = [band for band in nhanes if _covered_by(band, ens)]
        spec["bands"] = sorted(
            ens + active_nhanes,
            key=lambda band: (band["sex"] != "female", band["age_min"], band["source"] != ENS_SOURCE),
        )
        spec["superseded_bands"] = superseded
        spec["nhanes_equivalent"] = True
        spec["band_sources"] = sorted({band["source"] for band in spec["bands"]})
        for band in superseded:
            for row in review_rows:
                if (
                    row["biomarker"] == field and row["sex"] == band["sex"]
                    and row["age_band"] == band["age_band"] and row["band_status"] == "active"
                ):
                    row["band_status"] = "superseded_by_ens"
        for band in ens:
            review_rows.append(_ens_review_row(
                field, spec["unit"], band, "active",
                "Distribución poblacional ENS ponderada; no es un rango óptimo ni clínico.",
            ))
        for cell in (entry or {}).get("cells_below_minimum", []) if entry and entry["used_for_bands"] else []:
            review_rows.append(_ens_review_row(
                field, spec["unit"], {**cell, "merged_from_nominal_bands": False}, "ens_cell_below_minimum",
                f"Celda ENS con n < {ENS_MIN_N}: esta edad queda con NHANES.",
            ))

    supplementary = {}
    for field in SUPPLEMENTARY_FIELDS:
        entry = markers[field]
        bands = [ens_band(band, entry) for band in entry["bands"]]
        if any(band["n"] < ENS_MIN_N for band in bands):
            raise ValueError(f"ENS band below n={ENS_MIN_N} for {field}")
        supplementary[field] = {
            "label": SUPPLEMENTARY_LABELS[field],
            "unit": entry["unit"],
            "panel_group": SUPPLEMENTARY_GROUP["id"],
            "in_system_scores": False,
            "in_comparator_schema": False,
            "nhanes_equivalent": False,
            "reference_source": {
                "datasets": [ENS_SOURCE],
                "stratified_by": ["sex", "age_band"],
                "quantiles": [2.5, 10, 25, 50, 75, 90, 97.5],
                "survey_weighted": True,
            },
            "optimal_target": None,
            "evidence_tier": None,
            "needs_clinical_review": True,
            "evidence_note": "No se codificó un objetivo clínico para este biomarcador.",
            "coverage_note": entry.get("population_note"),
            "ens_2016_2017": _inventory(entry),
            "bands": sorted(bands, key=lambda band: (band["sex"] != "female", band["age_min"])),
            "band_sources": [ENS_SOURCE] if bands else [],
            "excluded_reference_groups": [],
        }
        for band in bands:
            review_rows.append(_ens_review_row(
                field, entry["unit"], band, "active",
                "Marcador sin equivalente NHANES; distribución poblacional ENS ponderada.",
            ))
    result["supplementary_biomarkers"] = supplementary
    result["panel_groups"] = {SUPPLEMENTARY_GROUP["id"]: {**SUPPLEMENTARY_GROUP, "biomarkers": list(SUPPLEMENTARY_FIELDS)}}

    meta = aggregates["metadata"]
    result["metadata"]["sources"] = {
        NHANES_SOURCE: {
            "country": SOURCE_COUNTRY[NHANES_SOURCE],
            "weighted": False,
            "minimum_group_n": result["metadata"]["minimum_group_n"],
            "datasets": result["metadata"]["source_datasets"],
        },
        ENS_SOURCE: {
            "country": SOURCE_COUNTRY[ENS_SOURCE],
            "weighted": True,
            "minimum_group_n": meta["minimum_cell_n"],
            "minimum_group_n_basis": meta["minimum_cell_n_basis"],
            "aggregates_file": "platform/backend/" + Path(aggregates_path).name,
            "aggregates_sha256": file_sha256(aggregates_path),
            "generator": meta["generator"],
            "citation": meta["citation"],
            "acknowledgement": meta["acknowledgement"],
            "quantile_method": meta["quantile_method"],
            "ci_method": meta["ci_method"],
            "small_band_rule": meta["small_band_rule"],
            "fasting_rule": meta["fasting_rule"],
            "fasting_counts": aggregates["fasting"],
            "population_claim_limit": meta["population_claim_limit"],
        },
    }
    result["metadata"]["band_selection_rule"] = (
        "Por la edad del usuario (años cumplidos): si una banda ENS del mismo sexo contiene la edad, "
        "se usa; si no, se usa la banda NHANES. Nunca se mezclan percentiles de ambas fuentes."
    )
    result["metadata"]["pending"] = [
        "LDL: resolver si el LDL de la ENS 2016-2017 es calculado (Friedewald) o directo; sigue con NHANES.",
    ]
