"""Controls for personal accounts. This database never receives laboratory results."""
from __future__ import annotations

import base64
import hashlib
import io
import os
import re
import secrets
import sqlite3
import threading
import time
from pathlib import Path

import pyotp
import qrcode
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

IDLE_SECONDS = 30 * 60
SETUP_SECONDS = 10 * 60
_KEY_LOCK = threading.Lock()


def schema(db):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS devices (
            id TEXT PRIMARY KEY, session_hash TEXT UNIQUE NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
            label TEXT NOT NULL, created REAL NOT NULL, seen REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS factors (
            user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, secret BLOB NOT NULL,
            last_step INTEGER NOT NULL, enrolled REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS factor_setups (
            user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, secret BLOB NOT NULL,
            device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE, expires REAL NOT NULL);
        CREATE TABLE IF NOT EXISTS recovery (
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            digest TEXT NOT NULL, PRIMARY KEY(user_id,digest));
        CREATE TABLE IF NOT EXISTS account_events (
            id INTEGER PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            action TEXT NOT NULL, happened REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS recent_events ON account_events(user_id, happened DESC);
        CREATE INDEX IF NOT EXISTS seen_devices ON devices(seen);
    """)


def event(db, uid, action):
    db.execute("INSERT INTO account_events(user_id,action,happened) VALUES (?,?,?)",(uid,action,time.time()))
    db.execute("DELETE FROM account_events WHERE user_id=? AND id NOT IN "
               "(SELECT id FROM account_events WHERE user_id=? ORDER BY id DESC LIMIT 30)",(uid,uid))


def device_label(agent):
    """Store a coarse label rather than the raw browser identifier or an IP."""
    agent=agent.lower()
    browser=next((name for marker,name in [('edg/', 'Edge'), ('firefox','Firefox'), ('fxios','Firefox'),
        ('chrome','Chrome'),('crios','Chrome'),('safari','Safari')] if marker in agent),'Navegador')
    system=next((name for marker,name in [('android','Android'),('iphone','iPhone'),('ipad','iPad'),
        ('windows','Windows'),('macintosh','Mac'),('linux','Linux')] if marker in agent),None)
    return browser+(' · '+system if system else '')


def clean_expired(db):
    now=time.time()
    db.execute("DELETE FROM factor_setups WHERE expires<=?",(now,))
    db.execute("DELETE FROM sessions WHERE expires<=? OR token_hash IN "
               "(SELECT session_hash FROM devices WHERE seen<=?)",(now,now-IDLE_SECONDS))


def cipher(store, *, create=False):
    # The private installation puts this outside the database and its backup directory.
    path=Path(os.environ.get('CHRONA_FACTOR_KEY',str(store.path.with_suffix('.key'))))
    with _KEY_LOCK:
        if create and not path.exists():
            path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
            try:
                fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
            except FileExistsError:
                pass
            else:
                with os.fdopen(fd,'wb') as out:
                    out.write(Fernet.generate_key())
                    out.flush()
                    os.fsync(out.fileno())
        try:
            return Fernet(path.read_bytes())
        except (ValueError,OSError):
            raise HTTPException(503,'La clave del verificador no está disponible.') from None


def decode_secret(store, encrypted, uid):
    try:
        payload=cipher(store).decrypt(encrypted).decode('ascii')
        identifier,secret=payload.split(':',1)
        if not secrets.compare_digest(identifier,uid):
            raise InvalidToken
        return secret
    except (ValueError,InvalidToken):
        raise HTTPException(503,'No pudimos abrir el verificador de esta cuenta.') from None


def valid_step(secret, otp, last_step):
    if not re.fullmatch(r'[0-9]{6}',otp):
        return None
    verifier=pyotp.TOTP(secret)
    step=int(time.time())//verifier.interval
    for offset in (0,-1,1):
        attempt=step+offset
        if attempt>last_step and verifier.verify(otp,for_time=attempt*verifier.interval):
            return attempt
    return None


def digest(uid, code):
    return hashlib.sha256((uid+':'+code.replace('-','').strip().lower()).encode()).hexdigest()


def bad_code():
    raise HTTPException(400,'El código no coincide, caducó o ya fue utilizado. Prueba con un código nuevo.')


def check_factor(store, db, uid, code):
    """Consume a valid code once. The caller holds an immediate transaction."""
    row=db.execute("SELECT secret,last_step FROM factors WHERE user_id=?",(uid,)).fetchone()
    if not row:
        return True
    code=code.strip()
    if not code:
        return False
    if re.fullmatch(r'[a-fA-F0-9]{6}(?:-?[a-fA-F0-9]{6}){3}',code):
        if db.execute('DELETE FROM recovery WHERE user_id=? AND digest=?',(uid,digest(uid,code))).rowcount:
            event(db,uid,'recovery_used')
            return True
        bad_code()
    secret=decode_secret(store,row['secret'],uid)
    step=valid_step(secret,code,row['last_step'])
    if step is None:
        bad_code()
    if not db.execute("UPDATE factors SET last_step=? WHERE user_id=? AND last_step<?",(step,uid,step)).rowcount:
        bad_code()
    return True


def revoke_others(db, uid, device_id):
    db.execute("DELETE FROM sessions WHERE user_id=? AND token_hash NOT IN "
               "(SELECT session_hash FROM devices WHERE id=?)",(uid,device_id))


def issue_recovery(db, uid):
    codes=['-'.join(secrets.token_hex(3) for _ in range(4)) for _ in range(8)]
    db.execute("DELETE FROM recovery WHERE user_id=?",(uid,))
    db.executemany('INSERT INTO recovery VALUES (?,?)',[(uid,digest(uid,code)) for code in codes])
    return codes


class Proof(BaseModel):
    password: str=Field(min_length=1,max_length=128)
    code: str=Field(default='',max_length=40)


class Verify(BaseModel):
    code: str=Field(min_length=6,max_length=6)


class Device(BaseModel):
    device: str=Field(min_length=3,max_length=40)


class NewPassword(Proof):
    new_password: str=Field(min_length=15,max_length=128)


def install_controls(app, store, is_demo, password_hash, cookie_name):
    def personal(request):
        identity=request.state.account
        if not identity:
            raise HTTPException(401,'Vuelve a iniciar sesión.')
        if is_demo() or identity['user']['kind']!='personal':
            raise HTTPException(403,'Esta opción solo está disponible en tu cuenta personal.')
        return identity['user'],identity['deviceId']

    def require_active(db, user, device):
        db.execute('BEGIN IMMEDIATE')
        clean_expired(db)
        if db.execute("SELECT 1 FROM sessions s JOIN devices d ON d.session_hash=s.token_hash "
                      "WHERE d.id=? AND s.user_id=?",(device,user['id'])).fetchone() is None:
            raise HTTPException(401,'Vuelve a iniciar sesión.')

    def reauthenticate(request, payload):
        user,device=personal(request)
        auth=store()
        auth.limit('proof:'+user['id'],'proof:'+user['id'])
        try:
            candidate=auth.authenticate(user['email'],payload.password)
        except HTTPException:
            raise HTTPException(400,'Comprueba tu contraseña actual.') from None
        if candidate['id']!=user['id']:
            raise HTTPException(400,'La cuenta ha cambiado.')
        return auth,user,device

    def require_factor(auth,db,uid,code):
        if not check_factor(auth,db,uid,code):
            raise HTTPException(400,'Escribe un código nuevo de tu aplicación o de recuperación.')

    @app.get('/api/auth/security')
    def security(request: Request):
        user,current=personal(request)
        uid=user['id']
        with store().database() as db:
            require_active(db,user,current)
            enrolled=bool(db.execute('SELECT 1 FROM factors WHERE user_id=?',(uid,)).fetchone())
            remaining=db.execute('SELECT COUNT(*) FROM recovery WHERE user_id=?',(uid,)).fetchone()[0]
            rows=db.execute("SELECT d.id,d.label,d.created,d.seen FROM devices d JOIN sessions s ON d.session_hash=s.token_hash "
                            "WHERE s.user_id=? ORDER BY d.seen DESC LIMIT 40",(uid,)).fetchall()
            activity=db.execute("SELECT action,happened FROM account_events WHERE user_id=? ORDER BY id DESC LIMIT 15",(uid,)).fetchall()
        return {'mfa':enrolled, 'remaining':remaining,'idleSeconds':IDLE_SECONDS,
                'devices':[dict(d,current=(d['id']==current)) for d in rows],
                'events':[dict(e) for e in activity]}

    @app.post('/api/auth/device/revoke')
    def revoke_device(request: Request, payload: Device):
        user,device=personal(request)
        with store().database() as db:
            require_active(db,user,device)
            if payload.device=='others':
                revoke_others(db,user['id'],device)
            elif device==payload.device:
                raise HTTPException(400,'Usa «Cerrar sesión» para salir en este dispositivo.')
            elif not db.execute('DELETE FROM sessions WHERE user_id=? AND token_hash IN '
                    '(SELECT session_hash FROM devices WHERE id=?)',(user['id'],payload.device)).rowcount:
                raise HTTPException(404,'Esa sesión ya no está disponible.')
            event(db,user['id'],'revoked')
        return {'ok':True}

    @app.post('/api/auth/activity')
    def activity(request: Request):
        user,device=personal(request)
        with store().database() as db:
            require_active(db,user,device)
            db.execute('UPDATE devices SET seen=? WHERE id=?',(time.time(),device))
        return {'ok':True}

    @app.post('/api/auth/mfa/start')
    def start_mfa(request: Request,payload: Proof):
        auth,user,device=reauthenticate(request,payload)
        uid=user['id']
        secret=pyotp.random_base32()
        with auth.database() as db:
            require_active(db,user,device)
            if db.execute('SELECT 1 FROM factors WHERE user_id=?',(uid,)).fetchone():
                raise HTTPException(409,'Ya está activa la verificación en dos pasos.')
            encrypted=cipher(auth,create=True).encrypt((uid+':'+secret).encode())
            db.execute('INSERT OR REPLACE INTO factor_setups VALUES(?,?,?,?)',(uid,encrypted,device,time.time()+SETUP_SECONDS))
        uri=pyotp.TOTP(secret).provisioning_uri(name=user['email'],issuer_name='CHRONA')
        output=io.BytesIO()
        qrcode.make(uri,box_size=6,border=4).save(output,format='PNG')
        return {'key':secret,'qr':'data:image/png;base64,'+base64.b64encode(output.getvalue()).decode('ascii'),
                'seconds':SETUP_SECONDS}

    @app.post('/api/auth/mfa/confirm')
    def confirm_mfa(request: Request,payload: Verify):
        user,device=personal(request)
        auth=store()
        uid=user['id']
        auth.limit('enroll:'+uid,'enroll:'+uid)
        with auth.database() as db:
            require_active(db,user,device)
            row=db.execute('SELECT secret FROM factor_setups WHERE user_id=? AND device_id=? AND expires>?',
                           (uid,device,time.time())).fetchone()
            if not row:
                raise HTTPException(400,'Inicia una nueva configuración para esta sesión.')
            matched=valid_step(decode_secret(auth,row['secret'],uid),payload.code,-1)
            if matched is None:
                bad_code()
            db.execute('INSERT INTO factors VALUES(?,?,?,?)',(uid,row['secret'],matched,time.time()))
            db.execute('DELETE FROM factor_setups WHERE user_id=?',(uid,))
            codes=issue_recovery(db,uid)
            revoke_others(db,uid,device)
            event(db,uid,'mfa_enabled')
        return {'codes':codes}

    @app.post('/api/auth/mfa/recovery')
    def new_codes(request: Request,payload: Proof):
        auth,user,device=reauthenticate(request,payload)
        uid=user['id']
        with auth.database() as db:
            require_active(db,user,device)
            if not db.execute('SELECT 1 FROM factors WHERE user_id=?',(uid,)).fetchone():
                raise HTTPException(400,'Primero activa la verificación en dos pasos.')
            require_factor(auth,db,uid,payload.code)
            codes=issue_recovery(db,uid)
            event(db,uid,'codes_renewed')
        return {'codes':codes}

    @app.post('/api/auth/mfa/disable')
    def disable_mfa(request: Request,payload: Proof):
        auth,user,device=reauthenticate(request,payload)
        uid=user['id']
        with auth.database() as db:
            require_active(db,user,device)
            require_factor(auth,db,uid,payload.code)
            for table in ('factors','factor_setups','recovery'):
                db.execute(f'DELETE FROM {table} WHERE user_id=?',(uid,))
            revoke_others(db,uid,device)
            event(db,uid,'mfa_disabled')
        return {'ok':True}

    @app.post('/api/auth/password')
    def change_password(request: Request,payload: NewPassword):
        auth,user,device=reauthenticate(request,payload)
        if payload.password==payload.new_password:
            raise HTTPException(400,'Elige una contraseña diferente.')
        uid=user['id']
        salt=secrets.token_bytes(16)
        hashed=password_hash(payload.new_password,salt)
        with auth.database() as db:
            require_active(db,user,device)
            require_factor(auth,db,uid,payload.code)
            db.execute('UPDATE users SET salt=?,password_hash=? WHERE id=?',(salt,hashed,uid))
            db.execute('DELETE FROM factor_setups WHERE user_id=?',(uid,))
            revoke_others(db,uid,device)
            event(db,uid,'password_changed')
        return {'ok':True}

    @app.post('/api/auth/delete')
    def delete_account(request: Request,payload: Proof):
        auth,user,device=reauthenticate(request,payload)
        uid=user['id']
        with auth.database() as db:
            require_active(db,user,device)
            require_factor(auth,db,uid,payload.code)
            db.execute('DELETE FROM sessions WHERE user_id=?',(uid,))
            db.execute("DELETE FROM users WHERE id=? AND kind='personal'",(uid,))
        response=JSONResponse({'ok':True})
        response.delete_cookie(cookie_name(),path='/',httponly=True,samesite='lax',secure=request.url.scheme=='https')
        return response

