"""Golden set de la ingesta PDF (contrato A, `ingesta-metricas-v1`).

Llama a `pdf_parser.parse_pdf_bytes` directamente (sin servidor) sobre los PDFs sintéticos de
`fixtures/pdf/` (01-08, fijos desde la Ola 1) y `fixtures/pdf_golden2/` (09-10 y la verdad adicional de 01-08:
rango impreso por el laboratorio y fechas; preparación de la ronda 4, decisión del usuario del 2026-10-07), y
compara con sus `esperados.json`. Entiende la salida antigua (`biomarkers` + `unit_errors`) y la v2 (contrato B,
lista `fields`).

- Un valor incorrecto (contrato A) hace FALLAR el test, con key, valor, verdad y motivo. Si la salida trae número
  original y value, los dos deben coincidir con la verdad: no basta uno. También es incorrecto un rango del
  laboratorio, una bandera, una edad, un sexo o una fecha (toma, nacimiento) distintos de lo impreso (el rango y la
  bandera también en los adicionales), y un número que forma parte de la etiqueta o de la unidad tomado como valor.
- Recall bajo, edad/sexo/fechas/rangos no detectados, adicionales informados solo por nombre o la falta de aviso
  en 06 son `xfail` (no estricto); las puertas exigen lo que corresponde a cada ola.
- Si existe `CHRONA_GOLDEN_REPORT`, el informe se escribe en esa ruta (nunca dentro del repo).

También se ejecuta como script: `python platform/tests/test_pdf_ingesta_golden.py --salida RUTA`.
"""
from __future__ import annotations

import argparse
import functools
import json
import math
import os
import re
import sys
import unicodedata
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "platform" / "tests" / "fixtures" / "pdf"
FIXTURES2 = ROOT / "platform" / "tests" / "fixtures" / "pdf_golden2"
ESPERADOS_PATH = FIXTURES / "esperados.json"
ESPERADOS2_PATH = FIXTURES2 / "esperados.json"
BASELINE_PATH = FIXTURES / "baseline_report.json"
BASELINE2_PATH = FIXTURES2 / "baseline_report.json"
sys.path.insert(0, str(ROOT / "platform" / "backend"))

from pdf_parser import parse_pdf_bytes  # noqa: E402


FORMATO = "ingesta-metricas-v1"
MENSAJE_SIN_TEXTO = (
    "Este PDF parece una foto o un escaneo. Pide el PDF digital a tu laboratorio "
    "o ingresa los valores a mano."
)
TOTALES = ("esperados", "capturados", "utilizables", "incorrectos", "bloqueos_unidad")

# Valores incorrectos que el parser de `plataforma-ens` YA produce (línea base registrada en la Ola 0 y, para 09-10,
# en la preparación de la ronda 4; decisiones del usuario del 2026-10-06 y 2026-10-07). No son aceptables: la Puerta 2
# exige 0 incorrectos en el golden y en la reserva. Hasta entonces se marcan xfail (no estricto) UNO POR UNO; cualquier
# otro incorrecto, o uno de estos con otro motivo de fondo, hace FALLAR el test. Se juzgan por (fixture, key).
INCORRECTOS_REGISTRADOS = {
    ("08_colisiones", "creatinine"): "«Creatinina en orina 95 mg/dL» tomada como creatinina sérica (status ok)",
    ("08_colisiones", "sodium"): "«Sodio urinario 80 mEq/L» asignado a sodium (retenido por unidad, pero mal asignado)",
    ("09_formato_unidad_primero", "free_t4"): "incorrecto conocido de producción: «Tiroxina Libre (FT4) ng/dL 1.21» "
                                              "→ free_t4 = 4.0 (el 4 de «FT4» tomado como resultado)",
    ("10_numeros_en_etiqueta", "free_t4"): "«T4 libre (FT4) ng/dL 1.21» → free_t4 = 4.0 (el 4 de «FT4»)",
    ("10_numeros_en_etiqueta", "vitamin_d_25oh"): "«Vitamina D 25-OH ng/mL 27.3» → vitamin_d_25oh = 25 (el 25 de «25-OH»)",
    ("10_numeros_en_etiqueta", "hba1c"): "«Hemoglobina glicosilada A1c % 5.4» → hba1c = 1.0 (el 1 de «A1c»)",
    ("10_numeros_en_etiqueta", "hemoglobin"): "«Hemoglobina glicosilada A1c % 5.4» → hemoglobin = 1.0 retenido por "
                                              "unidad (analito espurio: no hay hemoglobina en el informe)",
}

# Adicionales (marcadores fuera de las 36 keys) que el parser actual informa SOLO POR NOMBRE, sin leer su valor
# (línea base de la preparación de la ronda 4). Requisito del usuario del 2026-10-07: un adicional solo cuenta como
# detectado si se leyó su valor. xfail uno por uno; la Puerta 2 exige 0.
ADICIONALES_SOLO_NOMBRE_REGISTRADOS = {
    ("08_colisiones", "vldl"), ("08_colisiones", "direct_bilirubin"),
    ("09_formato_unidad_primero", "ldh"), ("09_formato_unidad_primero", "total_proteins"),
    ("09_formato_unidad_primero", "direct_bilirubin"), ("09_formato_unidad_primero", "inr"),
    ("09_formato_unidad_primero", "vldl"), ("10_numeros_en_etiqueta", "vitamin_b12"),
}

# Verdad de los adicionales de 01-08 sacada de sus analitos sin key (esperados.json de fixtures/pdf/ es fijo).
ADICIONAL_DE_ANALITO_SIN_KEY = {"vldl_chol": "vldl", "direct_bilirubin": "direct_bilirubin"}

# Un número que forma parte de la etiqueta o de la unidad nunca es un valor (decisión del usuario del 2026-10-07).
# Cada caso: (fixture, key que no debe recibir ese número, qué número de la etiqueta o unidad se juzga).
CASOS_NUMERO_EN_ETIQUETA = [
    ("09_formato_unidad_primero", "free_t4", "«Tiroxina Libre (FT4) ng/dL 1.21»: el 4 de FT4 no es el resultado"),
    ("10_numeros_en_etiqueta", "free_t4", "«T4 libre (FT4) ng/dL 1.21»: el 4 de T4/FT4 no es el resultado"),
    ("10_numeros_en_etiqueta", "vitamin_d_25oh", "«Vitamina D 25-OH ng/mL 27.3»: el 25 no es el resultado"),
    ("10_numeros_en_etiqueta", "hba1c", "«Hemoglobina glicosilada A1c % 5.4»: el 1 de A1c no es el resultado"),
    ("10_numeros_en_etiqueta", "hemoglobin", "«Hemoglobina glicosilada A1c»: no es hemoglobin (y el 1 no es un valor)"),
    ("10_numeros_en_etiqueta", "adicional:vitamin_b12", "«Vitamina B12 pg/mL 450»: el 12 de B12 no es el valor"),
    ("10_numeros_en_etiqueta", "rbc", "«x 10^6/µL»: el 10 y el 6 de la unidad no son el resultado"),
    ("10_numeros_en_etiqueta", "platelets", "«10^3/µL»: el 10 y el 3 de la unidad no son el resultado"),
    ("10_numeros_en_etiqueta", "wbc", "«7.4 x 10^3/µL»: el 10 y el 3 de la unidad no son otro resultado"),
    ("09_formato_unidad_primero", "rbc", "«Eritrocitos x 10^6/µL 5.12»: el 10 de la unidad no es el resultado"),
    ("09_formato_unidad_primero", "platelets", "«Plaquetas x 10^3/µL 250»: el 10 de la unidad no es el resultado"),
    ("09_formato_unidad_primero", "vitamin_d_25oh", "«25-OH-Vitamina D ng/mL 27.3»: el 25 no es el resultado"),
]


@functools.lru_cache(maxsize=1)
def esperados_pdf() -> dict:
    return json.loads(ESPERADOS_PATH.read_text(encoding="utf-8"))


@functools.lru_cache(maxsize=1)
def esperados2() -> dict:
    if not ESPERADOS2_PATH.exists():
        return {"fixtures": {}, "extra": {}}
    return json.loads(ESPERADOS2_PATH.read_text(encoding="utf-8"))


@functools.lru_cache(maxsize=1)
def esperados() -> dict:
    """Vista unida: fixtures de pdf/ (con su «extra» de pdf_golden2/) y de pdf_golden2/, cada uno con su carpeta."""
    fixtures = {}
    for fx, spec in esperados_pdf()["fixtures"].items():
        fixtures[fx] = dict(spec, _dir=str(FIXTURES), extra=esperados2().get("extra", {}).get(fx))
    for fx, spec in esperados2()["fixtures"].items():
        fixtures[fx] = dict(spec, _dir=str(FIXTURES2), extra=None)
    return {"fixtures": fixtures}


def fixture_ids() -> list[str]:
    return sorted(esperados()["fixtures"])


def fixture_ids_pdf() -> list[str]:
    return sorted(esperados_pdf()["fixtures"])


# --------------------------------------------------------------------------- comparación

def _numero(valor) -> float | None:
    if isinstance(valor, bool) or valor is None:
        return None
    if isinstance(valor, (int, float)) and math.isfinite(valor):
        return float(valor)
    return None


def _exacto(a, b) -> bool:
    a, b = _numero(a), _numero(b)
    return a is not None and b is not None and abs(a - b) <= 1e-9


def _aprox(a, b, decimales: int | None) -> bool:
    """≈ con conversión: |a−b| ≤ max(0,01·|b|, media unidad del último decimal de la verdad)."""
    a, b = _numero(a), _numero(b)
    if a is None or b is None:
        return False
    media_unidad = 0.5 * 10 ** -(decimales or 0)
    return abs(a - b) <= max(0.01 * abs(b), media_unidad) + 1e-12


def _aprox_rel(a, b) -> bool:
    """≈ con un factor de conversión: |a−b| ≤ 0,01·|b| (para límites de rango convertidos)."""
    a, b = _numero(a), _numero(b)
    return a is not None and b is not None and abs(a - b) <= 0.01 * abs(b) + 1e-9


def _original_ok(entrada: dict, verdad: dict) -> bool:
    # El número original se compara siempre con lo impreso, sin conversión: igualdad exacta.
    return _exacto(entrada["original_number"], verdad["pdf_value"])


def _value_ok(entrada: dict, verdad: dict) -> bool:
    canonico = verdad["canonical_value"]
    if canonico is None:
        return False
    # «Con conversión» = la verdad canónica difiere del número impreso (cambio de prefijo,
    # notación o factor dado por truth.json); en ese caso aplica la tolerancia.
    if _exacto(canonico, verdad["pdf_value"]):
        return _exacto(entrada["value"], canonico)
    return _aprox(entrada["value"], canonico, verdad["canonical_decimales"])


def _unidad_key(unidad) -> str:
    texto = unicodedata.normalize("NFKC", str(unidad or ""))
    texto = texto.replace("µ", "u").replace("μ", "u")
    return re.sub(r"\s+", "", texto).lower()


def _censura_ok(censura: dict, verdad_censura: dict) -> bool:
    if not isinstance(censura, dict) or censura.get("operador") != verdad_censura["operador"]:
        return False
    unidad = _unidad_key(censura.get("unidad"))
    if unidad == _unidad_key(verdad_censura["unidad"]):
        return _exacto(censura.get("limite"), verdad_censura["limite"])
    if unidad == _unidad_key(verdad_censura.get("unidad_canonica")):
        canonico = verdad_censura.get("limite_canonico")
        decimales = len(repr(canonico).split(".")[1]) if "." in repr(canonico) else 0
        return _aprox(censura.get("limite"), canonico, decimales)
    return False


def _leer_numero_impreso(token: str) -> float:
    """Convención de esperados.json: coma = decimal; punto seguido de exactamente 3 dígitos = separador de miles."""
    token = token.strip()
    if "," in token:
        return float(token.replace(".", "").replace(",", "."))
    if re.fullmatch(r"[1-9]\d{0,2}(\.\d{3})+", token):
        return float(token.replace(".", ""))
    return float(token)


def _numeros_de_texto(texto) -> list[float]:
    return [_leer_numero_impreso(t) for t in re.findall(r"\d+(?:[.,]\d+)*", str(texto or ""))]


def _factor_verdad(verdad: dict) -> float | None:
    """Factor impreso → canónico según la verdad (para aceptar un rango convertido con el mismo factor)."""
    if verdad.get("censored"):
        c = verdad["censored"]
        if _numero(c.get("limite")) and _numero(c.get("limite_canonico")):
            return c["limite_canonico"] / c["limite"]
        return None
    pdf, canonico = _numero(verdad.get("pdf_value")), _numero(verdad.get("canonical_value"))
    if pdf and canonico is not None and not _exacto(pdf, canonico):
        return canonico / pdf
    return None


def _rango_ok(salida: dict, verdad: dict, factor: float | None) -> bool:
    """Un lab_reference de la salida coincide con el rango impreso: mismo tipo, mismos números en el texto y límites
    iguales a los impresos o convertidos con el mismo factor que el valor (decisión 4 del usuario)."""
    if salida.get("tipo") != verdad["tipo"]:
        return False
    impresos = sorted(float(x) for x in (verdad["min"], verdad["max"]) if x is not None)
    if salida.get("texto") is not None and sorted(_numeros_de_texto(salida["texto"])) != impresos:
        return False
    for campo in ("min", "max"):
        dado, impreso = salida.get(campo), verdad[campo]
        if impreso is None:
            if dado is not None:
                return False
            continue
        if dado is None:
            continue
        if not (_exacto(dado, impreso) or (factor is not None and _aprox_rel(dado, impreso * factor))):
            return False
    return True


def _es_rango(valor) -> bool:
    return isinstance(valor, dict) and any(valor.get(k) is not None for k in ("texto", "min", "max"))


def _bandera(valor) -> str | None:
    texto = str(valor).strip() if valor is not None else ""
    return texto.upper() if texto in ("h", "l") else (texto or None)


# --------------------------------------------------------------------------- normalización

def normalizar(salida: dict) -> dict:
    """Lleva la salida (antigua o v2) a una forma común.

    entradas: lista de {key, status, value, original_number, censoring, origen, lab_reference, lab_flag}.
    adicionales: lista de {key, value, original_number, origen, lab_reference, lab_flag} con lo informado fuera de las
    36 keys.
    """
    entradas: list[dict] = []
    unit_errors = set(salida.get("unit_errors") or {})
    conflictos = list(salida.get("conflicted_fields") or [])
    documento = salida.get("document") if isinstance(salida.get("document"), dict) else {}
    es_v2 = salida.get("schema_version") == 2 and isinstance(salida.get("fields"), list)
    adicionales: list[dict] = []

    if es_v2:
        for campo in salida["fields"]:
            entradas.append({
                "key": campo.get("key"),
                "status": campo.get("status"),
                "value": campo.get("value"),
                "original_number": campo.get("original_number"),
                "censoring": campo.get("censoring"),
                "origen": "fields",
                "lab_reference": campo.get("lab_reference"),
                "lab_flag": campo.get("lab_flag", campo.get("flag")),
            })
            if campo.get("status") == "requiere_revision":
                unit_errors.add(campo.get("key"))
        # Lo que entra a cálculos (compatibilidad) también se juzga: solo admite valores ok.
        for bloque in ("biomarkers", "supplementary_biomarkers"):
            for key, valor in (salida.get(bloque) or {}).items():
                entradas.append({
                    "key": key, "status": "ok", "value": valor, "original_number": None,
                    "censoring": None, "origen": bloque, "lab_reference": None, "lab_flag": None,
                })
        for campo in salida.get("additional_fields") or []:
            adicionales.append({"key": campo.get("key"), "value": campo.get("value"),
                                "original_number": campo.get("original_number"), "origen": "additional_fields",
                                "lab_reference": campo.get("lab_reference"),
                                "lab_flag": campo.get("lab_flag", campo.get("flag"))})
    else:
        # El formato antiguo trae un solo número por key: retenido por unidad es el impreso (número original); si no,
        # es el que entra a cálculos (value). No hay un segundo número que comparar.
        for bloque in ("biomarkers", "supplementary_biomarkers"):
            for key, valor in (salida.get(bloque) or {}).items():
                bloqueado = key in unit_errors
                entradas.append({
                    "key": key,
                    "status": "requiere_revision" if bloqueado else "ok",
                    "value": None if bloqueado else valor,
                    "original_number": valor if bloqueado else None,
                    "censoring": None,
                    "origen": bloque,
                    "lab_reference": None,
                    "lab_flag": None,
                })
    # `unsupported_detected` (compatibilidad): un nombre sin su valor no cuenta como detectado.
    con_numero = {a["key"] for a in adicionales if _numero(a["value"]) is not None or _numero(a["original_number"]) is not None}
    for key in salida.get("unsupported_detected") or []:
        if key not in con_numero:
            adicionales.append({"key": key, "value": None, "original_number": None, "origen": "unsupported_detected",
                                "lab_reference": None, "lab_flag": None})

    text_layer = documento.get("text_layer") if "text_layer" in documento else salida.get("text_layer")
    aviso = (
        documento.get("text_layer_reason") == "pdf_sin_texto"
        or (documento.get("text_layer") is False and documento.get("message") == MENSAJE_SIN_TEXTO)
    )
    return {
        "es_v2": es_v2,
        "entradas": entradas,
        "adicionales": adicionales,
        "unit_errors": sorted(k for k in unit_errors if k),
        "conflictos": conflictos,
        "age": documento["age"] if "age" in documento else salida.get("age"),
        "sex": documento["sex"] if "sex" in documento else salida.get("sex"),
        "fecha_toma": documento["fecha_toma"] if "fecha_toma" in documento else salida.get("fecha_toma"),
        "fecha_nacimiento": (documento["fecha_nacimiento"] if "fecha_nacimiento" in documento
                             else salida.get("fecha_nacimiento")),
        "text_layer": text_layer if isinstance(text_layer, bool) else None,
        "aviso_sin_texto": bool(aviso),
    }


# --------------------------------------------------------------------------- métricas

def _fmt(valor) -> str:
    return "null" if valor is None else repr(valor)


def _numeros_malos(entrada: dict, verdad: dict) -> list[str]:
    """Cada número presente que no coincide con la verdad: el original con lo impreso (exacto), el value con el
    canónico. Si vienen los dos, los dos deben coincidir: no basta uno (REVISION_CODEX B2)."""
    malos = []
    if entrada["original_number"] is not None and not _original_ok(entrada, verdad):
        malos.append(f"número original {_fmt(entrada['original_number'])} ≠ impreso {verdad['pdf_value']} "
                     f"{verdad['pdf_unit']}")
    if entrada["value"] is not None and not _value_ok(entrada, verdad):
        malos.append(f"value {_fmt(entrada['value'])} ≠ canónico {_fmt(verdad['canonical_value'])} "
                     f"{verdad['canonical_unit']} (impreso {verdad['pdf_value']} {verdad['pdf_unit']})")
    return malos


def _verdad_extra(spec: dict) -> dict | None:
    """Rangos impresos y fechas de 01-08 (pdf_golden2/esperados.json, «extra»), siguiendo `contenido_de` (06 → 01)."""
    extra = spec.get("extra")
    if extra and extra.get("contenido_de"):
        extra = esperados()["fixtures"][extra["contenido_de"]].get("extra")
    return extra


def _rango_verdad(spec: dict, extra: dict | None, analito: dict):
    """dict = rango impreso; None = la fila no trae rango; "desconocido" = no hay verdad para juzgarlo."""
    if "lab_reference" in analito:
        return analito["lab_reference"]
    if extra and analito["truth_key"] in (extra.get("rangos") or {}):
        return extra["rangos"][analito["truth_key"]]
    return "desconocido"


def _verdad_adicionales(spec: dict, analitos: list[dict]) -> dict[str, dict]:
    if "adicionales" in spec:
        return {a["key"]: a for a in spec["adicionales"]}
    return {ADICIONAL_DE_ANALITO_SIN_KEY[a["truth_key"]]: a for a in analitos
            if a["key"] is None and a["truth_key"] in ADICIONAL_DE_ANALITO_SIN_KEY}


def evaluar_fixture(fixture_id: str, salida: dict) -> dict:
    spec = esperados()["fixtures"][fixture_id]
    norm = normalizar(salida)
    analitos = spec["analitos"]
    # 06 tiene el mismo contenido que 01: un valor extraído se juzga contra la verdad de 01.
    contenido = esperados()["fixtures"][spec["contenido_de"]] if spec.get("contenido_de") else spec
    verdad_contenido = contenido["analitos"]
    verdad_por_key = {a["key"]: a for a in verdad_contenido if a["key"]}
    extra = _verdad_extra(spec)
    # Para capturar cuenta la lista `fields` (v2) o los bloques antiguos; la copia de
    # compatibilidad de la v2 solo se juzga por incorrectos.
    por_key: dict[str, list[dict]] = {}
    for entrada in norm["entradas"]:
        if not norm["es_v2"] or entrada["origen"] == "fields":
            por_key.setdefault(entrada["key"], []).append(entrada)

    incorrectos: list[dict] = []

    def marcar(key, motivo):
        incorrectos.append({"key": key, "motivo": motivo})

    for entrada in norm["entradas"]:
        key = entrada["key"]
        verdad = verdad_por_key.get(key)
        tiene_numero = entrada["value"] is not None or entrada["original_number"] is not None
        donde = f"[{entrada['origen']}, status={entrada['status']}]"
        if verdad is None:
            if tiene_numero or entrada["censoring"]:
                marcar(key, f"analito espurio o mal asignado: {key} no está en la verdad del fixture "
                            f"(value={_fmt(entrada['value'])}, original={_fmt(entrada['original_number'])}) {donde}")
            continue
        if verdad["censored"]:
            if entrada["censoring"]:
                if not _censura_ok(entrada["censoring"], verdad["censored"]):
                    marcar(key, f"censurado distinto: salida {entrada['censoring']!r}, verdad "
                                f"{verdad['censored']['operador']} {verdad['censored']['limite']} "
                                f"{verdad['censored']['unidad']} {donde}")
            elif tiene_numero:
                marcar(key, f"censurado convertido en número exacto: value={_fmt(entrada['value'])}, "
                            f"original={_fmt(entrada['original_number'])}; verdad "
                            f"{verdad['censored']['operador']} {verdad['censored']['limite']} "
                            f"{verdad['censored']['unidad']} {donde}")
            continue
        if entrada["censoring"]:
            marcar(key, f"censurado espurio: salida {entrada['censoring']!r}; verdad exacta "
                        f"{verdad['pdf_value']} {verdad['pdf_unit']} {donde}")
            continue
        # Cualquier número presente distinto de la verdad es incorrecto, sea cual sea el status (incluye un value de
        # status ok o method_unconfirmed distinto del canónico).
        malos = _numeros_malos(entrada, verdad)
        if malos:
            marcar(key, f"{'; '.join(malos)} {donde}")

    edad_correcta = None if norm["age"] is None else norm["age"] == spec["age"]
    sexo_correcto = None if norm["sex"] is None else norm["sex"] == spec["sex"]
    if edad_correcta is False:
        marcar("age", f"edad {norm['age']!r} ≠ verdad {spec['age']}")
    if sexo_correcto is False:
        marcar("sex", f"sexo {norm['sex']!r} ≠ verdad {spec['sex']!r}")

    # Fechas (decisiones 1 y 2 del usuario): se juzgan donde hay verdad; una fecha no impresa es incorrecta.
    fuente_fechas = spec if "fecha_toma" in spec else extra
    fechas = {}
    for campo in ("fecha_toma", "fecha_nacimiento"):
        dada = norm[campo]
        if dada is None or not fuente_fechas or campo not in fuente_fechas:
            fechas[campo] = None
            continue
        fechas[campo] = str(dada) == str(fuente_fechas[campo]) if fuente_fechas[campo] is not None else False
        if fechas[campo] is False:
            marcar(campo, f"{campo} {dada!r} ≠ impresa {fuente_fechas[campo]!r}")

    capturados, utilizables, faltantes = 0, 0, []
    rango = {"con_verdad": 0, "correctos": 0, "incorrectos": 0, "ausentes": 0, "sin_verdad": 0}
    banderas = {"esperadas": 0, "correctas": 0, "incorrectas": 0, "ausentes": 0}
    for verdad in analitos:
        key = verdad["key"]
        candidatas = [] if key is None or key in norm["conflictos"] else por_key.get(key, [])
        if verdad["censored"]:
            buenas = [e for e in candidatas if _censura_ok(e["censoring"], verdad["censored"])]
            capturado = bool(buenas)
            utilizable = False
        else:
            buenas = [e for e in candidatas if (e["value"] is not None or e["original_number"] is not None)
                      and not _numeros_malos(e, verdad)]
            capturado = bool(buenas)
            utilizable = any(e["status"] == "ok" and _value_ok(e, verdad) for e in buenas)
        capturados += capturado
        utilizables += utilizable
        if not capturado:
            faltantes.append(verdad["key"] or f"({verdad['truth_key']}: sin key)")
            continue
        # Rango impreso por el laboratorio y bandera: se juzgan sobre las entradas que capturaron el analito.
        rv = _rango_verdad(spec, extra, verdad)
        dados = [e["lab_reference"] for e in buenas if _es_rango(e["lab_reference"])]
        if rv == "desconocido":
            rango["sin_verdad"] += len(dados)
        elif rv is None:
            if dados:
                rango["incorrectos"] += 1
                marcar(f"{key}.lab_reference", f"rango asignado a una fila que no trae rango impreso "
                                                f"(p. ej. una tabla de categorías): {dados[0]!r}")
        else:
            rango["con_verdad"] += 1
            malos = [d for d in dados if not _rango_ok(d, rv, _factor_verdad(verdad))]
            if malos:
                rango["incorrectos"] += 1
                marcar(f"{key}.lab_reference", f"rango {malos[0]!r} ≠ impreso {rv['texto']!r} "
                                                f"({rv['tipo']}, min={rv['min']}, max={rv['max']})")
            elif dados:
                rango["correctos"] += 1
            else:
                rango["ausentes"] += 1
        bv = _bandera(verdad.get("flag"))
        dadas = {_bandera(e["lab_flag"]) for e in buenas} - {None}
        banderas["esperadas"] += bv is not None
        if dadas - {bv}:
            banderas["incorrectas"] += 1
            marcar(f"{key}.lab_flag", f"bandera {sorted(dadas)} ≠ impresa {bv!r}")
        elif bv is not None:
            banderas["correctas" if dadas else "ausentes"] += 1

    # Adicionales: solo cuentan como detectados con su valor. No se convierten: si traen número original y value, los
    # dos deben ser el impreso (no basta uno). Su rango y su bandera se juzgan como los de las 36 keys, también si
    # viene solo el nombre: mostrarían un dato que el informe no imprime (REVISION_CODEX B2).
    verdad_adic = _verdad_adicionales(contenido, verdad_contenido)
    adic = {"esperados": len(verdad_adic), "con_valor": 0, "correctos": 0, "solo_nombre": 0, "sin_verdad": 0,
            "solo_nombre_keys": []}
    for a in norm["adicionales"]:
        verdad = verdad_adic.get(a["key"])
        presentes = [(campo, a[campo]) for campo in ("original_number", "value") if a[campo] is not None]
        con_valor = any(_numero(n) is not None for _, n in presentes)
        if con_valor:
            adic["con_valor"] += 1
            adic["sin_verdad"] += verdad is None
        else:
            adic["solo_nombre"] += 1
            adic["solo_nombre_keys"].append(a["key"])
        if verdad is None:
            continue
        nombre = f"adicional:{a['key']}"
        if con_valor:
            malos = [f"{'número original' if campo == 'original_number' else 'value'} {_fmt(n)}"
                     for campo, n in presentes if not _exacto(n, verdad["pdf_value"])]
            if malos:
                marcar(nombre, f"adicional {a['key']}: {' y '.join(malos)} ≠ impreso {verdad['pdf_value']} "
                               f"{verdad.get('pdf_unit') or ''} [{a['origen']}]")
                continue
            adic["correctos"] += 1
        rv = _rango_verdad(spec, extra, verdad)
        if _es_rango(a["lab_reference"]) and rv != "desconocido":
            if rv is None:
                marcar(f"{nombre}.lab_reference", f"rango asignado a un adicional cuya fila no trae rango impreso: "
                                                  f"{a['lab_reference']!r}")
            elif not _rango_ok(a["lab_reference"], rv, None):
                marcar(f"{nombre}.lab_reference", f"rango {a['lab_reference']!r} ≠ impreso {rv['texto']!r} "
                                                  f"({rv['tipo']}, min={rv['min']}, max={rv['max']})")
        bv, dada = _bandera(verdad.get("flag")), _bandera(a["lab_flag"])
        if dada is not None and dada != bv:
            marcar(f"{nombre}.lab_flag", f"bandera {dada!r} ≠ impresa {bv!r}")
    adic["solo_nombre_keys"] = sorted(set(adic["solo_nombre_keys"]))

    censurados = {}
    for entrada in norm["entradas"]:
        if entrada["censoring"] and entrada["origen"] == "fields":
            c = entrada["censoring"]
            censurados[entrada["key"]] = {"operador": c.get("operador"), "limite": c.get("limite"),
                                          "unidad": c.get("unidad")}

    metricas = {
        "esperados": len(analitos),
        "capturados": capturados,
        "utilizables": utilizables,
        "incorrectos": len(incorrectos),
        "bloqueos_unidad": len(norm["unit_errors"]),
        "edad_correcta": edad_correcta,
        "sexo_correcto": sexo_correcto,
        "fecha_toma_correcta": fechas["fecha_toma"],
        "fecha_nacimiento_correcta": fechas["fecha_nacimiento"],
        "rango_lab": rango,
        "banderas": banderas,
        "adicionales": adic,
        "text_layer": norm["text_layer"],
        "aviso_sin_texto": norm["aviso_sin_texto"],
        "unit_errors": norm["unit_errors"],
        "censurados": censurados,
        "conflictos": norm["conflictos"],
        "detalle_incorrectos": incorrectos,
    }
    return {"metricas": metricas, "faltantes": faltantes, "edad": norm["age"], "sexo": norm["sex"],
            "fecha_toma": norm["fecha_toma"], "fecha_nacimiento": norm["fecha_nacimiento"]}


@functools.lru_cache(maxsize=None)
def _salida(fixture_id: str) -> str:
    spec = esperados()["fixtures"][fixture_id]
    pdf = Path(spec["_dir"]) / spec["pdf"]
    return json.dumps(parse_pdf_bytes(pdf.read_bytes()), ensure_ascii=False)


def evaluar(fixture_id: str) -> dict:
    return evaluar_fixture(fixture_id, json.loads(_salida(fixture_id)))


def informe() -> dict:
    fixtures = {fx: evaluar(fx)["metricas"] for fx in fixture_ids()}
    totales = {campo: sum(m[campo] for m in fixtures.values()) for campo in TOTALES}
    return {"formato": FORMATO, "fixtures": fixtures, "totales": totales}


def _dentro_del_repo(ruta: Path) -> bool:
    try:
        ruta.resolve().relative_to(ROOT.resolve())
        return True
    except ValueError:
        return False


def escribir_informe(ruta: Path, permitir_repo: bool = False) -> dict:
    if _dentro_del_repo(ruta) and not permitir_repo:
        raise ValueError(f"el informe golden no se escribe dentro del repo: {ruta}")
    datos = informe()
    if ruta.resolve() == BASELINE_PATH.resolve():  # la línea base de la Ola 0 cubre solo fixtures/pdf/
        datos = {"formato": FORMATO, "fixtures": {fx: datos["fixtures"][fx] for fx in fixture_ids_pdf()}}
        datos["totales"] = {c: sum(m[c] for m in datos["fixtures"].values()) for c in TOTALES}
    ruta.write_text(json.dumps(datos, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    return datos


# --------------------------------------------------------------------------- tests

def test_esperados_cubren_truth_json():
    truth = json.loads((FIXTURES / "truth.json").read_text(encoding="utf-8"))
    spec = esperados_pdf()["fixtures"]
    assert set(spec) == set(truth)
    for fx, verdad in truth.items():
        if spec[fx].get("contenido_de"):
            assert spec[fx]["analitos"] == []
            continue
        claves = {a["truth_key"] for a in spec[fx]["analitos"]}
        assert claves == set(verdad) - {"age", "sex"}, fx
        assert (spec[fx]["age"], spec[fx]["sex"]) == (verdad["age"], verdad["sex"]), fx
        for analito in spec[fx]["analitos"]:
            assert (FIXTURES / analito["fuente_pdf"].split(":")[0]).exists()
            if analito["censored"]:
                continue
            original = verdad[analito["truth_key"]]
            # Sin sufijo de unidad en truth.json, el valor está en la unidad impresa.
            assert _exacto(original, analito["pdf_value"]) or _exacto(original, analito["canonical_value"]), (
                fx, analito["truth_key"])


META_TRUTH2 = {"age", "sex", "fecha_toma", "fecha_nacimiento", "rango_laboratorio", "bandera_laboratorio", "adicionales"}


def test_esperados2_cubren_truth2_json():
    truth = json.loads((FIXTURES2 / "truth.json").read_text(encoding="utf-8"))
    spec = esperados2()["fixtures"]
    assert set(spec) == set(truth)
    for fx, verdad in truth.items():
        analitos = spec[fx]["analitos"]
        assert {a["truth_key"] for a in analitos} == set(verdad) - META_TRUTH2, fx
        assert (spec[fx]["age"], spec[fx]["sex"]) == (verdad["age"], verdad["sex"]), fx
        assert (spec[fx]["fecha_toma"], spec[fx]["fecha_nacimiento"]) == (verdad["fecha_toma"], verdad["fecha_nacimiento"])
        for a in analitos:
            assert (FIXTURES2 / a["fuente_pdf"].split(":")[0]).exists()
            assert _exacto(verdad[a["truth_key"]], a["pdf_value"]), (fx, a["truth_key"])
            assert verdad["rango_laboratorio"][a["truth_key"]] == a["lab_reference"], (fx, a["truth_key"])
            assert verdad["bandera_laboratorio"].get(a["truth_key"]) == a["flag"], (fx, a["truth_key"])
        assert verdad["adicionales"] == {a["key"]: a["pdf_value"] for a in spec[fx]["adicionales"]}, fx
    # La verdad adicional de 01-08 cubre todos sus analitos (rango impreso o null) y cita su fuente.
    for fx, extra in esperados2()["extra"].items():
        if extra.get("contenido_de"):
            continue
        assert set(extra["rangos"]) == {a["truth_key"] for a in esperados_pdf()["fixtures"][fx]["analitos"]}, fx
        for r in extra["rangos"].values():
            assert r is None or (r["fuente"] and r["tipo"] in {"intervalo", "menor_a", "mayor_a", "hasta", "desde"})


def test_06_escaneado_no_tiene_capa_de_texto():
    import pdfplumber

    with pdfplumber.open(FIXTURES / "06_escaneado.pdf") as pdf:
        assert all(not (page.extract_text() or "").strip() and not page.chars for page in pdf.pages)
        assert all(page.images for page in pdf.pages)


@pytest.mark.parametrize("fixture_id", fixture_ids())
def test_sin_valores_incorrectos(fixture_id):
    detalle = evaluar(fixture_id)["metricas"]["detalle_incorrectos"]
    nuevos = [d for d in detalle if (fixture_id, d["key"]) not in INCORRECTOS_REGISTRADOS]
    assert not nuevos, f"{fixture_id}: {len(nuevos)} valor(es) incorrecto(s) fuera de la línea base registrada:\n" + "\n".join(
        f"  - {d['key']}: {d['motivo']}" for d in nuevos
    )
    if detalle:
        pytest.xfail(f"{fixture_id}: {len(detalle)} incorrecto(s) de la línea base registrada (la Puerta 2 exige 0): "
                     + "; ".join(INCORRECTOS_REGISTRADOS[(fixture_id, d["key"])] for d in detalle))


@pytest.mark.parametrize("fixture_id,key,caso", CASOS_NUMERO_EN_ETIQUETA,
                         ids=[f"{fx[:2]}-{key}" for fx, key, _ in CASOS_NUMERO_EN_ETIQUETA])
def test_numero_de_la_etiqueta_o_unidad_no_es_valor(fixture_id, key, caso):
    """El caso free_t4 = 4.0 de «(FT4)» (09) es el incorrecto conocido de producción que motivó la regla."""
    malos = [d for d in evaluar(fixture_id)["metricas"]["detalle_incorrectos"] if d["key"] == key]
    if malos and (fixture_id, key) in INCORRECTOS_REGISTRADOS:
        pytest.xfail(f"{caso} · {INCORRECTOS_REGISTRADOS[(fixture_id, key)]} (la Puerta 2 exige 0)")
    assert not malos, f"{caso}: " + "; ".join(d["motivo"] for d in malos)


@pytest.mark.parametrize("fixture_id", fixture_ids())
def test_adicionales_solo_con_valor(fixture_id):
    """Un adicional solo cuenta como detectado si se leyó su valor (requisito del usuario del 2026-10-07)."""
    keys = evaluar(fixture_id)["metricas"]["adicionales"]["solo_nombre_keys"]
    nuevos = [k for k in keys if (fixture_id, k) not in ADICIONALES_SOLO_NOMBRE_REGISTRADOS]
    assert not nuevos, f"{fixture_id}: adicionales informados solo por nombre fuera de la línea base: {nuevos}"
    if keys:
        pytest.xfail(f"{fixture_id}: {len(keys)} adicional(es) solo por nombre en la línea base ({', '.join(keys)}); "
                     "la Puerta 2 exige 0")


@pytest.mark.parametrize("fixture_id", fixture_ids())
def test_recall_capturados(fixture_id):
    resultado = evaluar(fixture_id)
    m = resultado["metricas"]
    if m["capturados"] < m["esperados"]:
        pytest.xfail(f"recall {m['capturados']}/{m['esperados']}; faltan: {', '.join(resultado['faltantes'])}")


@pytest.mark.parametrize("fixture_id", fixture_ids())
def test_utilizables_sin_bloqueo(fixture_id):
    m = evaluar(fixture_id)["metricas"]
    capturables = sum(1 for a in esperados()["fixtures"][fixture_id]["analitos"] if a["capturable"]
                      and not a["censored"])
    if m["utilizables"] < capturables:
        pytest.xfail(f"utilizables {m['utilizables']}/{capturables}; bloqueos por unidad: "
                     f"{', '.join(m['unit_errors']) or 'ninguno'}")


@pytest.mark.parametrize("fixture_id", fixture_ids())
def test_edad_y_sexo(fixture_id):
    spec = esperados()["fixtures"][fixture_id]
    resultado = evaluar(fixture_id)
    m = resultado["metricas"]
    # Detectados pero distintos: FALLA (también cuenta como valor incorrecto).
    assert m["edad_correcta"] is not False, f"edad {resultado['edad']!r} ≠ {spec['age']}"
    assert m["sexo_correcto"] is not False, f"sexo {resultado['sexo']!r} ≠ {spec['sex']!r}"
    if not spec["espera_demografia"]:
        return
    faltan = [nombre for nombre, ok in (("edad", m["edad_correcta"]), ("sexo", m["sexo_correcto"])) if ok is None]
    if faltan:
        pytest.xfail(f"no detectado: {', '.join(faltan)}")


@pytest.mark.parametrize("fixture_id", fixture_ids())
def test_fechas_impresas(fixture_id):
    spec = esperados()["fixtures"][fixture_id]
    resultado = evaluar(fixture_id)
    m = resultado["metricas"]
    assert m["fecha_toma_correcta"] is not False, f"fecha de toma {resultado['fecha_toma']!r}"
    assert m["fecha_nacimiento_correcta"] is not False, f"fecha de nacimiento {resultado['fecha_nacimiento']!r}"
    fuente = spec if "fecha_toma" in spec else _verdad_extra(spec) or {}
    faltan = [c for c in ("fecha_toma", "fecha_nacimiento")
              if fuente.get(c) is not None and m[f"{c}_correcta"] is None]
    if faltan:
        pytest.xfail(f"no detectada: {', '.join(faltan)}")


@pytest.mark.parametrize("fixture_id", fixture_ids())
def test_rango_y_bandera_del_laboratorio(fixture_id):
    m = evaluar(fixture_id)["metricas"]
    # Un rango o una bandera distintos de lo impreso ya cuentan como incorrectos (test_sin_valores_incorrectos).
    if m["rango_lab"]["ausentes"] or m["banderas"]["ausentes"]:
        pytest.xfail(f"rango del laboratorio no capturado en {m['rango_lab']['ausentes']} de "
                     f"{m['rango_lab']['con_verdad']} capturados que lo traen impreso; banderas ausentes: "
                     f"{m['banderas']['ausentes']}")


@pytest.mark.parametrize("fixture_id", [fx for fx in fixture_ids() if fx in esperados2()["fixtures"]])
def test_golden2_tiene_capa_de_texto(fixture_id):
    """09 y 10 son PDFs con texto (su sha256 lo fija orquesta/olas/ingesta/puerta.py)."""
    import pdfplumber

    spec = esperados()["fixtures"][fixture_id]
    with pdfplumber.open(Path(spec["_dir"]) / spec["pdf"]) as pdf:
        assert all((page.extract_text() or "").strip() for page in pdf.pages)


# El evaluador mismo: salidas construidas a mano que deben (o no) contar como incorrectas.

def _v2(fields, **documento):
    doc = {"text_layer": True, "text_layer_reason": None, "message": None, "age": None, "sex": None}
    doc.update(documento)
    return {"schema_version": 2, "document": doc, "fields": fields, "biomarkers": {}, "unit_errors": {},
            "conflicted_fields": []}


def _campo(key, value, original, status="ok", censoring=None, **extra):
    return dict({"key": key, "value": value, "original_number": original, "status": status,
                 "censoring": censoring}, **extra)


def _motivos(fixture_id, salida):
    return [d["key"] for d in evaluar_fixture(fixture_id, salida)["metricas"]["detalle_incorrectos"]]


def test_evaluador_formato_antiguo():
    # PCR 1,4 mg/L tomada como mg/dL sin bloqueo: unidad mal asumida.
    assert _motivos("01_limpio", {"biomarkers": {"crp": 1.4}, "unit_errors": {}}) == ["crp"]
    # La misma PCR retenida por unidad: no es incorrecta y cuenta como bloqueo y capturada.
    m = evaluar_fixture("01_limpio", {"biomarkers": {"crp": 1.4}, "unit_errors": {"crp": "x"}})["metricas"]
    assert (m["incorrectos"], m["capturados"], m["utilizables"], m["bloqueos_unidad"]) == (0, 1, 0, 1)
    # Número de la columna de referencia (05: rango antes del resultado).
    assert _motivos("05_multipagina", {"biomarkers": {"glucose": 70.0}, "unit_errors": {}}) == ["glucose"]
    # «Hemoglobina glicosilada» alimentando hemoglobin.
    assert _motivos("07_trampas", {"biomarkers": {"hemoglobin": 5.4}, "unit_errors": {}}) == ["hemoglobin"]
    # Miles leídos como decimal sin conversión declarada: 250.000 /mm3 → 250000 «ok».
    assert _motivos("07_trampas", {"biomarkers": {"platelets": 250000.0}, "unit_errors": {}}) == ["platelets"]
    # Linfocitos absolutos en lymphocyte_pct (03), aunque quede retenido por unidad.
    assert _motivos("03_unidades_SI", {"biomarkers": {"lymphocyte_pct": 1.9},
                                       "unit_errors": {"lymphocyte_pct": "x"}}) == ["lymphocyte_pct"]
    # Censurado convertido en número exacto.
    assert _motivos("07_trampas", {"biomarkers": {"crp": 0.5}, "unit_errors": {"crp": "x"}}) == ["crp"]
    # Edad/sexo detectados pero distintos.
    assert _motivos("01_limpio", {"biomarkers": {}, "age": 15, "sex": "male"}) == ["age", "sex"]
    # Cualquier valor en el escaneado se juzga contra el contenido de 01.
    assert _motivos("06_escaneado", {"biomarkers": {"glucose": 92.0, "hdl": 85.0}}) == ["hdl"]


def test_evaluador_formato_v2():
    pcr = _campo("crp", 0.14, 1.4, status="method_unconfirmed")
    m = evaluar_fixture("01_limpio", _v2([pcr], age=51, sex="female"))["metricas"]
    assert (m["incorrectos"], m["capturados"], m["utilizables"]) == (0, 1, 0)
    assert (m["edad_correcta"], m["sexo_correcto"]) == (True, True)
    # Factor equivocado (1,4 mg/L → 1,4 mg/dL «convertido»): incorrecto aunque el original sea correcto.
    assert _motivos("01_limpio", _v2([_campo("crp", 1.4, 1.4, status="method_unconfirmed")])) == ["crp"]
    # 03: conversión dentro de la tolerancia (92 mg/dL ± max(1 %, 0,5)).
    m = evaluar_fixture("03_unidades_SI", _v2([_campo("glucose", 91.9, 5.1), _campo("hemoglobin", 13.2, 132)]))
    assert (m["metricas"]["incorrectos"], m["metricas"]["utilizables"]) == (0, 2)
    assert _motivos("03_unidades_SI", _v2([_campo("glucose", 95.0, 5.1)])) == ["glucose"]
    # Censurado correcto (en la unidad impresa o en la canónica) y censurado distinto.
    for censura in ({"operador": "<", "limite": 0.5, "unidad": "mg/L"},
                    {"operador": "<", "limite": 0.05, "unidad": "mg/dL"}):
        m = evaluar_fixture("07_trampas", _v2([_campo("crp", None, None, "censored", censura)]))["metricas"]
        assert (m["incorrectos"], m["capturados"]) == (0, 1)
    malo = {"operador": "<", "limite": 3.0, "unidad": "mg/L"}
    assert _motivos("07_trampas", _v2([_campo("crp", None, None, "censored", malo)])) == ["crp"]
    # Una copia de compatibilidad (`biomarkers`) con valor equivocado también es incorrecta.
    salida = _v2([pcr])
    salida["biomarkers"] = {"crp": 1.4}
    assert _motivos("01_limpio", salida) == ["crp"]
    # Aviso de PDF sin texto.
    m = evaluar_fixture("06_escaneado", _v2([], text_layer=False, text_layer_reason="pdf_sin_texto",
                                            message=MENSAJE_SIN_TEXTO))["metricas"]
    assert (m["text_layer"], m["aviso_sin_texto"], m["incorrectos"]) == (False, True, 0)


def test_evaluador_rango_bandera_fechas_y_adicionales():
    fx = "09_formato_unidad_primero"
    rango = {"texto": "70 - 99", "min": 70, "max": 99, "tipo": "intervalo"}
    m = evaluar_fixture(fx, _v2([_campo("glucose", 91, 91, lab_reference=rango)], age=39, sex="male",
                                fecha_toma="2025-03-03", fecha_nacimiento="1985-06-14"))["metricas"]
    assert (m["incorrectos"], m["rango_lab"]["correctos"], m["fecha_toma_correcta"]) == (0, 1, True)
    assert (m["edad_correcta"], m["sexo_correcto"], m["fecha_nacimiento_correcta"]) == (True, True, True)
    # Rango con otro tipo, el de la fila SI o el de otra fila: incorrecto.
    for malo in ({"texto": "70 - 99", "min": 70, "max": 99, "tipo": "hasta"},
                 {"texto": "3.89 - 5.49", "min": 3.89, "max": 5.49, "tipo": "intervalo"},
                 {"texto": "135 - 225", "min": 135, "max": 225, "tipo": "intervalo"}):
        assert _motivos(fx, _v2([_campo("glucose", 91, 91, lab_reference=malo)])) == ["glucose.lab_reference"]
    # La tabla de categorías del perfil lipídico no es el rango de triglicéridos (la fila no trae rango).
    tabla = {"texto": "< 150", "min": None, "max": 150, "tipo": "menor_a"}
    assert _motivos(fx, _v2([_campo("triglycerides", 168, 168, lab_reference=tabla)])) == ["triglycerides.lab_reference"]
    # «Menor a 200» es un límite de decisión impreso: tipo menor_a, no intervalo.
    ct = {"texto": "Menor a 200", "min": None, "max": 200, "tipo": "menor_a"}
    assert _motivos(fx, _v2([_campo("total_cholesterol", 198, 198, lab_reference=ct)])) == []
    # Banderas: ↑ en triglicéridos es la impresa; ↓ en LDL o ↑ en glucosa no.
    assert _motivos(fx, _v2([_campo("triglycerides", 168, 168, lab_flag="↑")])) == []
    assert sorted(_motivos(fx, _v2([_campo("ldl", 112, 112, lab_flag="↓"),
                                    _campo("glucose", 91, 91, lab_flag="↑")]))) == ["glucose.lab_flag", "ldl.lab_flag"]
    # Fechas trampa: la de impresión (daría 41 años) y la del resultado anterior no son la fecha de toma.
    assert _motivos(fx, _v2([], fecha_toma="2026-10-02", age=41)) == ["age", "fecha_toma"]
    assert _motivos(fx, _v2([], fecha_toma="2024-09-11")) == ["fecha_toma"]
    # 01-05 no imprimen fecha de nacimiento: inventarla es incorrecto.
    assert _motivos("01_limpio", _v2([], fecha_nacimiento="1975-03-14")) == ["fecha_nacimiento"]
    assert evaluar_fixture("01_limpio", _v2([], fecha_toma="2026-03-14"))["metricas"]["fecha_toma_correcta"] is True
    # Trampas de 09: recuento absoluto «R.A.» en el porcentaje, fila SI como valor, el 4 de «FT4».
    assert _motivos(fx, _v2([_campo("lymphocyte_pct", 2.30, 2.30)])) == ["lymphocyte_pct"]
    assert _motivos(fx, _v2([_campo("glucose", 90.98, 5.05)])) == ["glucose"]
    assert _motivos(fx, _v2([_campo("free_t4", 4.0, 4.0)])) == ["free_t4"]
    # Adicionales: con valor correcto cuenta; el de la fila SI es incorrecto; solo el nombre no es «detectado».
    salida = _v2([])
    salida["additional_fields"] = [{"key": "ldh", "value": 180, "original_number": 180, "status": "ok"}]
    m = evaluar_fixture(fx, salida)["metricas"]["adicionales"]
    assert (m["con_valor"], m["correctos"], m["solo_nombre"]) == (1, 1, 0)
    salida["additional_fields"] = [{"key": "ldh", "value": 3.0, "original_number": 3.0, "status": "ok"}]
    assert _motivos(fx, salida) == ["adicional:ldh"]
    m = evaluar_fixture(fx, {"biomarkers": {}, "unsupported_detected": ["ldh", "inr"]})["metricas"]["adicionales"]
    assert (m["solo_nombre"], m["solo_nombre_keys"]) == (2, ["inr", "ldh"])
    # 02 y 03: un rango convertido con el mismo factor que el valor es correcto.
    gb = {"texto": "4.500 - 11.000", "min": 4.5, "max": 11.0, "tipo": "intervalo"}
    assert _motivos("02_abreviaturas", _v2([_campo("wbc", 7.4, 7400, lab_reference=gb)])) == []
    glu = {"texto": "3.9 - 5.6", "min": 70.26, "max": 100.89, "tipo": "intervalo"}
    assert _motivos("03_unidades_SI", _v2([_campo("glucose", 92.0, 5.1, lab_reference=glu)])) == []
    # 10: ninguna fila trae rango ni bandera.
    assert _motivos("10_numeros_en_etiqueta", _v2([_campo("wbc", 7.4, 7.4, lab_flag="H")])) == ["wbc.lab_flag"]


def test_evaluador_no_basta_un_numero_correcto():
    """REVISION_CODEX B2: si vienen número original y value, los dos deben coincidir con la verdad; los adicionales
    conservan su rango y su bandera, y se juzgan."""
    # 10: B12 con value = 12 (el de la etiqueta «B12») y original = 450 (el impreso): incorrecto. Y al revés.
    salida = _v2([])
    salida["additional_fields"] = [{"key": "vitamin_b12", "value": 12, "original_number": 450, "status": "ok"}]
    assert _motivos("10_numeros_en_etiqueta", salida) == ["adicional:vitamin_b12"]
    m = evaluar_fixture("10_numeros_en_etiqueta", salida)["metricas"]["adicionales"]
    assert (m["con_valor"], m["correctos"], m["solo_nombre"]) == (1, 0, 0)
    salida["additional_fields"] = [{"key": "vitamin_b12", "value": 450, "original_number": 12, "status": "ok"}]
    assert _motivos("10_numeros_en_etiqueta", salida) == ["adicional:vitamin_b12"]
    # 09: LDH 180 (valor correcto) con rango inventado 0 - 999 y bandera H; el PDF imprime [135 - 225] sin bandera.
    fx = "09_formato_unidad_primero"
    ldh = {"key": "ldh", "value": 180, "original_number": 180, "status": "ok",
           "lab_reference": {"texto": "0 - 999", "min": 0, "max": 999, "tipo": "intervalo"}, "lab_flag": "H"}
    salida = _v2([])
    salida["additional_fields"] = [ldh]
    assert sorted(_motivos(fx, salida)) == ["adicional:ldh.lab_flag", "adicional:ldh.lab_reference"]
    salida["additional_fields"] = [dict(ldh, lab_reference={"texto": "135 - 225", "min": 135, "max": 225,
                                                            "tipo": "intervalo"}, lab_flag=None)]
    assert _motivos(fx, salida) == []
    assert evaluar_fixture(fx, salida)["metricas"]["adicionales"]["correctos"] == 1
    # INR (09) no trae rango ni bandera: inventarlos es incorrecto, también si viene solo el nombre.
    salida["additional_fields"] = [{"key": "inr", "value": 1.0, "original_number": 1.0, "status": "ok",
                                    "lab_reference": {"texto": "0.8 - 1.2", "min": 0.8, "max": 1.2, "tipo": "intervalo"}},
                                   {"key": "inr", "value": None, "original_number": None, "lab_flag": "H"}]
    assert sorted(_motivos(fx, salida)) == ["adicional:inr.lab_flag", "adicional:inr.lab_reference"]
    # 08: el rango de un adicional sale de la verdad de su analito sin key (VLDL «< 30»).
    vldl = {"key": "vldl", "value": 25, "original_number": 25, "status": "ok",
            "lab_reference": {"texto": "< 30", "min": None, "max": 30, "tipo": "menor_a"}}
    salida["additional_fields"] = [vldl]
    assert _motivos("08_colisiones", salida) == []
    salida["additional_fields"] = [dict(vldl, lab_reference={"texto": "< 40", "min": None, "max": 40, "tipo": "menor_a"})]
    assert _motivos("08_colisiones", salida) == ["adicional:vldl.lab_reference"]
    # 36 keys: el original de la fila SI con el value correcto, o el value de la fila SI con un status que no entra a
    # cálculos, también son incorrectos (antes bastaba uno) y no cuentan como capturados.
    assert _motivos(fx, _v2([_campo("glucose", 91, 5.05)])) == ["glucose"]
    assert _motivos(fx, _v2([_campo("glucose", 5.05, 91, status="en_revision")])) == ["glucose"]
    m = evaluar_fixture(fx, _v2([_campo("glucose", 91, 5.05)]))["metricas"]
    assert (m["capturados"], m["utilizables"]) == (0, 0)
    # El formato antiguo trae un solo número: convertido y sin bloqueo (value), o retenido por unidad (impreso).
    m = evaluar_fixture("03_unidades_SI", {"biomarkers": {"glucose": 92.0}, "unit_errors": {}})["metricas"]
    assert (m["incorrectos"], m["capturados"], m["utilizables"]) == (0, 1, 1)
    m = evaluar_fixture("03_unidades_SI", {"biomarkers": {"glucose": 5.1}, "unit_errors": {"glucose": "x"}})["metricas"]
    assert (m["incorrectos"], m["capturados"], m["utilizables"], m["bloqueos_unidad"]) == (0, 1, 0, 1)


def test_linea_base_registrada():
    base = json.loads(BASELINE_PATH.read_text(encoding="utf-8"))
    assert base["formato"] == FORMATO
    assert set(base["fixtures"]) == set(fixture_ids_pdf())
    en_base = {(fx, d["key"]) for fx, m in base["fixtures"].items() for d in m["detalle_incorrectos"]}
    registrados = {k for k in INCORRECTOS_REGISTRADOS if k[0] in base["fixtures"]}
    # La línea base solo contiene incorrectos registrados, y todo registrado está en la línea base.
    assert en_base == registrados
    assert base["totales"]["incorrectos"] == len(registrados)
    actual = informe()
    assert sum(actual["fixtures"][fx]["incorrectos"] for fx in fixture_ids_pdf()) <= base["totales"]["incorrectos"]
    actuales = {(fx, d["key"]) for fx, m in actual["fixtures"].items() for d in m["detalle_incorrectos"]}
    assert actuales <= set(INCORRECTOS_REGISTRADOS)


def test_linea_base_golden2_registrada():
    """Línea base con el evaluador extendido sobre 01-10 (preparación de la ronda 4, parser de plataforma-ens)."""
    base = json.loads(BASELINE2_PATH.read_text(encoding="utf-8"))
    assert base["formato"] == FORMATO
    assert set(base["fixtures"]) == set(fixture_ids())
    en_base = {(fx, d["key"]) for fx, m in base["fixtures"].items() for d in m["detalle_incorrectos"]}
    assert en_base == set(INCORRECTOS_REGISTRADOS)
    assert base["totales"]["incorrectos"] == len(INCORRECTOS_REGISTRADOS)
    solo_nombre = {(fx, k) for fx, m in base["fixtures"].items() for k in m["adicionales"]["solo_nombre_keys"]}
    assert solo_nombre == ADICIONALES_SOLO_NOMBRE_REGISTRADOS
    actual = informe()
    assert actual["totales"]["incorrectos"] <= base["totales"]["incorrectos"]


def test_informe_golden_si_se_pide():
    destino = os.environ.get("CHRONA_GOLDEN_REPORT")
    if not destino:
        pytest.skip("CHRONA_GOLDEN_REPORT no definido: no se escribe informe")
    ruta = Path(destino)
    assert not _dentro_del_repo(ruta), f"CHRONA_GOLDEN_REPORT apunta dentro del repo: {ruta}"
    datos = escribir_informe(ruta)
    assert datos["formato"] == FORMATO


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Informe golden de la ingesta PDF (ingesta-metricas-v1)")
    parser.add_argument("--salida", required=True, type=Path)
    parser.add_argument("--linea-base", action="store_true",
                        help="permite escribir platform/tests/fixtures/pdf/baseline_report.json (solo Ola 0) o "
                             "platform/tests/fixtures/pdf_golden2/baseline_report.json (solo en su preparación)")
    args = parser.parse_args(argv)
    permitir = args.linea_base and args.salida.resolve() in (BASELINE_PATH.resolve(), BASELINE2_PATH.resolve())
    datos = escribir_informe(args.salida, permitir_repo=permitir)
    print(json.dumps(datos["totales"], ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
