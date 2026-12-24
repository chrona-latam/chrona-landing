from __future__ import annotations

import json
import math
import os
import sys
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal

import joblib
import pandas as pd
from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from privacy_headers import BrowserPolicy
from starlette.exceptions import HTTPException

from api_schemas import AnalysisInput
from api_transport import LocalAPIMiddleware, read_pdf_upload
from analysis_versions import analysis_versions
from auth import AuthStore, install_auth

DEMO = Path(__file__).resolve().parents[1]
ROOT = DEMO.parent
ANALYSIS_VERSIONS = analysis_versions(ROOT)
sys.path.insert(0, str(ROOT / "science/phenoage"))
from phenoage import PHENOAGE_COLUMNS, calculate_phenoage  # noqa: E402
from chrona_ranges import evaluate_biomarker, load_reference_ranges  # noqa: E402
from ens_ranges import SUPPLEMENTARY_FIELDS  # noqa: E402
from chrona_age_clock import REQUIRED as CHRONA_AGE_REQUIRED, evaluate_chrona_age  # noqa: E402
from clock_registry import check_requirements, clock_by_id, load_registry, method_comparison, public_registry  # noqa: E402
from pdf_parser import parse_pdf_bytes  # noqa: E402
from pdf_ocr import OCRError, parse_pdf_ocr  # noqa: E402

APP_DIR = DEMO / "app"
MODELS = DEMO / "models"
PROFILES = json.loads((DEMO / "demo_profiles/profiles.json").read_text(encoding="utf-8"))
EXAMPLE_DEMO = os.environ.get("CHRONA_EXAMPLE_DEMO") == "1"
EXAMPLE_PORT = int(os.environ.get("CHRONA_EXAMPLE_PORT", "8944"))


def load_model_metadata(path: Path) -> dict:
    """Load only schema/calibration metadata; global biomarker ranges are deliberately discarded."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    return {
        "features": tuple(raw["features"]),
        "systems": raw["systems"],
        "comparator_calibration": {
            sex: raw["sex"][sex]["comparator_calibration"] for sex in ("female", "male")
        },
    }


MODEL_METADATA = load_model_metadata(MODELS / "demo_reference.json")
RANGES = load_reference_ranges(DEMO / "backend/reference_ranges.json")
if set(MODEL_METADATA["features"]) != set(RANGES["biomarkers"]):
    raise ValueError("Model feature schema and age/sex reference registry do not match")


def load_sex_specific_acceleration_reference(path: Path) -> dict:
    reference = json.loads(path.read_text(encoding="utf-8"))
    return {sex: reference[sex] for sex in ("female", "male")}


ACCEL_REF = load_sex_specific_acceleration_reference(ROOT / "science/reference/phenoage_accel_reference.json")
MODELS_BY_SEX = {s: joblib.load(MODELS / f"chrona_audit_comparator_{s}.joblib") for s in ["female", "male"]}

private_preview=os.environ.get("CHRONA_PRIVATE_PREVIEW")=="1"
app = FastAPI(docs_url=None if private_preview else "/docs",redoc_url=None if private_preview else "/redoc",title="CHRONA API", version="2", description="Plataforma local de investigación CHRONA")
app.add_middleware(LocalAPIMiddleware)
AUTH_STORE = AuthStore(Path(os.environ.get("CHRONA_AUTH_DB", str(ROOT / "var/auth" / ("demo.sqlite3" if EXAMPLE_DEMO else "accounts.sqlite3")))))
install_auth(app, store=lambda: AUTH_STORE, is_demo=lambda: EXAMPLE_DEMO,
             demo_name=lambda: "Carolina Muñoz", root=ROOT)

app.add_middleware(BrowserPolicy,private=private_preview)
if private_preview:
    allowed_hosts = ["127.0.0.1", "localhost"]
    preview_host = os.environ.get("CHRONA_PREVIEW_HOST", "").strip().lower()
    if preview_host:
        labels = preview_host.split(".")
        if len(preview_host) > 253 or any(
            not 1 <= len(label) <= 63 or not label.isascii()
            or label.startswith("-") or label.endswith("-")
            or not label.replace("-", "").isalnum() for label in labels
        ):
            raise ValueError("CHRONA_PREVIEW_HOST debe contener un nombre de host sin protocolo ni puerto.")
        allowed_hosts.append(preview_host)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)
PHENOAGE_INPUT_LABELS = {
    "albumin": "Albúmina",
    "creatinine": "Creatinina",
    "glucose": "Glucosa",
    "crp": "PCR",
    "lymphocyte_pct": "Linfocitos %",
    "mcv": "VCM",
    "rdw": "RDW",
    "alkaline_phosphatase": "Fosfatasa alcalina",
    "wbc": "Leucocitos",
}
PHENOAGE_REQUIRED = tuple(column for column in PHENOAGE_COLUMNS if column != "RIDAGEYR")
# Registro único de relojes: orden (PhenoAge primero), textos y métricas con su fuente.
CLOCK_REGISTRY = load_registry()
check_requirements(CLOCK_REGISTRY, {"phenoage": PHENOAGE_REQUIRED, "chrona_age": CHRONA_AGE_REQUIRED})
PHENOAGE_POSITIVE = {
    "albumin", "creatinine", "glucose", "crp", "mcv", "rdw", "alkaline_phosphatase", "wbc",
}
PERCENTILE_KEYS = ("p2_5", "p10", "p25", "p50", "p75", "p90", "p97_5")
BIOMARKER_LABELS = {
    "albumin": "Albúmina",
    "creatinine": "Creatinina",
    "bun": "Nitrógeno ureico",
    "uric_acid": "Ácido úrico",
    "calcium": "Calcio",
    "phosphorus": "Fósforo",
    "sodium": "Sodio",
    "potassium": "Potasio",
    "chloride": "Cloro",
    "alt": "ALT",
    "ast": "AST",
    "ggt": "GGT",
    "alkaline_phosphatase": "Fosfatasa alcalina",
    "bilirubin": "Bilirrubina",
    "wbc": "Leucocitos",
    "lymphocyte_pct": "Linfocitos %",
    "monocyte_pct": "Monocitos %",
    "neutrophil_pct": "Neutrófilos %",
    "rbc": "Eritrocitos",
    "hemoglobin": "Hemoglobina",
    "hematocrit": "Hematocrito",
    "mcv": "VCM",
    "rdw": "RDW",
    "platelets": "Plaquetas",
    "hba1c": "HbA1c",
    "glucose": "Glucosa",
    "hdl": "HDL",
    "total_cholesterol": "Colesterol total",
    "ldl": "LDL",
    "triglycerides": "Triglicéridos",
    "crp": "PCR/CRP",
}
SYSTEM_LABELS = {
    "metabolic": "Metabólico",
    "immune_inflammatory": "Inmune e inflamatorio",
    "hematological": "Hematológico",
    "renal": "Renal",
    "hepatic": "Hepático",
    "cardiometabolic": "Cardiometabólico",
}
# Declared in the product brief as interpretation-priority examples. This is not
# an effect-size calculation and does not alter any percentile or model result.
MARKED_SEX_DIFFERENCE = {
    "hemoglobin", "creatinine", "hdl", "uric_acid", "alt", "ggt",
}


def _public_optimal_target(spec: dict) -> dict | None:
    """Return only the established target fields needed by the presentation layer."""
    target = spec.get("optimal_target")
    if (
        not target
        or spec.get("evidence_tier") != "established"
        or spec.get("needs_clinical_review", True)
    ):
        return None
    public = {
        key: target.get(key)
        for key in (
            "min", "max", "min_inclusive", "max_inclusive", "unit", "label", "applies_when"
        )
    }
    public["evidence_sources"] = [
        {
            "name": source.get("name"),
            "publisher": source.get("publisher"),
            "year": source.get("year"),
        }
        for source in target.get("source", [])
    ]
    return public


def _public_band(band: dict) -> dict:
    return {
        "sex": band["sex"],
        "age_band": band["age_band"],
        "age_min": int(band["age_min"]),
        "age_max": int(band["age_max"]) if band.get("age_max") is not None else None,
        "n": int(band["n"]),
        "merged_from_nominal_bands": bool(band.get("merged_from_nominal_bands", False)),
        **{key: float(band[key]) for key in PERCENTILE_KEYS},
        # Per-band provenance (ENS 2016-2017 or NHANES 2005-2018); see ens_ranges.py.
        "source": band["source"],
        "weighted": bool(band["weighted"]),
        "percentile_ci": band.get("percentile_ci"),
        "population_note": band.get("population_note"),
    }


def _public_ens_inventory(spec: dict) -> dict:
    inventory = spec.get("ens_2016_2017", {})
    return {
        key: inventory.get(key)
        for key in (
            "measured_in_ens_2016_2017", "used_for_bands", "method", "sample",
            "nhanes_comparability", "alert", "reason_not_used",
        )
    } | {
        "fasting_criterion": (inventory.get("fasting_filter") or {}).get("criterion"),
    }


def build_public_reference_data() -> dict:
    """Build the sanitized, presentation-only age × sex quantile registry."""
    source_metadata = RANGES["metadata"]
    biomarkers = {}
    for field in MODEL_METADATA["features"]:
        spec = RANGES["biomarkers"][field]
        ranges = {"female": [], "male": []}
        for band in spec.get("bands", []):
            ranges[band["sex"]].append(_public_band(band))
        field_systems = [
            system_id
            for system_id, members in MODEL_METADATA["systems"].items()
            if field in members
        ]
        biomarkers[field] = {
            "field": field,
            "label": BIOMARKER_LABELS[field],
            "unit": spec["unit"],
            "systems": field_systems,
            "marked_sex_difference": field in MARKED_SEX_DIFFERENCE,
            "evidence_tier": spec.get("evidence_tier"),
            "needs_clinical_review": bool(spec.get("needs_clinical_review", True)),
            "optimal_target": _public_optimal_target(spec),
            "available_sexes": [
                sex for sex in ("female", "male") if ranges[sex]
            ],
            "ranges": ranges,
            "excluded_reference_groups": [
                {"sex": group.get("sex"), "reason": group.get("reason")}
                for group in spec.get("excluded_reference_groups", [])
            ],
            "nhanes_equivalent": bool(spec.get("nhanes_equivalent", True)),
            "band_sources": spec.get("band_sources", []),
            "ens_2016_2017": _public_ens_inventory(spec),
        }

    return {
        "metadata": {
            "version": "ens-nhanes-age-sex-quantiles-v2",
            "source": source_metadata["source"],
            "sample_rows": source_metadata["rows"],
            "age_bands": source_metadata["age_bands"],
            "minimum_group_n": source_metadata["minimum_group_n"],
            "percentiles": source_metadata["percentiles"],
            "quantile_method": source_metadata["quantile_method"],
            "small_band_rule": source_metadata["small_band_rule"],
            "survey_weighted": False,
            "survey_weighted_by_source": {
                name: bool(item["weighted"]) for name, item in source_metadata["sources"].items()
            },
            "reference_sources": {
                name: {
                    key: item.get(key)
                    for key in (
                        "country", "weighted", "minimum_group_n", "citation", "acknowledgement",
                        "quantile_method", "ci_method", "small_band_rule", "fasting_rule",
                        "population_claim_limit",
                    )
                    if item.get(key) is not None
                }
                for name, item in source_metadata["sources"].items()
            },
            "band_selection_rule": source_metadata["band_selection_rule"],
            "pending": source_metadata["pending"],
            "clinical_intervals": False,
            "population_claim_limit": source_metadata["population_claim_limit"],
            "crp_harmonization": source_metadata["crp_harmonization"],
            "sex_difference_flag_basis": (
                "Examples declared in the product brief; descriptive display metadata, "
                "not a statistical effect-size estimate."
            ),
        },
        "systems": {
            system_id: {
                "id": system_id,
                "label": SYSTEM_LABELS[system_id],
                "biomarkers": list(members),
            }
            for system_id, members in MODEL_METADATA["systems"].items()
        },
        "biomarkers": biomarkers,
        "supplementary_biomarkers": {
            field: _public_supplementary(field, RANGES["supplementary_biomarkers"][field])
            for field in SUPPLEMENTARY_FIELDS
        },
        "panel_groups": RANGES["panel_groups"],
        "clocks": public_registry(CLOCK_REGISTRY),
    }


def _public_supplementary(field: str, spec: dict) -> dict:
    ranges = {"female": [], "male": []}
    for band in spec.get("bands", []):
        ranges[band["sex"]].append(_public_band(band))
    return {
        "field": field,
        "label": spec["label"],
        "unit": spec["unit"],
        "panel_group": spec["panel_group"],
        "systems": [],
        "in_system_scores": False,
        "evidence_tier": spec.get("evidence_tier"),
        "needs_clinical_review": True,
        "optimal_target": None,
        "available_sexes": [sex for sex in ("female", "male") if ranges[sex]],
        "ranges": ranges,
        "coverage_note": spec.get("coverage_note"),
        "nhanes_equivalent": False,
        "band_sources": spec.get("band_sources", []),
        "ens_2016_2017": _public_ens_inventory(spec),
    }


REFERENCE_DATA = build_public_reference_data()


def build_marker_names() -> dict:
    """Nombre completo y alias del catálogo del lector de PDF, para buscar en la interfaz.

    Los 31 + 5 biomarcadores que la interfaz muestra y los adicionales que el lector informa
    sin usarlos en los cálculos; mismo archivo que usa el resolutor.
    """
    catalog = json.loads((Path(__file__).resolve().parent / "catalogo_marcadores.json").read_text(encoding="utf-8"))
    return {
        marker["key"]: {"display_es": marker["display_es"], "aliases": list(marker.get("aliases", []))}
        for marker in catalog["marcadores"]
        if marker.get("grupo") in {"core", "supplementary", "adicional"}
    }


MARKER_NAMES = build_marker_names()


def finite_number(value):
    try:
        x = float(value)
        return x if math.isfinite(x) else None
    except (TypeError, ValueError):
        return None


def phenoage_input_is_valid(field: str, value: float | None) -> bool:
    if value is None:
        return False
    if field in PHENOAGE_POSITIVE:
        return value > 0
    if field == "lymphocyte_pct":
        return 0 <= value <= 100
    return True


def unavailable_phenoage(missing: list[str]) -> dict:
    marker = missing[0]
    return {
        "status": "no_disponible",
        "message": f"PhenoAge no disponible: falta {PHENOAGE_INPUT_LABELS[marker]}",
        "missing_marker": marker,
        "missing_markers": missing,
        "clinical_phenoage": None,
        "phenoage_delta": None,
        "phenoage_accel": None,
        "reference_percentile": None,
        "reference_percentile_censored": None,
        "acceleration_reference": None,
        "acceleration_reference_sex": None,
        "acceleration_audit_validation": None,
        "acceleration_deployment_reference": None,
        "reference_population": None,
        "secondary_signal": True,
    }


def empirical_acceleration_percentile(value: float, reference: dict) -> tuple[float, str | None]:
    anchors = sorted(
        (float(residual), float(percentile) * 100)
        for percentile, residual in reference["residual_quantiles"].items()
    )
    if value <= anchors[0][0]:
        return anchors[0][1], "below"
    if value >= anchors[-1][0]:
        return anchors[-1][1], "above"
    for (left_value, left_pct), (right_value, right_pct) in zip(anchors, anchors[1:]):
        if left_value <= value <= right_value:
            if right_value == left_value:
                return (left_pct + right_pct) / 2, None
            fraction = (value - left_value) / (right_value - left_value)
            return left_pct + fraction * (right_pct - left_pct), None
    raise RuntimeError("No fue posible interpolar el percentil de aceleración")


def system_scores(biomarker_evaluations: list[dict]) -> list[dict]:
    """Summarize real age/sex states without turning distance from P50 into severity."""
    by_field = {row["field"]: row for row in biomarker_evaluations}
    results = []
    for system, features in MODEL_METADATA["systems"].items():
        components = []
        for position, feature in enumerate(features):
            evaluation = by_field.get(feature)
            spec = RANGES["biomarkers"].get(feature, {})
            component = {
                "field": feature,
                "value": evaluation.get("value") if evaluation else None,
                "unit": evaluation.get("unit") if evaluation else spec.get("unit"),
                "age_sex_percentile": evaluation.get("age_sex_percentile") if evaluation else None,
                "percentile_label": evaluation.get("percentile_label") if evaluation else None,
                "reference_status": evaluation.get("reference_status") if evaluation else "unavailable",
                "optimal_status": evaluation.get("optimal_status") if evaluation else None,
                "evidence_tier": evaluation.get("evidence_tier") if evaluation else spec.get("evidence_tier"),
                "needs_clinical_review": (
                    evaluation.get("needs_clinical_review", True)
                    if evaluation else spec.get("needs_clinical_review", True)
                ),
                "range_available": bool(evaluation and evaluation.get("range_available")),
                "measured": evaluation is not None,
                "percentile_distance_from_p50": (
                    abs(float(evaluation["age_sex_percentile"]) - 50.0)
                    if evaluation and evaluation.get("range_available") else None
                ),
                "_position": position,
            }
            components.append(component)

        evaluable = [component for component in components if component["range_available"]]
        score = (
            sum(component["percentile_distance_from_p50"] for component in evaluable) / len(evaluable)
            if evaluable else None
        )
        measured = sum(component["measured"] for component in components)
        coverage = len(evaluable)
        coverage_status = (
            "sin referencia" if not coverage
            else "referencia completa" if coverage == len(features)
            else "referencia parcial"
        )
        outside_reference = sum(
            component["reference_status"] in {"below", "above"} for component in evaluable
        )
        outside_established_target = sum(
            component["evidence_tier"] == "established"
            and component["optimal_status"] in {"below", "above"}
            for component in evaluable
        )
        if not coverage:
            label_state = "reference_unavailable"
            status_label = "sin referencia evaluable"
        elif outside_reference:
            label_state = "outside_reference"
            status_label = f"{outside_reference} fuera de referencia"
        elif outside_established_target:
            label_state = "outside_established_target"
            status_label = f"{outside_established_target} fuera de criterio respaldado"
        elif coverage < len(features):
            label_state = "within_reference_partial"
            status_label = "sin extremos · cobertura parcial"
        else:
            label_state = "within_reference"
            status_label = "sin extremos de referencia"

        def contributor_priority(component: dict) -> tuple:
            outside_empirical = component["reference_status"] in {"below", "above"}
            outside_established = (
                component["evidence_tier"] == "established"
                and component["optimal_status"] in {"below", "above"}
            )
            if outside_empirical:
                category = 0
            elif outside_established:
                category = 1
            else:
                category = 2
            return (
                category,
                -component["percentile_distance_from_p50"],
                component["_position"],
            )

        def contribution_reason(component: dict) -> str:
            if component["reference_status"] in {"below", "above"}:
                return "outside_reference"
            if (
                component["evidence_tier"] == "established"
                and component["optimal_status"] in {"below", "above"}
            ):
                return "outside_established_target"
            return "percentile_distance_descriptive"

        contributors = sorted(evaluable, key=contributor_priority)[:4]
        public_components = [
            {key: value for key, value in component.items() if key != "_position"}
            for component in components
        ]
        public_contributors = [
            {
                **{key: value for key, value in component.items() if key != "_position"},
                "contribution_reason": contribution_reason(component),
            }
            for component in contributors
        ]
        results.append({
            "id": system,
            "label": SYSTEM_LABELS[system],
            "score": score,
            "score_metric": "mean_absolute_percentile_distance_from_p50",
            "score_unit": "percentile_points",
            "band": status_label,
            "label_state": label_state,
            "coverage_status": coverage_status,
            "biomarkers": public_components,
            "contributors": public_contributors,
            "drivers": [component["field"] for component in public_contributors],
            "measured": measured,
            "coverage": coverage,
            "total": len(features),
            "outside_reference": outside_reference,
            "outside_established_target": outside_established_target,
            "aggregation": {
                "method": "categorical_state_priority_then_absolute_percentile_distance_from_p50",
                "severity_weights_used": False,
                "needs_clinical_review": True,
                "note": (
                    "Resumen descriptivo: prioriza estados categóricos reales y luego distancia absoluta a P50; "
                    "no estima riesgo ni severidad clínica."
                ),
            },
        })
    return results


def biomarker_rows(sex: str, age: float, biomarkers: dict, unit_errors: dict) -> list[dict]:
    rows = []
    # Supplementary markers ("Tiroides y micronutrientes") are evaluated against
    # their ENS bands but stay outside the comparator, coverage and system scores.
    for name in (*MODEL_METADATA["features"], *SUPPLEMENTARY_FIELDS):
        value = finite_number(biomarkers.get(name))
        if value is None:
            continue
        if name in unit_errors:
            spec = RANGES["biomarkers"].get(name) or RANGES["supplementary_biomarkers"].get(name, {})
            rows.append({
                "field": name, "name": name, "value": value, "unit": spec.get("unit"),
                "range_available": False, "age_sex_percentile": None, "percentile_label": None,
                "percentile_censored": None, "reference_status": "unavailable", "optimal_status": None,
                "evidence_tier": spec.get("evidence_tier"),
                "needs_clinical_review": spec.get("needs_clinical_review", True),
                "optimal_target": None, "reference_group": None, "percentile_anchors": None,
                "reference_provenance": None, "percentile_reference_label": None,
                "panel_group": spec.get("panel_group"),
                "range_note": "Unidad no confirmada; no se comparó este valor con la referencia.",
            })
            continue
        evaluation = evaluate_biomarker(name, value, sex, age, RANGES)
        evaluation["name"] = name
        rows.append(evaluation)
    return rows


def analyze(payload: dict) -> dict:
    age = finite_number(payload.get("age"))
    sex = payload.get("sex")
    biomarkers = {k: finite_number(v) for k, v in (payload.get("biomarkers") or {}).items()}
    biomarkers = {k: v for k, v in biomarkers.items() if v is not None}
    if sex not in {"female", "male"}:
        raise ValueError("Sexo de referencia debe ser female o male")
    if age is None or not 18 <= age <= 100:
        raise ValueError("Edad adulta requerida entre 18 y 100 años")
    unit_errors = payload.get("unit_errors") or {}
    if not isinstance(unit_errors, dict):
        unit_errors = {}
    pheno_missing = [
        field for field in PHENOAGE_REQUIRED
        if field in unit_errors or not phenoage_input_is_valid(field, biomarkers.get(field))
    ]
    if pheno_missing:
        pheno = unavailable_phenoage(pheno_missing)
    else:
        pheno = calculate_phenoage({"RIDAGEYR": age, **biomarkers})
        ref = ACCEL_REF[sex]
        accel = pheno["clinical_phenoage"] - (ref["intercept"] + ref["slope"] * age)
        percentile, percentile_censored = empirical_acceleration_percentile(accel, ref)
        pheno["phenoage_accel"] = accel
        pheno["reference_percentile"] = percentile
        pheno["reference_percentile_censored"] = percentile_censored
        pheno["status"] = "disponible"
        pheno["message"] = None
        pheno["missing_marker"] = None
        pheno["missing_markers"] = []
        pheno["secondary_signal"] = True
        pheno["acceleration_reference"] = "sex_specific_frozen_reference"
        pheno["acceleration_reference_sex"] = sex
        pheno["acceleration_audit_validation"] = "5_fold_oof_sex_specific"
        pheno["acceleration_deployment_reference"] = "sex_specific_full_cohort_refit"
        pheno["reference_population"] = "internal_nhanes"
        pheno.pop("mortality_score_internal", None)
        pheno.pop("linear_predictor", None)

    features = MODEL_METADATA["features"]
    excluded_unit_fields = sorted(field for field in features if field in unit_errors)
    valid_model_biomarkers = {
        field: biomarkers[field]
        for field in features
        if field in biomarkers and field not in unit_errors
    }
    coverage_n = len(valid_model_biomarkers)
    coverage = coverage_n / len(features)
    chrona = None
    if coverage >= 0.70:
        row = pd.DataFrame([{field: valid_model_biomarkers.get(field) for field in features}])
        predicted = float(MODELS_BY_SEX[sex].predict(row)[0])
        cal = MODEL_METADATA["comparator_calibration"][sex]
        residual = predicted - (cal["intercept"] + cal["predicted_age_vs_age_slope"] * age)
        chrona = {"audit_comparator_age": predicted, "age_gap": predicted - age, "residual": residual, "coverage_pct": coverage * 100}

    warnings = [
        "Resultados investigacionales y educativos; no constituyen una evaluación clínica "
        "ni anticipan resultados individuales."
    ]
    if excluded_unit_fields:
        warnings.append(
            f"{len(excluded_unit_fields)} biomarcador(es) con unidad no confirmada fueron excluidos "
            "de la cobertura y del comparador CHRONA."
        )
    if coverage < 1:
        warnings.append(f"Comparador CHRONA usa {coverage_n}/31 biomarcadores; la confianza se reduce.")
    chrona_age = evaluate_chrona_age(age, sex, biomarkers, unit_errors)
    if chrona_age["out_of_model_range"]:
        warnings.append(f"Chrona Age: {clock_by_id(CLOCK_REGISTRY, 'chrona_age')['out_of_range_warning']}")
    biomarker_evaluations = biomarker_rows(sex, age, biomarkers, unit_errors)
    unavailable_ranges = sum(not row["range_available"] for row in biomarker_evaluations)
    if unavailable_ranges:
        warnings.append(
            f"{unavailable_ranges} biomarcador(es) sin referencia utilizable para esta edad, sexo o unidad; no se imputaron rangos."
        )
    return {
        "analysis_versions": ANALYSIS_VERSIONS,
        "age": age, "sex": sex, "coverage": {
            "available": coverage_n,
            "total": len(features),
            "pct": coverage * 100,
            "excluded_unit_errors": excluded_unit_fields,
        },
        "phenoage": pheno, "phenoage_missing": pheno_missing, "chrona": chrona,
        "chrona_age": chrona_age,
        "systems": system_scores(biomarker_evaluations), "biomarkers": biomarker_evaluations,
        "reference_methodology": {
            "label": (
                "Percentiles empíricos por edad y sexo: ENS 2016-2017 (ponderados) donde existe "
                "banda chilena con n >= 120; NHANES 2005-2018 (muestra analítica) en el resto"
            ),
            "percentiles": RANGES["metadata"]["percentiles"],
            "survey_weighted": False,
            "survey_weighted_by_source": REFERENCE_DATA["metadata"]["survey_weighted_by_source"],
            "band_selection_rule": RANGES["metadata"]["band_selection_rule"],
            "clinical_intervals": False,
            "system_summary": (
                "Categorical state priority followed by absolute distance from P50 in age/sex percentile points; "
                "descriptive, unweighted, not optimal, and pending clinical review."
            ),
        },
        "warnings": warnings,
        "method_comparison": method_comparison(
            CLOCK_REGISTRY,
            {"phenoage": pheno, "chrona": chrona, "chrona_age": chrona_age},
            BIOMARKER_LABELS,
        ),
    }


@app.get("/", include_in_schema=False)
def index():
    if EXAMPLE_DEMO:
        return RedirectResponse("/login")
    return FileResponse(ROOT / "landing/index.html")


@app.get("/demo/", include_in_schema=False)
def example_entry(request: Request):
    return RedirectResponse(str(request.url.replace(port=EXAMPLE_PORT, path="/", query="", fragment="")))


@lru_cache(maxsize=1)
def complete_example_case():
    from example_case import build_case
    return build_case(analyze, REFERENCE_DATA)


@app.get("/api/demo-case")
def demo_case():
    return complete_example_case() if EXAMPLE_DEMO else {"enabled": False}


@app.get("/api/demo-case/{report_id}.pdf")
def demo_report(report_id: str):
    if not EXAMPLE_DEMO:
        raise HTTPException(404, "Informe de ejemplo no disponible")
    case = complete_example_case()
    entry = next((entry for entry in case["entries"] if entry["id"] == report_id), None)
    if entry is None:
        raise HTTPException(404, "Informe de ejemplo no disponible")
    from example_case import report_pdf
    return Response(report_pdf(case, entry, REFERENCE_DATA), media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{report_id}.pdf"'})


@app.exception_handler(RequestValidationError)
async def invalid_request(request: Request, exc: RequestValidationError):
    # Do not echo clinical input (or the malformed document) in error responses.
    fields = {error["loc"][-1] for error in exc.errors()}
    error = "Entrada de análisis inválida"
    if request.url.path.startswith("/api/auth/"):
        return JSONResponse({"error": "Revisa los datos de acceso e inténtalo otra vez."}, status_code=400)
    if "sex" in fields:
        error = "Sexo de referencia debe ser female o male"
    elif "age" in fields:
        error = "Edad adulta requerida entre 18 y 100 años"
    return JSONResponse({"error": error}, status_code=400)


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code, headers=exc.headers)


@app.get("/api/health")
def health():
    return {"status": "ok", "privacy": "reports-in-memory", "accounts": "local", "version": "v5", "interface":"v9"}


@app.get("/api/clocks")
def clocks():
    return public_registry(CLOCK_REGISTRY)


@app.get("/api/profiles")
def profiles():
    return PROFILES


@app.get("/api/reference-data")
def reference_data():
    return REFERENCE_DATA


@app.get("/api/marker-names")
def marker_names():
    return MARKER_NAMES


@app.get("/api/audit-summary")
def audit_summary():
    table = pd.read_csv(ROOT / "science/audit/tables/age_method_metrics_common_cohort.csv")
    return {"rows_total": 35704, "phenoage_complete_cases": 8392, "age_metrics": table.to_dict("records"), "decision": "Mostrar ambos como señales experimentales; PhenoAge funciona como benchmark publicado."}


@app.post("/api/analyze")
def analyze_endpoint(payload: AnalysisInput):
    try:
        return analyze(payload.model_dump())
    except ValueError as exc:
        return JSONResponse({"error": str(exc)}, status_code=400)


@app.post("/api/pdf/extract", openapi_extra={
    "requestBody": {"required": True, "content": {"multipart/form-data": {"schema": {
        "type": "object", "required": ["file"],
        "properties": {"file": {"type": "string", "format": "binary"}},
    }}}},
})
def pdf_extract(content: Annotated[bytes, Depends(read_pdf_upload)], method: Literal['text', 'ocr'] = 'text'):
    try:
        return parse_pdf_ocr(content) if method == 'ocr' else parse_pdf_bytes(content)
    except OCRError as exc:
        return JSONResponse({'error': str(exc)}, status_code=exc.status)
    except Exception:
        return JSONResponse({"error": "No fue posible extraer este PDF de manera segura."}, status_code=422)


from real_reading_demo import install_routes as install_reading_demo
install_reading_demo(app, is_demo=lambda: EXAMPLE_DEMO, analyze=analyze)

# Register static files last so /api/*, /docs and /openapi.json take precedence.
for folder in ("assets", "css", "js"):
    app.mount("/" + folder, StaticFiles(directory=ROOT / "landing" / folder), name="landing-" + folder)

@app.get("/privacidad.html", include_in_schema=False)
def privacy():
    return FileResponse(ROOT / "landing/privacidad.html")

app.mount("/access", StaticFiles(directory=ROOT / "platform/access"), name="access-assets")
app.mount("/presentacion", StaticFiles(directory=ROOT / "landing", html=True), name="presentation")
app.mount("/app", StaticFiles(directory=APP_DIR, html=True), name="application")
app.mount("/", StaticFiles(directory=APP_DIR), name="frontend")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=os.environ.get("CHRONA_PLATFORM_HOST", "127.0.0.1"), port=int(os.environ.get("CHRONA_PLATFORM_PORT", os.environ.get("CHRONA_DEMO_PORT", "8942"))), access_log=False,server_header=False,proxy_headers=True,forwarded_allow_ips="127.0.0.1")
