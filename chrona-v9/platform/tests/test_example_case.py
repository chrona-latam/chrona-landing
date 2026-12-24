"""The separate demo uses synthetic history and the production analysis contract."""
import sys
import io
from pathlib import Path

import pdfplumber
import pytest
from _authenticated_client import AuthenticatedClient as TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import server


@pytest.fixture
def example_client(monkeypatch):
    monkeypatch.setattr(server, "EXAMPLE_DEMO", True)
    return TestClient(server.app)


def test_main_application_does_not_preload_or_serve_example_reports(monkeypatch):
    monkeypatch.setattr(server, "EXAMPLE_DEMO", False)
    client = TestClient(server.app)
    assert client.get("/api/demo-case").json() == {"enabled": False}
    assert client.get("/api/demo-case/ejemplo-2026-07-14.pdf").status_code == 404
    assert 'id="waitlistForm"' in client.get("/").text


def test_demo_entry_preserves_hostname_and_uses_its_own_port(monkeypatch):
    monkeypatch.setattr(server, "EXAMPLE_PORT", 8944)
    response = TestClient(server.app).get("http://chrona.local:8942/demo/", follow_redirects=False)
    assert response.headers["location"] == "http://chrona.local:8944/"


def test_complete_example_has_four_female_exams_and_age_at_collection(example_client):
    assert example_client.get("/", follow_redirects=False).headers["location"] == "/login"
    case = example_client.get("/api/demo-case").json()
    assert case["synthetic"] and case["enabled"]
    entries = case["entries"]
    assert [entry["labDate"] for entry in entries] == ["2025-08-12", "2025-12-09", "2026-03-17", "2026-07-14"]
    assert [entry["profile"]["ageYears"] for entry in entries] == [44, 44, 45, 45]
    for entry in entries:
        assert entry["profile"]["sex"] == "female"
        assert len(entry["biomarkers"]) == 31 and len(entry["supplementary"]) == 5
        values = {**entry["biomarkers"], **entry["supplementary"]}
        assert all(row["confirmed"] and row["source"] == "demo" and not row["unitError"] for row in values.values())
        assert all(evidence["laboratory"] == case["laboratory"] and evidence["method"] for evidence in entry["inputEvidence"].values())
        assert entry["derived"]["analysis_versions"]
        clocks = entry["derived"]["method_comparison"]
        assert [clock["id"] for clock in clocks] == ["phenoage", "chrona", "chrona_age"]
        assert all(clock["status"] == "disponible" for clock in clocks)


def test_example_predictions_are_computed_by_the_actual_analyzer(example_client):
    entry = example_client.get("/api/demo-case").json()["entries"][-1]
    response = example_client.post("/api/analyze", json={
        "age": entry["profile"]["ageYears"], "sex": "female",
        "biomarkers": {key: row["value"] for key, row in {**entry["biomarkers"], **entry["supplementary"]}.items()},
        "unit_errors": {},
    })
    assert response.status_code == 200
    assert response.json() == entry["derived"]


def test_each_example_pdf_is_fictitious_and_matches_its_own_exam(example_client):
    case = example_client.get("/api/demo-case").json()
    for entry in case["entries"]:
        response = example_client.get(entry["examplePdf"])
        assert response.status_code == 200 and response.content.startswith(b"%PDF")
        assert response.headers["content-type"] == "application/pdf"
        assert response.headers["cache-control"] == "no-store, max-age=0"
        with pdfplumber.open(io.BytesIO(response.content)) as report:
            assert len(report.pages) == 1
            text = "\n".join(page.extract_text() for page in report.pages)
        assert "Carolina Muñoz" in text and "Documento de demostración" in text
        assert entry["labDate"] in text and f"{entry['profile']['ageYears']} años" in text
        for key in {**entry["biomarkers"], **entry["supplementary"]}:
            spec = {**server.REFERENCE_DATA["biomarkers"], **server.REFERENCE_DATA["supplementary_biomarkers"]}[key]
            assert spec["label"] in text
    assert example_client.get("/api/demo-case/unknown.pdf").status_code == 404


def test_printed_lab_flags_remain_separate_from_population_comparison(example_client):
    entry = example_client.get("/api/demo-case").json()["entries"][-1]
    assert entry["labReferences"]["glucose"]["flag"] == "H"
    assert entry["labReferences"]["glucose"]["synthetic"] is True
    glucose = next(row for row in entry["derived"]["biomarkers"] if row["field"] == "glucose")
    assert glucose["value"] == 100
    assert "synthetic" not in glucose


def test_demo_reports_round_trip_every_result_without_confirming_crp_method(example_client):
    from pdf_parser import parse_pdf_bytes

    for entry in example_client.get("/api/demo-case").json()["entries"]:
        parsed = parse_pdf_bytes(example_client.get(entry["examplePdf"]).content)
        expected = {**entry["biomarkers"], **entry["supplementary"]}
        rows = {row["key"]: row for row in parsed["fields"]}
        assert parsed["fecha_toma"] == entry["labDate"]
        assert not parsed["unit_errors"] and not parsed["conflicted_fields"]
        assert len(parsed["fields"]) == len(expected) == 36
        for key, original in expected.items():
            assert rows[key]["value"] == pytest.approx(original["value"])
            assert rows[key]["unit"] == original["unit"]
        assert rows["crp"]["status"] == "method_unconfirmed"
