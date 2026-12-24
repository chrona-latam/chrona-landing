"""Explicit unit conversions for Clinical PhenoAge.

Canonical units follow Levine et al. supplementary Table S1:
albumin g/L, creatinine umol/L, glucose mmol/L, CRP mg/dL,
lymphocytes %, MCV fL, RDW %, alkaline phosphatase U/L,
WBC 1000 cells/uL, and age years.
"""

CONVERSION_FACTORS = {
    ("albumin", "g/dL", "g/L"): 10.0,
    ("albumin", "g/L", "g/L"): 1.0,
    ("creatinine", "mg/dL", "umol/L"): 88.4,
    ("creatinine", "umol/L", "umol/L"): 1.0,
    ("glucose", "mg/dL", "mmol/L"): 1.0 / 18.0,
    ("glucose", "mmol/L", "mmol/L"): 1.0,
    ("crp", "mg/L", "mg/dL"): 0.1,
    ("crp", "mg/dL", "mg/dL"): 1.0,
    ("lymphocyte_pct", "%", "%"): 1.0,
    ("mcv", "fL", "fL"): 1.0,
    ("rdw", "%", "%"): 1.0,
    ("alkaline_phosphatase", "U/L", "U/L"): 1.0,
    ("wbc", "10^3/uL", "10^3/uL"): 1.0,
    ("wbc", "k/uL", "10^3/uL"): 1.0,
    ("age", "years", "years"): 1.0,
}


def convert_value(analyte: str, value: float, source_unit: str, target_unit: str) -> float:
    key = (analyte, source_unit, target_unit)
    if key not in CONVERSION_FACTORS:
        raise ValueError(f"Unsupported unit conversion: {key}")
    return float(value) * CONVERSION_FACTORS[key]


def harmonize_nhanes_crp_mg_dl(value: float, cycle: str) -> float:
    """Return CRP in mg/dL across NHANES cycles used by CHRONA.

    2005-2010 LBXCRP is released in mg/dL. 2015-2018 LBXHSCRP is
    released in mg/L and must be divided by 10 for the PhenoAge formula.
    """
    cycle = str(cycle)
    if cycle in {"2015-2016", "2017-2018"}:
        return convert_value("crp", value, "mg/L", "mg/dL")
    if cycle in {"2005-2006", "2007-2008", "2009-2010"}:
        return float(value)
    raise ValueError(f"Unsupported NHANES cycle for CRP harmonization: {cycle}")
