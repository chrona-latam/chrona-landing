"""Manual offline copy for an isolated beta. This module is not an API endpoint.

The destination must be new and kept on a private volume. It never includes
a TOTP master key. Device tokens, pending registrations and recovery codes
must not be resurrected from an earlier state of the account.
"""
import argparse
from contextlib import closing
import os
from pathlib import Path
import sqlite3


def copy_accounts(source: Path, target: Path):
    source=source.resolve(strict=True)
    target=target.absolute()
    if not source.is_file() or not target.parent.is_dir():
        raise ValueError("Revisa la ruta de origen y el directorio de destino.")
    if os.name!='nt' and target.parent.stat().st_mode & 0o077:
        raise ValueError("Usa un directorio privado con permiso 700.")
    fd=os.open(target,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    os.close(fd)
    try:
        with closing(sqlite3.connect(source.as_uri()+"?mode=ro",uri=True)) as original, \
             closing(sqlite3.connect(target)) as clone:
            original.backup(clone)
            clone.execute("PRAGMA foreign_keys=ON")
            clone.execute("PRAGMA secure_delete=ON")
            with clone:
                clone.execute("DELETE FROM sessions")
                clone.execute("DELETE FROM devices")
                clone.execute("DELETE FROM factor_setups")
                clone.execute("DELETE FROM attempts")
                clone.execute("DELETE FROM recovery")
            clone.execute("VACUUM")
            if clone.execute("PRAGMA quick_check").fetchall()!=[('ok',)]:
                raise ValueError("No se pudo comprobar la integridad de la copia.")
            if clone.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("Hay referencias incompletas en la copia.")
    except BaseException:
        target.unlink(missing_ok=True)
        raise


if __name__=="__main__":
    parser=argparse.ArgumentParser(description="Copia local de cuentas de prueba sin sesiones ni códigos de recuperación.")
    parser.add_argument("source",type=Path)
    parser.add_argument("target",type=Path)
    args=parser.parse_args()
    copy_accounts(args.source,args.target)
    print("Copia verificada. No está cifrada como archivo. La clave del segundo factor se custodia por separado.")
