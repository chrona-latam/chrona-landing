"""Fase 2: subgrupo provisional "Tiroides y micronutrientes" (ENS 2016-2017)."""


import json
import pathlib
import sys

from _authenticated_client import AuthenticatedClient as TestClient

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEMO = ROOT / "platform"
sys.path.insert(0, str(DEMO / "backend"))
from ens_ranges import SUPPLEMENTARY_FIELDS  # noqa: E402
from pdf_parser import EXPECTED_UNITS, SUPPORTED_FIELDS, _parse_extracted_pages  # noqa: E402
from server import MODEL_METADATA, RANGES, app  # noqa: E402

PENDING = "Pendiente de redacción clínica"


def client():
    return TestClient(app)


def test_reference_data_exposes_the_subgroup_outside_the_six_systems():
    data = client().get("/api/reference-data").json()
    assert set(data["supplementary_biomarkers"]) == set(SUPPLEMENTARY_FIELDS)
    group = data["panel_groups"]["thyroid_micronutrients"]
    assert group["label"] == "Tiroides y micronutrientes"
    assert group["provisional"] is True
    assert group["in_system_scores"] is False
    assert group["biomarkers"] == list(SUPPLEMENTARY_FIELDS)
    for members in data["systems"].values():
        assert not set(members["biomarkers"]) & set(SUPPLEMENTARY_FIELDS)
    assert len(data["biomarkers"]) == 31
    for field, spec in data["supplementary_biomarkers"].items():
        assert spec["systems"] == []
        assert spec["needs_clinical_review"] is True
        assert spec["optimal_target"] is None
        assert spec["band_sources"] == ["ENS 2016-2017"]
        for bands in spec["ranges"].values():
            assert all(band["source"] == "ENS 2016-2017" and band["n"] >= 120 for band in bands)


def _profile(profile_id):
    profiles = client().get("/api/profiles").json()
    return json.loads(json.dumps(next(item for item in profiles if item["id"] == profile_id)))


def test_new_markers_do_not_change_system_scores_coverage_or_comparator():
    c = client()
    with_markers = _profile("female_favorable")
    assert set(SUPPLEMENTARY_FIELDS) <= set(with_markers["biomarkers"])
    without_markers = json.loads(json.dumps(with_markers))
    for field in SUPPLEMENTARY_FIELDS:
        without_markers["biomarkers"].pop(field)

    full = c.post("/api/analyze", json=with_markers).json()
    core = c.post("/api/analyze", json=without_markers).json()

    assert full["systems"] == core["systems"]
    assert full["coverage"] == core["coverage"]
    assert full["coverage"]["total"] == 31
    assert full["chrona"] == core["chrona"]
    assert full["phenoage"] == core["phenoage"]
    rows = {row["field"]: row for row in full["biomarkers"]}
    for field in SUPPLEMENTARY_FIELDS:
        assert rows[field]["panel_group"] == "thyroid_micronutrients"
        assert rows[field]["range_available"] is True
        assert rows[field]["reference_provenance"]["state"] == "ens_no_nhanes_equivalent"
        assert rows[field]["needs_clinical_review"] is True
        assert rows[field]["optimal_status"] is None
    assert [row["field"] for row in core["biomarkers"]] == [
        row["field"] for row in full["biomarkers"] if row["field"] not in SUPPLEMENTARY_FIELDS
    ]
    for system in full["systems"]:
        assert set(system["drivers"]) <= set(MODEL_METADATA["systems"][system["id"]])


def test_synthetic_values_come_from_the_ens_median_of_the_profile_band():
    profile = _profile("female_favorable")
    for field in SUPPLEMENTARY_FIELDS:
        band = next(
            band for band in RANGES["supplementary_biomarkers"][field]["bands"]
            if band["sex"] == profile["sex"] and band["age_min"] <= profile["age"]
            and (band["age_max"] is None or profile["age"] <= band["age_max"])
        )
        assert profile["biomarkers"][field] == band["p50"]


def test_parser_reads_the_five_markers_with_documented_units_only():
    assert set(SUPPLEMENTARY_FIELDS) <= set(EXPECTED_UNITS)
    for field in SUPPLEMENTARY_FIELDS:
        assert EXPECTED_UNITS[field] == RANGES["supplementary_biomarkers"][field]["unit"]
        assert field not in SUPPORTED_FIELDS
    result = _parse_extracted_pages([
        "\n".join([
            "25-OH VITAMINA D 24.5 ng/mL",
            "TSH 2.1 uUI/mL 0.3 - 4.2",
            "T4 LIBRE 1.21 ng/dL",
            "ANTICUERPOS ANTI-PEROXIDASA TIROIDEA 3.2 UI/mL",
            "FOLATO SERICO 12.4 ng/mL",
            "TIROXINA (T4) 8.1 ug/dL",
        ])
    ])
    assert result["supplementary_biomarkers"] == {
        "vitamin_d_25oh": 24.5, "tsh": 2.1, "free_t4": 1.21, "anti_tpo": 3.2, "folate_serum": 12.4,
    }
    assert result["unit_errors"] == {}
    assert result["supported_total"] == 31
    assert result["recognized_count"] == 0
    assert "total_t4" in result["unsupported_detected"]
    assert not {"vitamin_d", "tsh", "t4"} & set(result["unsupported_detected"])


def test_parser_flags_other_units_instead_of_converting():
    result = _parse_extracted_pages(["VITAMINA D 60 nmol/L\nT4 LIBRE 15 pmol/L\nFOLATO 30 nmol/L"])
    # plataforma-v2 (contrato B): sin factor con fuente no hay valor calculable; el número impreso se conserva en
    # `fields` y la unidad queda en revisión.
    assert result["supplementary_biomarkers"] == {}
    assert set(result["unit_errors"]) == {"vitamin_d_25oh", "free_t4", "folate_serum"}
    originales = {f["key"]: (f["original_number"], f["status"]) for f in result["fields"]}
    assert originales == {"vitamin_d_25oh": (60.0, "requiere_revision"), "free_t4": (15.0, "requiere_revision"),
                          "folate_serum": (30.0, "requiere_revision")}


def test_supplementary_value_with_unit_error_is_not_compared():
    payload = {
        "age": 45, "sex": "female",
        "biomarkers": {"glucose": 90, "tsh": 2.0},
        "unit_errors": {"tsh": "Unidad reportada mUI/mL; se esperaba uUI/mL."},
    }
    result = client().post("/api/analyze", json=payload).json()
    tsh = next(row for row in result["biomarkers"] if row["field"] == "tsh")
    assert tsh["range_available"] is False
    assert tsh["panel_group"] == "thyroid_micronutrients"
    assert result["coverage"]["excluded_unit_errors"] == []
