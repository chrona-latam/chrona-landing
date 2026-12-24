"""Regression coverage for the Flask → ASGI transport boundary."""
import json
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event

import anyio
import pytest
from _authenticated_client import AuthenticatedClient as TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
import server
from api_transport import MAX_REQUEST_BYTES


@pytest.fixture
def client():
    with TestClient(server.app) as client:
        yield client


@pytest.mark.parametrize("path, content_type", [
    ("/", "text/html"), ("/app.js", "javascript"), ("/styles.css", "text/css"),
    ("/docs", "text/html"), ("/openapi.json", "application/json"),
    ("/ui/tokens.css", "text/css"), ("/ui/theme.js", "javascript"),
    ("/ui/icons.svg", "image/svg+xml"),
    ("/app/", "text/html"), ("/app/app.js", "javascript"),
    ("/app/styles.css", "text/css"), ("/app/ui/navigation.css", "text/css"),
    ("/presentacion/", "text/html"), ("/presentacion/css/styles.css", "text/css"),
    ("/presentacion/assets/brand/chrona-logo-mark.png", "image/png"),
])
def test_frontend_and_documentation_routes(client, path, content_type):
    response = client.get(path)
    assert response.status_code == 200
    assert content_type in response.headers["content-type"]


def test_public_home_leads_to_a_separate_app_with_four_visible_destinations(client):
    home = client.get("/").text
    application = client.get("/app/").text
    assert 'href="/login">Iniciar sesión' in home
    assert 'href="/demo/">Explorar demo' in home
    assert 'id="waitlistForm"' in home
    assert 'id="primaryNavigation"' not in home
    sidebar = application.split('id="primaryNavigation"', 1)[1].split('</nav>', 1)[0]
    assert sidebar.count('data-primary-nav') == 4
    assert '<details' not in sidebar
    assert 'advancedNavigation' not in application
    assert 'class="results-navigation"' in application
    assert 'id="exportAllBtn"' in application
    assert 'id="scopeClearBtn"' in application


def test_openapi_describes_analysis_and_pdf_upload(client):
    schema = client.get("/openapi.json").json()
    analysis = schema["components"]["schemas"]["AnalysisInput"]
    assert analysis["properties"]["age"]["minimum"] == 18
    assert analysis["properties"]["age"]["maximum"] == 100
    assert analysis["properties"]["sex"]["enum"] == ["female", "male"]
    upload = schema["paths"]["/api/pdf/extract"]["post"]["requestBody"]
    assert upload["content"]["multipart/form-data"]["schema"]["properties"]["file"]["format"] == "binary"


@pytest.mark.parametrize("payload", [
    None, [], {}, {"age": 17, "sex": "female"}, {"age": 101, "sex": "male"},
    {"age": "nan", "sex": "female"}, {"age": 45, "sex": "unknown"},
    {"age": 45, "sex": "female", "biomarkers": ["private-clinical-value"]},
])
def test_invalid_analysis_has_private_compatible_error(client, payload):
    response = client.post("/api/analyze", content=json.dumps(payload),
                           headers={"content-type": "application/json"})
    assert response.status_code == 400
    assert set(response.json()) == {"error"}
    assert "private-clinical-value" not in response.text
    assert response.headers["cache-control"] == "no-store, max-age=0"
    assert response.headers["pragma"] == "no-cache"


def test_malformed_json_does_not_echo_document(client):
    response = client.post("/api/analyze", content='{"private-patient-name":',
                           headers={"content-type": "application/json"})
    assert response.status_code == 400
    assert "private-patient-name" not in response.text


def test_legacy_numeric_strings_nulls_and_extra_profile_fields(client):
    response = client.post("/api/analyze", json={
        "age": "45", "sex": "female", "id": "example", "biomarkers": {
            "glucose": "90", "albumin": None, "creatinine": "unreadable"
        }, "unit_errors": None,
    })
    assert response.status_code == 200
    assert response.json()["coverage"]["available"] == 1


def test_missing_or_non_file_pdf(client):
    for kwargs in ({}, {"data": {"file": "not-a-file"}},
                   {"files": {"other": ("test.pdf", b"test", "application/pdf")}}):
        response = client.post("/api/pdf/extract", **kwargs)
        assert response.status_code == 400
        assert response.json() == {"error": "PDF requerido"}


def test_invalid_pdf_has_safe_error(client):
    response = client.post("/api/pdf/extract", files={
        "file": ("private-name.pdf", b"not a PDF with private text", "application/pdf")
    })
    assert response.status_code == 422
    assert response.json() == {"error": "No fue posible extraer este PDF de manera segura."}
    assert "private" not in response.text
    assert response.headers["cache-control"] == "no-store, max-age=0"


def test_malformed_multipart_has_safe_error(client):
    response = client.post("/api/pdf/extract", content=b"private document",
                           headers={"content-type": "multipart/form-data"})
    assert response.status_code == 400
    assert response.json() == {"error": "Formulario PDF inválido"}


def test_large_accepted_upload_stays_in_memory(client, monkeypatch):
    def forbid_disk(*args, **kwargs):
        pytest.fail("PDF upload spilled to disk")

    monkeypatch.setattr(tempfile, "TemporaryFile", forbid_disk)
    monkeypatch.setattr(server, "parse_pdf_bytes", lambda data: {"received": len(data)})
    data = b"x" * (2 * 1024 * 1024)
    response = client.post("/api/pdf/extract", files={"file": ("test.pdf", data, "application/pdf")})
    assert response.status_code == 200
    assert response.json() == {"received": len(data)}


def test_declared_oversize_request_is_rejected(client):
    response = client.post("/api/pdf/extract", content=b"",
                           headers={"content-length": str(MAX_REQUEST_BYTES + 1)})
    assert response.status_code == 413
    assert response.headers["cache-control"] == "no-store, max-age=0"


@pytest.mark.parametrize("declared_length", [None, b"1"])
def test_actual_stream_is_bounded_even_without_an_accurate_length(declared_length, client):
    async def run():
        incoming = iter([
            {"type": "http.request", "body": b"x" * MAX_REQUEST_BYTES, "more_body": True},
            {"type": "http.request", "body": b"x", "more_body": False},
        ])
        outgoing = []

        async def receive():
            return next(incoming)

        async def send(message):
            outgoing.append(message)

        await server.app({
            "type": "http", "method": "POST", "path": "/api/pdf/extract",
            "headers": [(b"cookie", ("chrona_v9_session=" + client.cookies.get("chrona_v9_session")).encode()), (b"x-csrf-token", client.csrf.encode())] + ([] if declared_length is None else [(b"content-length", declared_length)]),
        }, receive, send)
        assert outgoing[0]["status"] == 413
        assert (b"cache-control", b"no-store, max-age=0") in outgoing[0]["headers"]

    anyio.run(run)


def test_pdf_work_does_not_block_health_requests(client, monkeypatch):
    started, release = Event(), Event()

    def extract(data):
        started.set()
        assert release.wait(5), "Health request was blocked by PDF extraction"
        return {"ok": True}

    monkeypatch.setattr(server, "parse_pdf_bytes", extract)
    with ThreadPoolExecutor(max_workers=2) as pool:
        upload = pool.submit(client.post, "/api/pdf/extract",
                             files={"file": ("test.pdf", b"test", "application/pdf")})
        try:
            assert started.wait(5)
            health = pool.submit(client.get, "/api/health").result(timeout=3)
            assert health.status_code == 200
        finally:
            release.set()
        assert upload.result(timeout=5).status_code == 200


@pytest.mark.parametrize("path", ["/api/missing", "/../backend/server.py", "/%2e%2e/backend/server.py"])
def test_unknown_or_parent_paths_do_not_expose_backend(client, path):
    response = client.get(path)
    assert response.status_code == 404
    assert "MODELS_BY_SEX" not in response.text
