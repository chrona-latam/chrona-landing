import math
import pathlib
import sys

import pandas as pd
import pytest

HERE = pathlib.Path(__file__).resolve()
sys.path.insert(0, str(HERE.parents[1]))

from phenoage import calculate_phenoage, calculate_phenoage_frame  # noqa: E402
from unit_conversions import convert_value, harmonize_nhanes_crp_mg_dl  # noqa: E402


CASE = {
    "RIDAGEYR": 50,
    "albumin": 4.3,
    "creatinine": 0.9,
    "glucose": 90,
    "crp": 0.10,
    "lymphocyte_pct": 30,
    "mcv": 89,
    "rdw": 12.5,
    "alkaline_phosphatase": 70,
    "wbc": 6.0,
}


def test_scalar_vector_agree():
    scalar = calculate_phenoage(CASE)
    vector = calculate_phenoage_frame(pd.DataFrame([CASE])).iloc[0]
    assert math.isclose(scalar["clinical_phenoage"], vector["clinical_phenoage"], abs_tol=1e-10)
    assert math.isclose(scalar["phenoage_delta"], vector["phenoage_delta"], abs_tol=1e-10)


def test_crp_required_and_positive():
    bad = dict(CASE, crp=0)
    with pytest.raises(ValueError):
        calculate_phenoage(bad)


def test_missing_is_not_imputed():
    row = dict(CASE, crp=float("nan"))
    result = calculate_phenoage_frame(pd.DataFrame([row]))
    assert result["clinical_phenoage"].isna().all()


def test_unit_conversions():
    assert convert_value("albumin", 4.3, "g/dL", "g/L") == 43
    assert math.isclose(convert_value("glucose", 90, "mg/dL", "mmol/L"), 5.0)
    assert math.isclose(convert_value("crp", 1.0, "mg/L", "mg/dL"), 0.1)


def test_unknown_unit_rejected():
    with pytest.raises(ValueError):
        convert_value("crp", 1, "unknown", "mg/dL")


def test_extreme_profile_remains_finite():
    extreme = dict(CASE, RIDAGEYR=95, crp=20, glucose=400, rdw=25, wbc=30)
    result = calculate_phenoage(extreme)
    assert math.isfinite(result["clinical_phenoage"])


def test_nhanes_crp_cycle_harmonization():
    assert harmonize_nhanes_crp_mg_dl(0.17, "2009-2010") == 0.17
    assert math.isclose(harmonize_nhanes_crp_mg_dl(2.4, "2015-2016"), 0.24)
