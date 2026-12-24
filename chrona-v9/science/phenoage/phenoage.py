"""Clinical Phenotypic Age implementation.

Primary source:
Levine ME et al. An epigenetic biomarker of aging for lifespan and
healthspan. Aging (Albany NY). 2018;10(4):573-591.
Supplementary Methods, Table S1 and equations.
https://www.aging-us.com/article/101414

This is Clinical PhenoAge, not DNAm PhenoAge. It is a population-derived
mortality-equivalent age and is not a diagnosis or individual prognosis.
"""

from __future__ import annotations

import math
from typing import Mapping

import numpy as np
import pandas as pd

PHENOAGE_COLUMNS = [
    "RIDAGEYR",
    "albumin",
    "creatinine",
    "glucose",
    "crp",
    "lymphocyte_pct",
    "mcv",
    "rdw",
    "alkaline_phosphatase",
    "wbc",
]

# Canonical input units in the source datasets are conventional US units.
# They are converted to the units used by Supplementary Table S1.
MGDL_TO_UMOLL_CREATININE = 88.4
MGDL_TO_MMOLL_GLUCOSE = 1.0 / 18.0
GDL_TO_GL_ALBUMIN = 10.0

GAMMA = 0.0076927
MONTHS = 120.0


def _validate(values: Mapping[str, float]) -> None:
    for name in PHENOAGE_COLUMNS:
        if name not in values or values[name] is None or not math.isfinite(float(values[name])):
            raise ValueError(f"Missing or non-finite required value: {name}")
    if float(values["crp"]) <= 0:
        raise ValueError("CRP must be greater than zero for the natural-log transform")
    if not 18 <= float(values["RIDAGEYR"]) <= 120:
        raise ValueError("Age outside supported adult range 18-120 years")
    positive = ["albumin", "creatinine", "glucose", "mcv", "rdw", "alkaline_phosphatase", "wbc"]
    if any(float(values[x]) <= 0 for x in positive):
        raise ValueError("PhenoAge biomarkers must be positive")
    if not 0 <= float(values["lymphocyte_pct"]) <= 100:
        raise ValueError("Lymphocyte percentage must be between 0 and 100")


def calculate_phenoage(values: Mapping[str, float]) -> dict[str, float]:
    """Calculate Clinical PhenoAge from conventional source units.

    Expected source units:
      albumin g/dL; creatinine mg/dL; glucose mg/dL; CRP mg/dL;
      lymphocyte %, MCV fL, RDW %, ALP U/L, WBC 10^3/uL, age years.
    """
    _validate(values)
    age = float(values["RIDAGEYR"])
    albumin_gl = float(values["albumin"]) * GDL_TO_GL_ALBUMIN
    creatinine_umol = float(values["creatinine"]) * MGDL_TO_UMOLL_CREATININE
    glucose_mmol = float(values["glucose"]) * MGDL_TO_MMOLL_GLUCOSE
    crp_mgdl = float(values["crp"])

    xb = (
        -19.9067
        - 0.0336 * albumin_gl
        + 0.0095 * creatinine_umol
        + 0.1953 * glucose_mmol
        + 0.0954 * math.log(crp_mgdl)
        - 0.0120 * float(values["lymphocyte_pct"])
        + 0.0268 * float(values["mcv"])
        + 0.3306 * float(values["rdw"])
        + 0.00188 * float(values["alkaline_phosphatase"])
        + 0.0554 * float(values["wbc"])
        + 0.0804 * age
    )
    cumulative_hazard = math.exp(xb) * (math.exp(MONTHS * GAMMA) - 1.0) / GAMMA
    # Since log(1 - mortality_score) = -cumulative_hazard, using the hazard
    # directly is algebraically identical and avoids rounding mortality to 1.
    phenoage = 141.50225 + math.log(0.00553 * cumulative_hazard) / 0.090165
    mortality_score = -math.expm1(-cumulative_hazard)
    return {
        "clinical_phenoage": phenoage,
        "phenoage_delta": phenoage - age,
        "mortality_score_internal": mortality_score,
        "linear_predictor": xb,
    }


def calculate_phenoage_frame(df: pd.DataFrame) -> pd.DataFrame:
    """Vectorized calculation; incomplete rows remain NaN and are not imputed."""
    missing = [c for c in PHENOAGE_COLUMNS if c not in df]
    if missing:
        raise KeyError(f"Missing required columns: {missing}")
    out = pd.DataFrame(index=df.index, columns=["clinical_phenoage", "phenoage_delta"], dtype=float)
    valid = df[PHENOAGE_COLUMNS].notna().all(axis=1) & (df["crp"] > 0)
    v = df.loc[valid]
    xb = (
        -19.9067
        - 0.0336 * (v["albumin"] * GDL_TO_GL_ALBUMIN)
        + 0.0095 * (v["creatinine"] * MGDL_TO_UMOLL_CREATININE)
        + 0.1953 * (v["glucose"] * MGDL_TO_MMOLL_GLUCOSE)
        + 0.0954 * np.log(v["crp"])
        - 0.0120 * v["lymphocyte_pct"]
        + 0.0268 * v["mcv"]
        + 0.3306 * v["rdw"]
        + 0.00188 * v["alkaline_phosphatase"]
        + 0.0554 * v["wbc"]
        + 0.0804 * v["RIDAGEYR"]
    )
    cumulative_hazard = np.exp(xb) * (np.exp(MONTHS * GAMMA) - 1.0) / GAMMA
    pa = 141.50225 + np.log(0.00553 * cumulative_hazard) / 0.090165
    out.loc[valid, "clinical_phenoage"] = pa
    out.loc[valid, "phenoage_delta"] = pa - v["RIDAGEYR"]
    return out
