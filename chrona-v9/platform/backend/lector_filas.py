"""Lectura de filas de resultados de un informe de laboratorio (texto por página -> celdas).

Parte cada línea en celdas: etiqueta | unidad | resultado (+ bandera) | referencia | resultado anterior | método, en
cualquier orden, incluida la unidad ANTES del resultado (formato del fixture 09). No decide identidad ni unidades:
la etiqueta la resuelve `resolutor_marcadores.resolver` (carril A) y el número lo valida `unidades_lab` (carril B).

Reglas de seguridad (invariante 1 de la corrida «ingesta»: un campo vacío antes que un valor incorrecto):
- La etiqueta termina en la primera CELDA (unidad, número completo, operador + número, rango entre corchetes o
  paréntesis). Un número pegado a letras («FT4», «25-OH», «A1c», «B12», «T4») es parte de la etiqueta, nunca un
  valor; los exponentes de una unidad («x 10^6/µL») son parte de la unidad.
- Un número seguido de «-» y otro número es un rango, no un resultado.
- Un número seguido de una fecha es un resultado ANTERIOR (otro examen de otra fecha), nunca el actual; un corchete
  con una fecha también.
- Un operador + número («< 0,5») es un resultado censurado solo si le sigue la unidad o nada; si le sigue otro
  número u otro operador es un rango (tablas de categorías del perfil lipídico).
- Una línea sin resultado no produce fila. No se retiene texto: cada fila guarda solo la etiqueta (para resolverla en
  memoria), los tokens del valor y de la unidad y el texto del rango impreso, que la API expone tal cual.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field

from unidades_lab import normalizar_unidad


@dataclass
class Fila:
    etiqueta: str
    valor: str                     # token numérico tal como se imprime, con operador si es censurado («< 0,5»)
    bandera: str | None = None     # H L * ↑ ↓ impresa junto al valor
    unidad: str | None = None      # celda de unidad tal como se imprime
    referencia: str | None = None  # texto del rango impreso, sin corchetes ni paréntesis
    pagina: int = 1
    linea: int = 0
    notas: list[str] = field(default_factory=list)


# --------------------------------------------------------------------------- tokens

_NUM = re.compile(r"[+-]?\d+(?:[.,]\d+)*")
_NUM_BANDERA = re.compile(r"(?P<num>\d+(?:[.,]\d+)*)(?P<flag>[HL*↑↓])")
_OP = re.compile(r"(?:<=|>=|<|>|≤|≥)")
_OP_NUM = re.compile(r"(?P<op><=|>=|<|>|≤|≥)(?P<num>\d+(?:[.,]\d+)*)")
_BANDERAS = {"H", "L", "*", "↑", "↓", "h", "l"}
_BANDERAS_PREVIAS = {"*", "↑", "↓"}
_FECHA = re.compile(r"\d{1,2}[/.-]\d{1,2}[/.-](?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2}")
_HORA = re.compile(r"\d{1,2}:\d{2}(?::\d{2})?")
_LIMITE_VERBAL = r"hasta|desde|(?:menor|mayor)\s+(?:a|que|o\s+igual\s+a)"
_PALABRAS_RANGO = {"hasta": "hasta", "desde": "desde", "menor": "menor_a", "mayor": "mayor_a"}

_NUMERADORES = {
    "mg", "g", "gr", "ng", "pg", "ug", "mmol", "umol", "nmol", "pmol", "meq", "u", "ui", "iu", "uui", "uiu", "mui",
    "miu", "ukat", "kat", "k", "m", "mill", "ml", "mm", "cel", "cells", "celulas",
}
_DENOMINADORES = {"dl", "l", "ml", "ul", "mm3", "mm^3", "hr", "h", "min", "seg", "s", "24h", "24hrs"}
_UNIDADES_SUELTAS = {"%", "fl", "pg", "seg", "s", "mm/hr", "mm/h", "ratio"}


def _plano(texto: str) -> str:
    normal = unicodedata.normalize("NFKD", texto)
    return "".join(c for c in normal if not unicodedata.combining(c)).lower().replace("µ", "u").replace("μ", "u")


def es_unidad(token: str) -> bool:
    """Celda de unidad conocida. Lista cerrada a propósito: «GOT/AST» o «SGOT/SGPT» no son unidades."""
    if not token:
        return False
    if normalizar_unidad(token) is not None:
        return True
    plano = _plano(token).replace("³", "^3")
    if plano in _UNIDADES_SUELTAS:
        return True
    if re.fullmatch(r"x?10\^?\d+/(?:ul|l|mm3)", plano):
        return True
    partes = plano.split("/")
    if len(partes) >= 2 and partes[0] in _NUMERADORES and partes[1] in _DENOMINADORES:
        return True
    return False


def _contenido_rango(contenido: str) -> bool:
    plano = _plano(contenido).strip()
    return bool(
        re.fullmatch(r"[+-]?\d+(?:[.,]\d+)*\s*-\s*[+-]?\d+(?:[.,]\d+)*", plano)
        or re.fullmatch(r"(?:<=|>=|<|>|≤|≥)\s*\d+(?:[.,]\d+)*(?:\s*\S+)?", plano)
        or re.fullmatch(rf"(?:{_LIMITE_VERBAL})\s+\d+(?:[.,]\d+)*", plano)
    )


@dataclass
class _Tok:
    tipo: str   # palabra num op rango_crudo corchete unidad bandera guion fecha hora
    texto: str


def _separar_pegados(linea: str) -> str:
    # «(TSH)uUI/mL» -> «(TSH) uUI/mL»: la unidad pegada al paréntesis de la etiqueta.
    return re.sub(r"\)(?=[A-Za-zµμ%])", ") ", linea)


def tokenizar(linea: str) -> list[_Tok]:
    linea = _separar_pegados(linea)
    tokens: list[_Tok] = []
    posicion = 0
    grupos = list(re.finditer(r"\[[^\]]*\]|\([^()]*\)", linea))
    trozos: list[tuple[str, str]] = []
    for grupo in grupos:
        trozos.append(("texto", linea[posicion:grupo.start()]))
        trozos.append(("grupo", grupo.group(0)))
        posicion = grupo.end()
    trozos.append(("texto", linea[posicion:]))
    for tipo, trozo in trozos:
        if tipo == "grupo":
            contenido = trozo[1:-1].strip()
            if trozo.startswith("["):
                tokens.append(_Tok("corchete", contenido))
            elif _contenido_rango(contenido):
                tokens.append(_Tok("rango_crudo", contenido))
            elif es_unidad(contenido):
                tokens.append(_Tok("unidad", contenido))
            else:
                tokens.append(_Tok("palabra", trozo))
            continue
        for crudo in trozo.split():
            tokens.extend(_clasificar(crudo))
    return _unir_unidades(tokens)


def _clasificar(crudo: str) -> list[_Tok]:
    if _NUM.fullmatch(crudo):
        return [_Tok("num", crudo)]
    pegado = _NUM_BANDERA.fullmatch(crudo)
    if pegado:
        return [_Tok("num", pegado["num"]), _Tok("bandera", pegado["flag"])]
    op_num = _OP_NUM.fullmatch(crudo)
    if op_num:
        return [_Tok("op", op_num["op"]), _Tok("num", op_num["num"])]
    if _OP.fullmatch(crudo):
        return [_Tok("op", crudo)]
    if crudo in _BANDERAS:
        return [_Tok("bandera", crudo.upper())]
    if crudo in {"-", "–", "—"}:
        return [_Tok("guion", crudo)]
    if _FECHA.fullmatch(crudo):
        return [_Tok("fecha", crudo)]
    if _HORA.fullmatch(crudo):
        return [_Tok("hora", crudo)]
    if es_unidad(crudo):
        return [_Tok("unidad", crudo)]
    return [_Tok("palabra", crudo)]


def _unir_unidades(tokens: list[_Tok]) -> list[_Tok]:
    """«x» + «10^6/µL» es una sola celda de unidad."""
    salida: list[_Tok] = []
    indice = 0
    while indice < len(tokens):
        token = tokens[indice]
        siguiente = tokens[indice + 1] if indice + 1 < len(tokens) else None
        if (token.tipo == "palabra" and token.texto.lower() in {"x", "×"} and siguiente is not None
                and siguiente.tipo == "unidad"):
            salida.append(_Tok("unidad", f"{token.texto} {siguiente.texto}"))
            indice += 2
            continue
        salida.append(token)
        indice += 1
    return salida


# --------------------------------------------------------------------------- segmentos

_INICIA_CELDA = {"num", "op", "rango_crudo", "corchete", "unidad"}


def _es_palabra_rango(tokens: list[_Tok], indice: int) -> tuple[str, int] | None:
    """«Hasta 50», «Menor a 200», «Mayor que 40» sueltos: (texto, tokens consumidos)."""
    token = tokens[indice]
    if token.tipo != "palabra":
        return None
    clave = _plano(token.texto)
    if clave not in _PALABRAS_RANGO:
        return None
    paso = 1
    if clave in {"menor", "mayor"}:
        if indice + 1 < len(tokens) and _plano(tokens[indice + 1].texto) in {"a", "que"}:
            paso = 2
        elif [_plano(t.texto) for t in tokens[indice+1:indice+4]] == ["o", "igual", "a"]:
            paso = 4
        else:
            return None
    if indice + paso < len(tokens) and tokens[indice + paso].tipo == "num":
        texto = " ".join(t.texto for t in tokens[indice:indice + paso + 1])
        return texto, paso + 1
    return None


def _leer_segmento(tokens: list[_Tok], inicio: int, pagina: int, linea: int, filas: list[Fila]) -> None:
    """Lee una fila desde `inicio`; si al final de sus celdas empieza otra etiqueta, la lee también."""
    # 1. Etiqueta: hasta la primera celda. Debe tener letras.
    fin_etiqueta = None
    for indice in range(inicio, len(tokens)):
        if tokens[indice].tipo in _INICIA_CELDA or _es_palabra_rango(tokens, indice):
            fin_etiqueta = indice
            break
    if fin_etiqueta is None or fin_etiqueta == inicio:
        return
    # Flecha o asterisco impreso ANTES del resultado («Hematíes ↓ 3940000»): es la bandera, no parte de la etiqueta.
    # Las letras H/L no: delante del número pueden ser parte del nombre.
    bandera_previa = None
    previo = tokens[fin_etiqueta - 1]
    if (fin_etiqueta - 1 > inicio and previo.tipo == "bandera" and previo.texto in _BANDERAS_PREVIAS
            and tokens[fin_etiqueta].tipo == "num"):
        bandera_previa = previo.texto
        etiqueta = " ".join(t.texto for t in tokens[inicio:fin_etiqueta - 1]).strip()
    else:
        etiqueta = " ".join(t.texto for t in tokens[inicio:fin_etiqueta]).strip()
    if not re.search(r"[^\W\d_]", etiqueta):
        return

    # 2. Celdas.
    unidad = valor = referencia = None
    bandera = bandera_previa
    notas: list[str] = []
    indice = fin_etiqueta
    siguiente_etiqueta = None
    while indice < len(tokens):
        token = tokens[indice]
        sig = tokens[indice + 1] if indice + 1 < len(tokens) else None
        sig2 = tokens[indice + 2] if indice + 2 < len(tokens) else None
        if token.tipo == "unidad":
            if unidad is None:
                unidad = token.texto
            indice += 1
            continue
        if token.tipo == "corchete":
            contenido = token.texto
            if _FECHA.search(contenido):
                notas.append("resultado_anterior_ignorado")
            elif contenido and referencia is None and valor is not None:
                referencia = contenido
            elif contenido and referencia is None and valor is None and _contenido_rango(contenido):
                referencia = contenido
            indice += 1
            continue
        if token.tipo == "rango_crudo":
            if referencia is None:
                referencia = token.texto
            indice += 1
            continue
        palabra_rango = _es_palabra_rango(tokens, indice)
        if palabra_rango:
            texto, consumidos = palabra_rango
            if referencia is None:
                referencia = texto
            indice += consumidos
            continue
        if token.tipo == "num":
            # num - num: rango suelto.
            if sig is not None and sig.tipo == "guion" and sig2 is not None and sig2.tipo == "num":
                if referencia is None:
                    referencia = f"{token.texto} - {sig2.texto}"
                indice += 3
                continue
            # num + fecha: resultado anterior.
            if sig is not None and sig.tipo == "fecha":
                notas.append("resultado_anterior_ignorado")
                indice += 2
                while indice < len(tokens) and tokens[indice].tipo in {"fecha", "hora"}:
                    indice += 1
                continue
            if valor is None:
                valor = token.texto
                if sig is not None and sig.tipo == "bandera":
                    bandera = sig.texto
                    indice += 1
                indice += 1
                continue
            # Un número suelto más después del resultado: celda desconocida, se termina la fila.
            break
        if token.tipo == "op":
            if sig is None or sig.tipo != "num":
                break
            texto = f"{token.texto} {sig.texto}"
            despues = tokens[indice + 2] if indice + 2 < len(tokens) else None
            censurado_posible = (valor is None and referencia is None
                                 and (despues is None or despues.tipo in {"unidad", "corchete", "rango_crudo"}))
            if censurado_posible:
                valor = texto
            elif referencia is None:
                referencia = texto
            indice += 2
            continue
        if token.tipo in {"fecha", "hora"}:
            indice += 1
            continue
        if token.tipo == "bandera":
            # Bandera separada del valor por la unidad («104 H mg/dl» ya se tomó; «168 * mg/dl» también).
            previous = tokens[indice - 1].tipo
            final_flag = (sig is None and previous in {"rango_crudo", "corchete"}
                          and token.texto in {"H", "L", "↑", "↓"}
                          and bool(referencia and _contenido_rango(referencia)) and not notas)
            if valor is not None and bandera is None and (previous in {"num", "unidad"} or final_flag):
                bandera = token.texto
            indice += 1
            continue
        if token.tipo == "palabra":
            if valor is not None:
                siguiente_etiqueta = indice
            break
        # guion u otra cosa: fin de la fila.
        break

    if valor is not None:
        filas.append(Fila(etiqueta=etiqueta, valor=valor, bandera=bandera, unidad=unidad,
                          referencia=referencia, pagina=pagina, linea=linea, notas=notas))
        if siguiente_etiqueta is not None:
            _leer_segmento(tokens, siguiente_etiqueta, pagina, linea, filas)


def leer_filas(texto_paginas: list[str]) -> list[Fila]:
    filas: list[Fila] = []
    for pagina, texto in enumerate(texto_paginas, 1):
        for linea, cruda in enumerate((texto or "").splitlines()):
            if not cruda.strip():
                continue
            _leer_segmento(tokenizar(cruda), 0, pagina, linea, filas)
    return filas


# --------------------------------------------------------------------------- rango impreso

def tipo_y_limites(texto: str) -> tuple[str, str | None, str | None]:
    """(tipo, token mínimo, token máximo) del rango impreso. Los números quedan como texto para que B los lea."""
    plano = _plano(texto).strip()
    intervalo = re.fullmatch(r"([+-]?\d+(?:[.,]\d+)*)\s*-\s*([+-]?\d+(?:[.,]\d+)*)", plano)
    if intervalo:
        return "intervalo", intervalo[1], intervalo[2]
    operador = re.fullmatch(r"(<=|>=|<|>|≤|≥)\s*(\d+(?:[.,]\d+)*)", plano)
    if operador:
        op = operador[1]
        if op in {"<", "<=", "≤"}:
            return "menor_a", None, operador[2]
        return "mayor_a", operador[2], None
    palabra = re.fullmatch(rf"({_LIMITE_VERBAL})\s+(\d+(?:[.,]\d+)*)", plano)
    if palabra:
        clave = palabra[1].split()[0]
        tipo = _PALABRAS_RANGO[clave]
        if "igual" in palabra[1]:
            tipo = "hasta" if clave == "menor" else "desde"
        if tipo in {"hasta", "menor_a"}:
            return tipo, None, palabra[2]
        return tipo, palabra[2], None
    return "otro", None, None
