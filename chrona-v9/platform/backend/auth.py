"""Local accounts and revocable server sessions, separate from laboratory data."""
from __future__ import annotations

import hashlib
import account_controls as controls
import hmac
import os
import posixpath
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import quote, urlsplit

from fastapi import HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

SESSION_SECONDS = 12 * 60 * 60
PASSWORD_MIN = 15
SCRYPT_N = 2 ** 17
PRIVATE_PAGES = {"/app", "/app/", "/app/index.html", "/index.html"}


def safe_next(value: str = "/app/") -> str:
    if len(value) > 1500 or any(ord(char) < 32 for char in value) or "\\" in value:
        return "/app/"
    try:
        parts = urlsplit(value)
    except ValueError:
        return "/app/"
    if parts.scheme or parts.netloc or parts.path not in {"/app", "/app/", "/app/index.html", "/app/lectura-ejemplo.html"}:
        return "/app/"
    return value if parts.path != "/app" else "/app/"


def password_hash(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode("utf-8"), salt=salt, n=SCRYPT_N, r=8, p=1,
                          maxmem=256 * 1024 * 1024, dklen=32)


class AuthStore:
    def __init__(self, path: Path):
        self.path = Path(path)
        self._ready = False
        self._lock = threading.Lock()

    @contextmanager
    def database(self):
        if not self._ready:
            with self._lock:
                if not self._ready:
                    self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
                    with sqlite3.connect(self.path) as db:
                        db.executescript("""
                          CREATE TABLE IF NOT EXISTS users (
                            id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT NOT NULL,
                            salt BLOB, password_hash BLOB, kind TEXT NOT NULL, created REAL NOT NULL);
                          CREATE TABLE IF NOT EXISTS sessions (
                            token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL,
                            csrf TEXT NOT NULL, expires REAL NOT NULL);
                          CREATE INDEX IF NOT EXISTS session_user ON sessions(user_id);
                          CREATE TABLE IF NOT EXISTS attempts (bucket TEXT NOT NULL, created REAL NOT NULL);
                          CREATE INDEX IF NOT EXISTS attempts_bucket ON attempts(bucket, created);
                        """)
                        controls.schema(db)
                    if os.name != "nt":
                        self.path.chmod(0o600)
                    self._ready = True
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA secure_delete=ON")
        try:
            with db:
                yield db
        finally:
            db.close()

    @staticmethod
    def public(user):
        return {key: user[key] for key in ("id", "name", "email", "kind")}

    def register(self, name: str, email: str, password: str):
        name = " ".join(name.split())
        email = email.strip().casefold()
        if not 2 <= len(name) <= 80 or any(ord(c) < 32 for c in name):
            raise HTTPException(400, "Escribe tu nombre, entre 2 y 80 caracteres.")
        if len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
            raise HTTPException(400, "Escribe un correo electrónico válido.")
        if not PASSWORD_MIN <= len(password) <= 128:
            raise HTTPException(400, "Usa una contraseña de entre 15 y 128 caracteres.")
        salt = secrets.token_bytes(16)
        digest = password_hash(password, salt)
        user = {"id": secrets.token_hex(16), "name": name, "email": email, "kind": "personal"}
        try:
            with self.database() as db:
                db.execute("INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)",
                           (user["id"], email, name, salt, digest, "personal", time.time()))
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Ya existe una cuenta con ese correo. Puedes iniciar sesión.") from None
        return user

    def limit(self, address: str, email: str):
        now = time.time()
        buckets = [("ip:" + address, 20), ("account:" + email.strip().casefold(), 8)]
        denied = False
        with self.database() as db:
            db.execute("DELETE FROM attempts WHERE created < ?", (now - 900,))
            for value, maximum in buckets:
                bucket = hashlib.sha256(value.encode()).hexdigest()
                count = db.execute("SELECT COUNT(*) FROM attempts WHERE bucket=?", (bucket,)).fetchone()[0]
                if count >= maximum:
                    denied = True
                else:
                    db.execute("INSERT INTO attempts VALUES (?, ?)", (bucket, now))
        if denied:
            raise HTTPException(429, "Hay varios intentos de acceso. Espera 15 minutos y vuelve a intentarlo.",
                                headers={"Retry-After": "900"})

    def authenticate(self, email: str, password: str, *, proof=False):
        with self.database() as db:
            row = db.execute("SELECT * FROM users WHERE email=? AND kind='personal'", (email.strip().casefold(),)).fetchone()
        # An unknown email follows the same expensive hashing path.
        usable = row is not None and row["salt"] is not None and row["password_hash"] is not None
        salt = row["salt"] if usable else b"chrona-no-account"
        digest = password_hash(password, salt)
        expected = row["password_hash"] if usable else bytes(32)
        if not hmac.compare_digest(digest, expected) or not usable:
            raise HTTPException(401, "El correo o la contraseña no coinciden.")
        return (self.public(row),expected) if proof else self.public(row)

    def demo_user(self, name: str):
        with self.database() as db:
            db.execute("INSERT OR IGNORE INTO users VALUES (?, NULL, ?, NULL, NULL, 'demo', ?)",
                       ("demo-carolina", name, time.time()))
            db.execute("UPDATE users SET name=? WHERE id='demo-carolina'", (name,))
            return self.public(db.execute("SELECT * FROM users WHERE id='demo-carolina'").fetchone())

    def create_session(self, user_id: str, *, agent="", code="", proof=None):
        token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        hashed=hashlib.sha256(token.encode()).hexdigest()
        now=time.time()
        with self.database() as db:
            db.execute('BEGIN IMMEDIATE')
            controls.clean_expired(db)
            row=db.execute('SELECT kind,password_hash FROM users WHERE id=?',(user_id,)).fetchone()
            if not row or (proof is not None and not hmac.compare_digest(proof,row["password_hash"] or b"")):
                raise HTTPException(401,"Vuelve a ingresar tus datos.")
            if not controls.check_factor(self,db,user_id,code):
                return None
            db.execute("INSERT INTO sessions VALUES (?, ?, ?, ?)",(hashed,user_id,csrf,now+SESSION_SECONDS))
            db.execute("INSERT INTO devices VALUES(?,?,?,?,?)",
                       (secrets.token_hex(16),hashed,controls.device_label(agent),now,now))
            if row['kind']=='personal':
                controls.event(db,user_id,'sign_in')
        return token, csrf

    def session(self, token: str | None):
        if not token or len(token)>100:
            return None
        now=time.time()
        with self.database() as db:
            row=db.execute("SELECT u.*,s.csrf,d.id device_id FROM sessions s JOIN users u ON u.id=s.user_id "
                           "JOIN devices d ON d.session_hash=s.token_hash WHERE s.token_hash=? AND s.expires>? "
                           "AND d.seen>?",(hashlib.sha256(token.encode()).hexdigest(),now,now-controls.IDLE_SECONDS)).fetchone()
        return {"user": self.public(row),"csrfToken":row["csrf"],"deviceId":row["device_id"]} if row else None

    def revoke(self, token: str | None):
        if token:
            with self.database() as db:
                db.execute("DELETE FROM sessions WHERE token_hash=?", (hashlib.sha256(token.encode()).hexdigest(),))


class AccessMiddleware:
    def __init__(self, app, store, is_demo):
        self.app, self.store, self.is_demo = app, store, is_demo

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        path = scope["path"]
        private_page = posixpath.normpath(path).strip("/").casefold() in {"app", "app/index.html", "index.html", "app/lectura-ejemplo.html"}
        private = private_page or path in {"/api/analyze", "/api/pdf/extract"} or path.startswith("/api/demo-case")
        identity = private or path.startswith("/api/auth/") or path in {"/login", "/login/"}
        if not identity:
            return await self.app(scope, receive, send)
        request = Request(scope)
        name = "chrona_v9_demo_session" if self.is_demo() else "chrona_v9_session"
        session = await run_in_threadpool(self.store().session, request.cookies.get(name))
        if session and (session["user"]["kind"] == "demo") != self.is_demo():
            session = None
        scope.setdefault("state", {})["account"] = session
        if private and session is None:
            if private_page:
                target = ("/app/lectura-ejemplo.html" if path == "/app/lectura-ejemplo.html" else "/app/") + (("?" + scope["query_string"].decode("latin-1")) if scope.get("query_string") else "")
                response = RedirectResponse("/login?next=" + quote(target, safe=""), status_code=303)
            else:
                response = JSONResponse({"error": "Inicia sesión para continuar."}, status_code=401)
            response.headers["Cache-Control"] = "no-store"
            return await response(scope, receive, send)
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            expected = str(request.base_url).rstrip("/")
            invalid_origin = origin is not None and origin != expected
            public_auth = path in {"/api/auth/login", "/api/auth/register", "/api/auth/demo"}
            valid_token = (request.headers.get("x-chrona-request") == "1" if public_auth else
                           bool(session) and hmac.compare_digest(request.headers.get("x-csrf-token", ""), session["csrfToken"]))
            if invalid_origin or not valid_token:
                return await JSONResponse({"error": "No se pudo verificar la solicitud. Recarga e inténtalo otra vez."}, status_code=403)(scope, receive, send)
        async def private_headers(message):
            if message["type"] == "http.response.start":
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() not in {b"cache-control", b"pragma"}]
                message = {**message, "headers": headers + [(b"cache-control", b"no-store, max-age=0"),
                                                           (b"pragma", b"no-cache"), (b"x-frame-options", b"DENY")]}
            await send(message)
        await self.app(scope, receive, private_headers)


class Credentials(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(default="",max_length=40)
    next: str = Field(default="/app/", max_length=1500)


class Registration(Credentials):
    name: str = Field(min_length=2, max_length=80)


class DemoAccess(BaseModel):
    next: str = Field(default="/app/", max_length=1500)


def install_auth(app, *, store, is_demo, demo_name, root: Path):
    app.add_middleware(AccessMiddleware, store=store, is_demo=is_demo)

    def cookie_name():
        return "chrona_v9_demo_session" if is_demo() else "chrona_v9_session"

    controls.install_controls(app,store,is_demo,password_hash,cookie_name)

    def issue(request, user, target, *, code="", proof=None):
        name = "chrona_v9_demo_session" if is_demo() else "chrona_v9_session"
        issued=store().create_session(user["id"],agent=request.headers.get("user-agent",""),code=code,proof=proof)
        if issued is None:
            return JSONResponse({"needsCode":True,"error":"Escribe un código de verificación."},status_code=401)
        token,csrf=issued
        store().revoke(request.cookies.get(name))
        response = JSONResponse({"user": user, "csrfToken": csrf, "redirectTo": safe_next(target)})
        response.set_cookie(name, token, max_age=SESSION_SECONDS, httponly=True, samesite="lax",
                            secure=request.url.scheme == "https", path="/")
        return response

    @app.get("/login", include_in_schema=False)
    @app.get("/login/", include_in_schema=False)
    def login_page(request: Request, next: str = "/app/"):
        if request.state.account:
            return RedirectResponse(safe_next(next), status_code=303)
        return FileResponse(root / "platform/access/index.html")

    @app.get("/api/auth/me")
    def current_account(request: Request):
        session = request.state.account
        return {"authenticated": bool(session), "demo": is_demo(),
                "demoName": demo_name() if is_demo() else None, **(session or {})}

    @app.post("/api/auth/register")
    def register(payload: Registration, request: Request):
        if is_demo():
            raise HTTPException(403, "Utiliza la cuenta de Carolina para entrar.")
        store().limit(request.client.host if request.client else "unknown", payload.email)
        return issue(request, store().register(payload.name, payload.email, payload.password), payload.next)

    @app.post("/api/auth/login")
    def login(payload: Credentials, request: Request):
        if is_demo():
            raise HTTPException(403, "Utiliza la cuenta de Carolina para entrar.")
        store().limit(request.client.host if request.client else "unknown", payload.email)
        user,proof=store().authenticate(payload.email,payload.password,proof=True)
        return issue(request,user,payload.next,code=payload.code,proof=proof)

    @app.post("/api/auth/demo")
    def demo_login(payload: DemoAccess, request: Request):
        if not is_demo():
            raise HTTPException(404, "Acceso no disponible.")
        return issue(request, store().demo_user(demo_name()), payload.next)

    @app.post("/api/auth/logout")
    def logout(request: Request):
        if request.state.account and not is_demo():
            with store().database() as db:
                controls.event(db,request.state.account["user"]["id"],"sign_out")
        name = "chrona_v9_demo_session" if is_demo() else "chrona_v9_session"
        store().revoke(request.cookies.get(name))
        response = JSONResponse({"ok": True})
        response.delete_cookie(name, path="/", httponly=True, samesite="lax", secure=request.url.scheme == "https")
        return response
