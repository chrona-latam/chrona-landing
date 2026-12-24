"""No-regresión (regla 5 de la corrida «ingesta»): `server.analyze` de los 9 perfiles de demostración.

Compara la salida COMPLETA de `server.analyze(perfil)` (JSON canónico, `sort_keys`) con la referencia
`fixtures/no_regresion_demo.json`, tomada en la Ola 0 con el código de `plataforma-ens`. La salida es
determinista (se comprobó en dos procesos con PYTHONHASHSEED distintos). Solo se separan los nuevos
identificadores analysis_versions, probados independientemente. Este test nunca regenera la referencia.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
REFERENCIA = ROOT / "platform" / "tests" / "fixtures" / "no_regresion_demo.json"
PERFILES = ROOT / "platform" / "demo_profiles" / "profiles.json"
sys.path.insert(0, str(ROOT / "platform" / "backend"))

import server  # noqa: E402


def _canonico(valor) -> str:
    return json.dumps(valor, ensure_ascii=False, sort_keys=True)


def _diferencias(actual, esperado, ruta="$", limite=20) -> list[str]:
    salida: list[str] = []
    if isinstance(actual, dict) and isinstance(esperado, dict):
        for clave in sorted(set(actual) | set(esperado)):
            if clave not in actual:
                salida.append(f"{ruta}.{clave}: falta en la salida actual")
            elif clave not in esperado:
                salida.append(f"{ruta}.{clave}: clave nueva {_canonico(actual[clave])[:80]}")
            else:
                salida += _diferencias(actual[clave], esperado[clave], f"{ruta}.{clave}", limite)
    elif isinstance(actual, list) and isinstance(esperado, list) and len(actual) == len(esperado):
        for indice, (a, e) in enumerate(zip(actual, esperado)):
            salida += _diferencias(a, e, f"{ruta}[{indice}]", limite)
    elif _canonico(actual) != _canonico(esperado):
        salida.append(f"{ruta}: {_canonico(esperado)[:80]} → {_canonico(actual)[:80]}")
    return salida[:limite]


def test_no_regresion_analyze_perfiles_demo():
    referencia = json.loads(REFERENCIA.read_text(encoding="utf-8"))
    assert referencia["formato"] == "no-regresion-demo-v1"
    perfiles = json.loads(PERFILES.read_text(encoding="utf-8"))
    assert len(perfiles) == 9
    assert sorted(p["id"] for p in perfiles) == sorted(referencia["salidas"])

    distintos = {}
    for perfil in perfiles:
        # Ida y vuelta por JSON: la salida se compara tal como la serializa la API.
        actual = json.loads(_canonico(server.analyze(perfil)))
        assert actual.pop("analysis_versions") == server.ANALYSIS_VERSIONS
        esperado = referencia["salidas"][perfil["id"]]
        if _canonico(actual) != _canonico(esperado):
            distintos[perfil["id"]] = _diferencias(actual, esperado)
    assert not distintos, "server.analyze cambió respecto de la referencia:\n" + "\n".join(
        f"  {pid}:\n" + "\n".join(f"    {d}" for d in difs) for pid, difs in distintos.items()
    )
