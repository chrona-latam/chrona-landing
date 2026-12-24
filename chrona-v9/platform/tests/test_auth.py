"""Access is enforced by the server; these tests never pre-authenticate clients."""
import hashlib
import time

import pytest
from fastapi.testclient import TestClient

import server
from auth import AuthStore, safe_next

PASSWORD = "una frase larga de pruebas 2026"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "AUTH_STORE", AuthStore(tmp_path / "accounts.sqlite3"))
    monkeypatch.setattr(server, "EXAMPLE_DEMO", False)
    return TestClient(server.app)


def post(client, path, payload=None, **kwargs):
    return client.post(path, json=payload or {}, headers={"X-Chrona-Request": "1", "Origin": "http://testserver", **kwargs.pop("headers", {})}, **kwargs)


def register(client, email="carolina@example.test", name="Carolina Muñoz"):
    response = post(client, "/api/auth/register", {"name": name, "email": email, "password": PASSWORD})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("path", ["/app", "/app/", "/app/index.html", "/index.html", "/app//index.html", "//app/index.html"])
def test_app_html_cannot_bypass_login(client, path):
    response = client.get(path, follow_redirects=False)
    assert response.status_code == 303
    assert response.headers["location"].startswith("/login?next=")
    assert "reportSummary" not in response.text


@pytest.mark.parametrize("path,method", [("/api/analyze", "post"), ("/api/pdf/extract", "post"),
                                          ("/api/demo-case", "get"), ("/api/demo-case/ejemplo-2026-07-14.pdf", "get")])
def test_processing_and_reports_require_a_session(client, path, method):
    response = getattr(client, method)(path)
    assert response.status_code == 401


def test_account_creation_login_revocation_and_private_session(client):
    identity = register(client)
    assert identity["user"]["name"] == "Carolina Muñoz"
    assert identity["redirectTo"] == "/app/"
    cookie = client.cookies.get("chrona_v9_session")
    assert cookie and any(c.name == "chrona_v9_session" and c.has_nonstandard_attr("HttpOnly") for c in client.cookies.jar)
    me = client.get("/api/auth/me")
    assert me.json()["authenticated"]
    assert me.headers["cache-control"] == "no-store, max-age=0"
    assert "password" not in me.text and "salt" not in me.text
    assert client.get("/app/").status_code == 200
    with server.AUTH_STORE.database() as db:
        saved = db.execute("SELECT * FROM users WHERE email=?", ("carolina@example.test",)).fetchone()
        assert saved["password_hash"] != PASSWORD.encode() and len(saved["salt"]) == 16
        session = db.execute("SELECT * FROM sessions").fetchone()
        assert session["token_hash"] == hashlib.sha256(cookie.encode()).hexdigest()
        assert cookie not in str(tuple(session))
    assert post(client, "/api/auth/logout", headers={"X-CSRF-Token": identity["csrfToken"]}).status_code == 200
    assert not client.get("/api/auth/me").json()["authenticated"]
    client.cookies.set("chrona_v9_session", cookie, domain="testserver.local")
    assert client.get("/api/demo-case").status_code == 401
    logged = post(client, "/api/auth/login", {"email": "CAROLINA@example.test", "password": PASSWORD})
    assert logged.status_code == 200
    assert client.cookies.get("chrona_v9_session") != cookie


def test_csrf_and_cross_origin_requests_are_rejected(client):
    assert client.post("/api/auth/register", json={"name": "Xx", "email": "x@y.cl", "password": PASSWORD}).status_code == 403
    assert post(client, "/api/auth/register", {"name": "Xx", "email": "x@y.cl", "password": PASSWORD}, headers={"Origin": "https://another.test"}).status_code == 403
    identity = register(client)
    assert client.post("/api/auth/logout").status_code == 403
    assert post(client, "/api/auth/logout", headers={"X-CSRF-Token": "wrong"}).status_code == 403
    assert post(client, "/api/auth/logout", headers={"X-CSRF-Token": identity["csrfToken"], "Origin": "http://testserver:8944"}).status_code == 403
    assert client.get("/api/auth/me").json()["authenticated"]


def test_invalid_and_expired_sessions_do_not_grant_access(client):
    client.cookies.set("chrona_v9_session", "fabricated-token")
    assert client.get("/api/demo-case").status_code == 401
    client.cookies.clear()
    register(client)
    assert client.get("/api/demo-case").status_code == 200
    with server.AUTH_STORE.database() as db:
        db.execute("UPDATE sessions SET expires=?", (time.time() - 1,))
    assert client.get("/api/analyze").status_code == 401


@pytest.mark.parametrize("target", ["https://evil.test/", "//evil.test", "/app/../evil", "/app/\\evil", "/app/%0afoo", "http://[invalid"])
def test_redirects_stay_inside_the_app(target):
    assert safe_next(target) == "/app/"


def test_next_route_and_no_cleartext_password_errors(client):
    identity = post(client, "/api/auth/register", {"name": "Carolina", "email": "carolina@example.test", "password": PASSWORD,
                                                        "next": "/app/?entrada=pdf#analisis"})
    assert identity.json()["redirectTo"] == "/app/?entrada=pdf#analisis"
    response = post(client, "/api/auth/login", {"email": "bad@example.test", "password": "unreadable-private-secret"})
    assert response.status_code == 401 and "unreadable-private-secret" not in response.text


def test_password_limits_and_throttling(client):
    response = post(client, "/api/auth/register", {"name": "Carolina", "email": "carolina@example.test", "password": "short"})
    assert response.status_code == 400
    for _ in range(8):
        response = post(client, "/api/auth/login", {"email": "missing@example.test", "password": PASSWORD})
    assert response.status_code == 401
    response = post(client, "/api/auth/login", {"email": "missing@example.test", "password": PASSWORD})
    assert response.status_code == 429 and response.headers["retry-after"] == "900"


def test_different_accounts_receive_different_scopes(client):
    first = register(client)
    post(client, "/api/auth/logout", headers={"X-CSRF-Token": first["csrfToken"]})
    second = register(client, email="cuenta2@example.test", name="Segunda Cuenta")
    assert second["user"]["id"] != first["user"]["id"]
    assert second["csrfToken"] != first["csrfToken"]


def test_demo_account_is_named_and_cannot_unlock_the_main_app(client, monkeypatch):
    assert post(client, "/api/auth/demo").status_code == 404
    monkeypatch.setattr(server, "EXAMPLE_DEMO", True)
    assert client.get("/api/auth/me").json()["demoName"] == "Carolina Muñoz"
    identity = post(client, "/api/auth/demo")
    assert identity.status_code == 200
    assert identity.json()["user"]["name"] == "Carolina Muñoz"
    assert client.get("/api/demo-case").json()["personName"] == "Carolina Muñoz"
    assert post(client, "/api/auth/register", {"name": "Someone", "email": "someone@test.cl", "password": PASSWORD}).status_code == 403
    raw_cookie = client.cookies.get("chrona_v9_demo_session")
    monkeypatch.setattr(server, "EXAMPLE_DEMO", False)
    client.cookies.set("chrona_v9_session", raw_cookie)
    assert client.get("/api/demo-case").status_code == 401


def test_secure_cookie_on_https(tmp_path, monkeypatch):
    monkeypatch.setattr(server, "AUTH_STORE", AuthStore(tmp_path / "https.sqlite3"))
    client = TestClient(server.app, base_url="https://testserver")
    response = post(client, "/api/auth/register", {"name": "Carolina", "email": "carolina@example.test", "password": PASSWORD}, headers={"Origin": "https://testserver"})
    assert response.status_code == 200
    cookie = response.headers["set-cookie"].lower()
    assert "secure" in cookie and "httponly" in cookie and "samesite=lax" in cookie
