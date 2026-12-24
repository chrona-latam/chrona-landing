"""Age/sex reference-band evaluation for CHRONA demo biomarkers."""

from __future__ import annotations

import bisect
import json
import math
from pathlib import Path


PERCENTILE_KEYS = ("p2_5", "p10", "p25", "p50", "p75", "p90", "p97_5")
PERCENTILE_VALUES = (2.5, 10.0, 25.0, 50.0, 75.0, 90.0, 97.5)
ENS_SOURCE = "ENS 2016-2017"
NHANES_SOURCE = "NHANES 2005-2018"
BAND_SOURCES = (ENS_SOURCE, NHANES_SOURCE)
SOURCE_PRIORITY = {ENS_SOURCE: 0, NHANES_SOURCE: 1}
SOURCE_COUNTRY = {ENS_SOURCE: "Chile", NHANES_SOURCE: "EE.UU."}
SOURCE_SHORT = {ENS_SOURCE: "ENS", NHANES_SOURCE: "NHANES"}
ENS_MIN_N = 120


def load_reference_ranges(path: str | Path) -> dict:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if "biomarkers" not in data:
        raise ValueError("reference_ranges.json has no biomarkers registry")
    registries = (data["biomarkers"], data.get("supplementary_biomarkers", {}))
    for registry in registries:
        for field, spec in registry.items():
            for band in spec.get("bands", []):
                values = [float(band[key]) for key in PERCENTILE_KEYS]
                if any(not math.isfinite(value) for value in values):
                    raise ValueError(f"Non-finite reference anchor for {field}")
                if any(right < left for left, right in zip(values, values[1:])):
                    raise ValueError(f"Non-monotonic reference anchors for {field}")
                if band.get("source") not in BAND_SOURCES or band.get("n") is None:
                    raise ValueError(f"Reference band without source or n for {field}")
                if band["source"] == ENS_SOURCE and int(band["n"]) < ENS_MIN_N:
                    raise ValueError(f"ENS reference band below n={ENS_MIN_N} for {field}")
    return data


def _find_spec(ranges: dict, field: str) -> dict | None:
    spec = ranges.get("biomarkers", {}).get(field)
    if spec is None:
        spec = ranges.get("supplementary_biomarkers", {}).get(field)
    return spec


def _find_band(spec: dict, sex: str, age: float) -> dict | None:
    """Resolve the band from the user's age, never from a band label.

    Ages are compared in completed years (both surveys record integer ages), so
    45.7 belongs to a band that contains 45. ENS bands may be wider than NHANES
    bands; an ENS band that contains the age takes precedence over NHANES.
    """
    completed_years = math.floor(age)
    matches = [
        band for band in spec.get("bands", [])
        if band.get("sex") == sex
        and completed_years >= band["age_min"]
        and (band.get("age_max") is None or completed_years <= band["age_max"])
    ]
    if not matches:
        return None
    return min(matches, key=lambda band: SOURCE_PRIORITY.get(band.get("source"), len(SOURCE_PRIORITY)))


def band_provenance(spec: dict, band: dict) -> dict:
    """Public provenance of the band actually used for one evaluation."""
    source = band.get("source")
    nhanes_equivalent = bool(spec.get("nhanes_equivalent", True))
    if source == ENS_SOURCE and nhanes_equivalent:
        state = "ens"
    elif source == ENS_SOURCE:
        state = "ens_no_nhanes_equivalent"
    else:
        state = "nhanes_no_chilean_reference"
    return {
        "state": state,
        "source": source,
        "country": SOURCE_COUNTRY.get(source),
        "sex": band["sex"],
        "age_band": band["age_band"],
        "age_min": band["age_min"],
        "age_max": band.get("age_max"),
        "n": int(band["n"]),
        "weighted": bool(band.get("weighted", False)),
        "percentile_ci": band.get("percentile_ci"),
        "nhanes_equivalent": nhanes_equivalent,
        "population_note": band.get("population_note"),
        "censoring_note": band.get("censoring_note"),
    }


def _collapse_tied_anchors(values: list[float]) -> tuple[list[float], list[float]]:
    grouped: list[tuple[float, list[float]]] = []
    for value, percentile in zip(values, PERCENTILE_VALUES):
        if grouped and value == grouped[-1][0]:
            grouped[-1][1].append(percentile)
        else:
            grouped.append((value, [percentile]))
    return [item[0] for item in grouped], [sum(item[1]) / len(item[1]) for item in grouped]


def _monotone_slopes(xs: list[float], percentiles: list[float]) -> list[float]:
    """Fritsch-Carlson-style slopes shared conceptually with the frontend PCHIP."""
    if len(xs) < 2:
        return [0.0] * len(xs)
    widths = [right - left for left, right in zip(xs, xs[1:])]
    deltas = [
        (right_p - left_p) / width
        for left_p, right_p, width in zip(percentiles, percentiles[1:], widths)
    ]
    slopes = [0.0] * len(xs)
    slopes[0] = deltas[0]
    slopes[-1] = deltas[-1]
    for index in range(1, len(xs) - 1):
        if deltas[index - 1] <= 0 or deltas[index] <= 0:
            slopes[index] = 0.0
        else:
            weight_1 = 2 * widths[index] + widths[index - 1]
            weight_2 = widths[index] + 2 * widths[index - 1]
            slopes[index] = (weight_1 + weight_2) / (
                weight_1 / deltas[index - 1] + weight_2 / deltas[index]
            )
    slopes[0] = max(0.0, min(slopes[0], 3 * deltas[0]))
    slopes[-1] = max(0.0, min(slopes[-1], 3 * deltas[-1]))
    return slopes


def _monotone_percentile(value: float, xs: list[float], percentiles: list[float]) -> float:
    if len(xs) == 1:
        return percentiles[0]
    index = bisect.bisect_left(xs, value)
    if index == 0:
        return percentiles[0]
    if index == len(xs):
        return percentiles[-1]
    if xs[index] == value:
        return percentiles[index]
    left = index - 1
    width = xs[index] - xs[left]
    position = (value - xs[left]) / width
    position_2 = position * position
    position_3 = position_2 * position
    slopes = _monotone_slopes(xs, percentiles)
    interpolated = (
        (2 * position_3 - 3 * position_2 + 1) * percentiles[left]
        + (position_3 - 2 * position_2 + position) * width * slopes[left]
        + (-2 * position_3 + 3 * position_2) * percentiles[index]
        + (position_3 - position_2) * width * slopes[index]
    )
    return max(percentiles[left], min(percentiles[index], interpolated))


def _interpolate_percentile(value: float, anchors: list[float]) -> tuple[float, str, str | None]:
    if value < anchors[0]:
        return 2.5, "<P2,5", "below"
    if value > anchors[-1]:
        return 97.5, ">P97,5", "above"
    xs, ps = _collapse_tied_anchors(anchors)
    percentile = _monotone_percentile(value, xs, ps)
    return percentile, f"P{percentile:.0f}", None


def _outside_lower(value: float, target: dict) -> bool:
    lower = target.get("min")
    if lower is None:
        return False
    return value < lower if target.get("min_inclusive", True) else value <= lower


def _outside_upper(value: float, target: dict) -> bool:
    upper = target.get("max")
    if upper is None:
        return False
    return value > upper if target.get("max_inclusive", True) else value >= upper


def evaluate_biomarker(field: str, value: float, sex: str, age: float, ranges: dict) -> dict:
    """Evaluate one value without Gaussian assumptions or clinical imputation."""
    try:
        numeric_value = float(value)
        numeric_age = float(age)
    except (TypeError, ValueError) as exc:
        raise ValueError("Biomarker value and age must be numeric") from exc
    if not math.isfinite(numeric_value) or not math.isfinite(numeric_age):
        raise ValueError("Biomarker value and age must be finite")
    if sex not in {"female", "male"}:
        raise ValueError("Sex reference must be female or male")

    spec = _find_spec(ranges, field)
    if spec is None:
        return {
            "field": field,
            "value": numeric_value,
            "unit": None,
            "range_available": False,
            "age_sex_percentile": None,
            "percentile_label": None,
            "percentile_censored": None,
            "reference_status": "unavailable",
            "optimal_status": None,
            "evidence_tier": None,
            "needs_clinical_review": True,
            "optimal_target": None,
            "reference_group": None,
            "percentile_anchors": None,
            "reference_provenance": None,
            "percentile_reference_label": None,
            "panel_group": None,
            "range_note": "Biomarcador no registrado en reference_ranges.json.",
        }

    target = spec.get("optimal_target")
    target_enabled = bool(
        target and spec.get("evidence_tier") == "established" and not spec.get("needs_clinical_review", True)
    )
    band = _find_band(spec, sex, numeric_age)
    if band is None:
        excluded = next(
            (item.get("reason") for item in spec.get("excluded_reference_groups", []) if item.get("sex") == sex),
            None,
        )
        return {
            "field": field,
            "value": numeric_value,
            "unit": spec.get("unit"),
            "range_available": False,
            "age_sex_percentile": None,
            "percentile_label": None,
            "percentile_censored": None,
            "reference_status": "unavailable",
            "optimal_status": None,
            "evidence_tier": spec.get("evidence_tier"),
            "needs_clinical_review": spec.get("needs_clinical_review", True),
            "optimal_target": target if target_enabled else None,
            "reference_group": None,
            "percentile_anchors": None,
            "reference_provenance": None,
            "percentile_reference_label": None,
            "panel_group": spec.get("panel_group"),
            "range_note": (
                excluded
                or spec.get("coverage_note")
                or "No existe una banda de referencia para esta edad y sexo."
            ),
        }

    anchor_values = [float(band[key]) for key in PERCENTILE_KEYS]
    percentile, percentile_label, censored = _interpolate_percentile(numeric_value, anchor_values)
    if numeric_value < anchor_values[0]:
        reference_status = "below"
    elif numeric_value > anchor_values[-1]:
        reference_status = "above"
    else:
        reference_status = "within"

    optimal_status = None
    if target_enabled:
        if _outside_lower(numeric_value, target):
            optimal_status = "below"
        elif _outside_upper(numeric_value, target):
            optimal_status = "above"
        else:
            optimal_status = "within"

    anchors = {"unit": spec["unit"], **{key: float(band[key]) for key in PERCENTILE_KEYS}}
    provenance = band_provenance(spec, band)
    return {
        "field": field,
        "value": numeric_value,
        "unit": spec["unit"],
        "range_available": True,
        "age_sex_percentile": percentile,
        "percentile_label": percentile_label,
        "percentile_censored": censored,
        "reference_status": reference_status,
        "optimal_status": optimal_status,
        "evidence_tier": spec.get("evidence_tier"),
        "needs_clinical_review": spec.get("needs_clinical_review", True),
        "optimal_target": target if target_enabled else None,
        "reference_group": {
            "sex": sex,
            "age_band": band["age_band"],
            "age_min": band["age_min"],
            "age_max": band.get("age_max"),
            "n": int(band["n"]),
            "source": band.get("source"),
        },
        "percentile_anchors": anchors,
        "reference_provenance": provenance,
        "percentile_reference_label": f"{percentile_label} · referencia {SOURCE_SHORT.get(band.get('source'), '')}",
        "panel_group": spec.get("panel_group"),
        "range_note": None,
    }
