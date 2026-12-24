"""Public fingerprints identify actual artifacts without retaining personal inputs."""
import hashlib
import re
import sys
from pathlib import Path

from _authenticated_client import AuthenticatedClient as TestClient

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "platform/backend"))
import server


def test_versions_are_reproducible_and_independent_of_patient():
    first = server.analyze(server.PROFILES[0])["analysis_versions"]
    second = server.analyze(server.PROFILES[1])["analysis_versions"]
    assert first == second == server.ANALYSIS_VERSIONS
    assert set(first["clocks"]) == {"phenoage", "chrona", "chrona_age"}
    for value in [first["references"], first["registry"], *first["clocks"].values()]:
        assert re.fullmatch(r"sha256:[a-f0-9]{64}", value)
    # Verify against the actual frozen Chilean artifact and evaluator, not a display label.
    digest = hashlib.sha256()
    for name in ["chrona_age/modelo/reloj_D1.json", "platform/backend/chrona_age_clock.py"]:
        digest.update(name.encode() + b"\0")
        digest.update((ROOT / name).read_bytes())
    assert first["clocks"]["chrona_age"] == "sha256:" + digest.hexdigest()


def test_renamed_pdf_has_same_fingerprint_and_spoofed_pdf_is_rejected():
    content = (ROOT / "platform/tests/fixtures/pdf_golden2/09_formato_unidad_primero.pdf").read_bytes()
    with TestClient(server.app) as client:
        first = client.post("/api/pdf/extract", files={"file": ("first.pdf", content, "application/pdf")})
        renamed = client.post("/api/pdf/extract", files={"file": ("renamed.pdf", content, "application/pdf")})
        assert first.status_code == renamed.status_code == 200
        assert first.json()["document"]["content_sha256"] == renamed.json()["document"]["content_sha256"] == hashlib.sha256(content).hexdigest()
        assert "first.pdf" not in first.text
        rejected = client.post("/api/pdf/extract", files={"file": ("pretend.pdf", b"private-not-a-pdf", "application/pdf")})
        assert rejected.status_code == 422
        assert "private-not-a-pdf" not in rejected.text
