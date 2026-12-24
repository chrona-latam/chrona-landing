"""Account isolation and lifecycle on temporary databases with fabricated users."""
import time
import pytest
import pyotp
from fastapi.testclient import TestClient
import server
from auth import AuthStore
from account_controls import IDLE_SECONDS

SECRET='ejemplo local de cuenta ficticia 000'
EMAIL='control@example.test'


@pytest.fixture
def workspace(tmp_path,monkeypatch):
    monkeypatch.setattr(server,'AUTH_STORE',AuthStore(tmp_path/'auth.sqlite3'))
    monkeypatch.setattr(server,'EXAMPLE_DEMO',False)
    monkeypatch.setenv('CHRONA_FACTOR_KEY',str(tmp_path/'private'/'factor.key'))
    c=TestClient(server.app,base_url='https://testserver')
    reply=access(c,'register',name='Cuenta de prueba')
    assert reply.status_code==200
    yield c
    c.close()


def access(client, action, **params):
    return client.post('/api/auth/'+action,json={'email':EMAIL,'password':SECRET,**params},
                       headers={'X-Chrona-Request':'1','Origin':'https://testserver'})


def protected(client, action, **params):
    token=client.get('/api/auth/me').json()['csrfToken']
    return client.post('/api/auth/'+action,json=params,headers={'X-CSRF-Token':token,'Origin':'https://testserver'})


def extra_client():
    return TestClient(server.app,base_url='https://testserver')


def security(client):
    res=client.get('/api/auth/security')
    assert res.status_code==200
    return res.json()


def enable(client):
    begin=protected(client,'mfa/start',password=SECRET)
    assert begin.status_code==200
    payload=begin.json()
    assert payload['qr'].startswith('data:image/png;base64,')
    otp=pyotp.TOTP(payload['key']).now()
    assert not security(client)['mfa']
    reply=protected(client,'mfa/confirm',code=otp)
    assert reply.status_code==200
    codes=reply.json()['codes']
    assert len(set(codes))==8
    return payload['key'],otp,codes


def test_session_list_and_revocation(workspace):
    c=workspace
    with extra_client() as second,extra_client() as separate:
        access(second,'login')
        access(separate,'register',email='another@example.test',name='Cuenta aparte')
        devices=security(c)['devices']
        assert len(devices)==2
        assert sum(x['current'] for x in devices)==1
        assert len(security(separate)['devices'])==1
        other=next(x['id'] for x in devices if not x['current'])
        assert protected(c,'device/revoke',device=other).status_code==200
        assert not second.get('/api/auth/me').json()['authenticated']
        assert separate.get('/api/auth/me').json()['authenticated']
        assert [e['action'] for e in security(c)['events']][0]=='revoked'


def test_activation_retires_other_sessions_and_one_time_recovery(workspace):
    c=workspace
    with extra_client() as second:
        assert access(second,'login').status_code==200
        secret,otp,codes=enable(c)
        assert not second.get('/api/auth/me').json()['authenticated']
        challenge=access(second,'login')
        assert challenge.status_code==401 and challenge.json()['needsCode']
        assert access(second,'login',code=otp).status_code==400
        assert access(second,'login',code=codes[0]).status_code==200
        assert security(c)['remaining']==7
        with extra_client() as third:
            assert access(third,'login',code=codes[0]).status_code==400
            assert not third.get('/api/auth/me').json()['authenticated']
            assert access(third,'login',code=codes[1]).status_code==200
        with server.AUTH_STORE.database() as db:
            encrypted=db.execute('SELECT secret FROM factors').fetchone()[0]
            assert secret.encode() not in encrypted
            for row in db.execute('SELECT * FROM recovery'):
                assert all(code not in str(tuple(row)) for code in codes)
        assert protected(c,'device/revoke',device='others').status_code==200
        assert len(security(c)['devices'])==1
        assert protected(c,'mfa/recovery',password=SECRET,code=codes[2]).status_code==200
        assert security(c)['remaining']==8


def test_setup_is_session_bound_and_expires(workspace):
    c=workspace
    secret=protected(c,'mfa/start',password=SECRET).json()['key']
    with extra_client() as second:
        access(second,'login')
        assert protected(second,'mfa/confirm',code=pyotp.TOTP(secret).now()).status_code==400
    with server.AUTH_STORE.database() as db:
        db.execute('UPDATE factor_setups SET expires=0')
    assert protected(c,'mfa/confirm',code=pyotp.TOTP(secret).now()).status_code==400
    assert not security(c)['mfa']


def test_new_code_and_account_deletion(workspace):
    c=workspace
    secret,_,codes=enable(c)
    with server.AUTH_STORE.database() as db:
        db.execute('UPDATE factors SET last_step=last_step-1')
    with extra_client() as second:
        assert access(second,'login',code=pyotp.TOTP(secret).now()).status_code==200
        assert protected(c,'delete',password=SECRET).status_code==400
        assert protected(c,'delete',password=SECRET,code=codes[0]).status_code==200
        assert not second.get('/api/auth/me').json()['authenticated']
    with server.AUTH_STORE.database() as db:
        for name in ['sessions','users','devices','factors','factor_setups','recovery','account_events']:
            assert db.execute(f'SELECT COUNT(*) FROM {name}').fetchone()[0]==0


def test_password_change_and_idle_expiry(workspace):
    c=workspace
    with extra_client() as second:
        access(second,'login')
        assert protected(c,'password',password=SECRET,new_password=SECRET+' nuevo').status_code==200
        assert not second.get('/api/auth/me').json()['authenticated']
        assert access(second,'login',password=SECRET+' nuevo').status_code==200
        assert protected(c,'activity').status_code==200
        with server.AUTH_STORE.database() as db:
            db.execute('UPDATE devices SET seen=?',(time.time()-IDLE_SECONDS-1,))
        assert not c.get('/api/auth/me').json()['authenticated']
        assert c.get('/api/auth/security').status_code==401


def test_privacy_headers_and_csrf(workspace):
    c=workspace
    r=c.get('/app/')
    assert r.status_code==200
    assert r.headers['referrer-policy']=='no-referrer'
    assert r.headers['x-content-type-options']=='nosniff'
    assert "frame-ancestors 'none'" in r.headers['content-security-policy']
    assert "script-src 'self'" in r.headers['content-security-policy']
    assert 'no-store' in c.get('/api/auth/security').headers['cache-control']
    assert c.post('/api/auth/delete',json={'password':SECRET}).status_code==403
    assert c.get('/api/auth/me').json()['authenticated']



def test_fresh_restore_never_revives_an_old_session(workspace,tmp_path,monkeypatch):
    from account_snapshot import copy_accounts
    from account_controls import decode_secret
    import os
    original=server.AUTH_STORE
    secret,_,codes=enable(workspace)
    out=tmp_path/'verified.sqlite3'
    copy_accounts(original.path,out)
    with pytest.raises(FileExistsError):
        copy_accounts(original.path,out)
    if os.name!='nt':
        assert out.stat().st_mode & 0o077==0
    assert security(workspace)['remaining']==8
    restored=AuthStore(tmp_path/'restored.sqlite3')
    copy_accounts(out,restored.path)
    with restored.database() as db:
        assert db.execute("PRAGMA quick_check").fetchone()[0]=='ok'
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        for table in ('devices','sessions','recovery','factor_setups','attempts'):
            assert db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0]==0
        identity,seed=db.execute('SELECT user_id,secret FROM factors').fetchone()
        assert decode_secret(restored,seed,identity)==secret
    monkeypatch.setattr(server,'AUTH_STORE',restored)
    assert not workspace.get('/api/auth/me').json()['authenticated']
    assert access(workspace,'login',code=codes[1]).status_code==400
    next_code=pyotp.TOTP(secret).at(int(time.time())+30)
    assert access(workspace,'login',code=next_code).status_code==200
    assert security(workspace)['remaining']==0

