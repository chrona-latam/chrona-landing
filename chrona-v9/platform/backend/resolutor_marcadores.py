"""Resolutor de nombres de marcadores: etiqueta de un informe de laboratorio -> key interna de Chrona.

Usa el catálogo único `catalogo_marcadores.json` (carril A de la corrida «ingesta»): las 36 keys que la ingesta
reconoce (grupos «core» y «supplementary») y los marcadores adicionales (grupo «adicional»: se reconocen para leer su
valor, nunca entran a cálculos). El resolutor solo mira la etiqueta: no ve unidades ni valores (eso es del carril B y
del parser). Ante la duda devuelve ``key=None`` con un motivo legible por máquina (``reason``) y, si aplica, las
``candidatas``: la pantalla convierte ese motivo en pregunta. Un campo vacío es preferible a un valor mal asignado.

Normalización: minúsculas, sin tildes (NFKD), µ->u, sin caracteres de formato invisibles (guion blando, ancho cero,
marcas de dirección); un superíndice es un exponente («10³» -> «10^3») y un diacrítico suelto («´», «¨», «˜»…) queda
como signo, que separa (NFKD lo volvería un espacio). Los tokens son las secuencias de letras o dígitos y los signos
``%`` y ``#``; todo lo demás separa tokens. Las exclusiones y los calificadores se comparan también contra la
etiqueta compactada: letras sueltas seguidas se unen y un token de letras se une al número que lo sigue («CD-4»,
«C.D.4» -> «cd4»; «H.L.A.» -> «hla»; «R. A.» -> «ra»).

Reglas, en este orden (todas devuelven ``key=None`` salvo la última):

1. Subpoblación o fracción -> advertencia «subpoblación» (``reason="subpoblacion"``): «CD» seguido de un número con
   cualquier separador; un signo (+ − ⁺ ⁻ ± ∓, un guion o una raya) pegado a un token por un lado y no por el otro,
   aunque después vengan más palabras («TCR+ lymphocytes», «MPO− neutrophils», «-TCR»), o suelto sin un token
   después («DR + %», «Hb (-)»); un calificador (positivo/negativo, naive/virgen, memoria, activado, inmaduro,
   reticulado, subpoblación/subset, fracción) o «HLA», también con puntos o espacios («H.L.A.-DR»). La carga de un
   ion aislado («Na⁺», «K⁺», «Ca⁺⁺») cae aquí: pérdida aceptada (decisión 5 del usuario).
2. Un token con letras fuera del alfabeto latino básico (γ, δ, β…) -> ``reason="simbolo_no_reconocido"``.
3. Separadores: la etiqueta se corta en partes ANTES de buscar alias, en todo signo que no es letra, dígito ni
   espacio (``;`` ``/`` ``+`` ``,`` ``|`` ``:`` ``&``, rayas, barras, puntos medios, viñetas, flechas, ``=``, ``*``…),
   salvo los que acompañan a un token: punto, paréntesis, corchetes, llaves, comillas, apóstrofo, ``^``, ``_``, el
   guion simple, ``%``, ``#`` y el ``*`` entre dos dígitos («10*3»). También en las palabras «y» y «and» y en un signo
   de los que acompañan que queda aislado, con espacios a ambos lados («Glucosa - K», «Hemoglobina . A1c»). El guion
   simple, ``_`` y ``^`` solo unen dos tokens pegados («25-OH-Vitamina D», «ALT-GPT», «RDW-CV», «10^3»); el punto
   solo acompaña al token anterior («Fosf. Alcalinas»). ``%`` y ``#`` son tokens y nunca separan. Ningún alias cruza
   un separador. Si dos partes nombran analitos distintos (cualquier alias como secuencia de tokens dentro de su
   parte: también los cortos, los de keys que una exclusión descarta y los `otros_analitos` del catálogo) o una parte
   es una razón o un índice -> «etiqueta compuesta» (``reason="etiqueta_compuesta"``), con las keys nombradas en
   ``candidatas``.
4. Exclusiones globales sobre la etiqueta completa, exactas o por raíz (otra muestra, razón o índice, depuración,
   resultado anterior, tiempo, control, contenido intracelular) -> ``reason="exclusion_global"``.
5. Dos analitos nombrados en una misma parte -> «ambigua» («etiqueta compuesta» si los une un guion). Un analito de
   `otros_analitos` solo («Urea», que no es nitrógeno ureico) -> ``reason="otro_analito"``. Un alias dentro de un
   alias más largo de OTRA key no cuenta («hemoglobina» dentro de «hemoglobina glicosilada»).
6. «abs»/«absoluto» o «R.A.» (recuento absoluto) con una key de porcentaje de la fórmula leucocitaria ->
   «subpoblación» (``reason="recuento_absoluto"``).
7. Coincidencia: un alias largo, como secuencia contigua de tokens dentro de una parte (nunca substring suelto:
   «vldl» no contiene el token «ldl»); un alias de un solo token de 3 caracteres o menos (Hb, GB, CT, PCR…) solo si
   es una parte entera y las demás partes confirman la misma key («GOT/AST»). Las exclusiones de cada key se miran en
   la etiqueta completa ANTES de aceptarla. Dos keys posibles, solo una abreviatura dentro de una etiqueta más larga,
   o un alias que solo calza cruzando un separador («Hemoglobina / glicosilada») -> «ambigua» con ``candidatas``.
   Una key excluida cuyo alias queda fuera del alias ganador nombra otro analito -> «ambigua».
8. Calificadores: fuera de sus alias, una key solo admite tokens neutros. En la fórmula leucocitaria (porcentajes):
   «%», «porcentaje», «relativo», «sangre», «total»…, ningún número; en las demás, además, muestra, ayuno, método y
   unidades; las letras sueltas «g», «l» y «u» solo dentro de una unidad («g/dL», «U/L», «10^9/L», «g%») y la «x»
   solo antes de «10», «mm3» o «µL»; un número solo como potencia de diez de una unidad («x 10^3/µL») o si está en
   un alias de la key (el 25 de la vitamina D); «D2» y «D3» solo juntos. Otra palabra o número puede ser otro analito
   fuera del catálogo («Tirotropina T3», «Microalbúmina/Creatinina»), otra muestra («Creatinina U», «Creatinina/U»),
   un tiempo o una carga («Glucosa 240'», «Glucosa 50 g»), una subfracción («Colesterol HDL-2») o una subpoblación
   -> ``reason="calificador_no_reconocido"``: «subpoblación» en la fórmula leucocitaria y «ambigua» con
   ``candidatas`` en las demás.
9. Resuelve: ``key``, ``grupo`` del catálogo y ``metodo="calculado"`` si la etiqueta lo dice («Colesterol LDL
   Calculado»), con la advertencia «método calculado».
"""
from __future__ import annotations

import functools
import json
import re
import unicodedata
from pathlib import Path
from typing import NamedTuple


RUTA_CATALOGO = Path(__file__).resolve().with_name("catalogo_marcadores.json")
FORMATO_CATALOGO = "catalogo-marcadores-v1"
MAX_LARGO_ALIAS_CORTO = 3
CLAVES_DIFERENCIAL = ("lymphocyte_pct", "monocyte_pct", "neutrophil_pct")
GRUPOS = ("core", "supplementary", "adicional")
GRUPO_ADICIONAL = "adicional"
PREFIJO_OTRO = "otro:"  # keys internas de `otros_analitos`: nombran un analito, nunca se devuelven

ADVERTENCIA_SUBPOBLACION = "subpoblación"
ADVERTENCIA_COMPUESTA = "etiqueta compuesta"
ADVERTENCIA_AMBIGUA = "ambigua"
ADVERTENCIA_CALCULADO = "método calculado"

# Motivo legible por máquina (``reason``) de cada respuesta sin key; con key es None.
REASON_VACIA = "etiqueta_vacia"
REASON_SUBPOBLACION = "subpoblacion"
REASON_SIMBOLO = "simbolo_no_reconocido"
REASON_COMPUESTA = "etiqueta_compuesta"
REASON_EXCLUSION_GLOBAL = "exclusion_global"
REASON_AMBIGUA = "ambigua"
REASON_OTRO_ANALITO = "otro_analito"
REASON_RECUENTO_ABSOLUTO = "recuento_absoluto"
REASON_EXCLUIDA = "excluida"
REASON_CALIFICADOR = "calificador_no_reconocido"
REASON_SIN_ALIAS = "sin_alias"
REASONS = (
    REASON_VACIA, REASON_SUBPOBLACION, REASON_SIMBOLO, REASON_COMPUESTA, REASON_EXCLUSION_GLOBAL, REASON_AMBIGUA,
    REASON_OTRO_ANALITO, REASON_RECUENTO_ABSOLUTO, REASON_EXCLUIDA, REASON_CALIFICADOR, REASON_SIN_ALIAS,
)

_ALNUM = r"[^\W_]"  # letra o dígito de cualquier alfabeto
_TOKEN_RE = re.compile(rf"{_ALNUM}+|[%#]")
_SUPERINDICES = str.maketrans("\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079", "0123456789")
_SUPERINDICE_RE = re.compile("[\u2070\u00b9\u00b2\u00b3\u2074-\u2079]+")

# Regla 1: «c», «d» y un dígito, con cualquier puntuación o espacio entre medio, sin letra/dígito antes de la «c».
_CD_NUMERO_RE = re.compile(r"(?<![a-z0-9])c[^a-z0-9]*d[^a-z0-9]*[0-9]+")
# Regla 1: signo + o −, ± o ∓, guion o raya (⁺ y ⁻ quedan como + y − tras NFKD) que califica a un token: pegado a él
# por un lado y no por el otro («TCR+ lymphocytes», «-TCR», «Linfocitos±»), o suelto sin un token después («DR + %»,
# «Hb (-)», «Linfocitos (±)»). Pegado por los dos lados une («ALT-GPT», «25-OH») o separa («D2+D3»); con espacios a
# los dos lados separa (regla 3).
_SIGNOS = r"+\-\u2010-\u2015\u2212\u00b1\u2213"
_SIGNO_SUFIJO_RE = re.compile(rf"(?<={_ALNUM})[{_SIGNOS}]+(?!{_ALNUM})")
_SIGNO_PREFIJO_RE = re.compile(rf"(?<!{_ALNUM})[{_SIGNOS}]+(?={_ALNUM})")
_SIGNO_SUELTO_RE = re.compile(rf"[{_SIGNOS}](?!\s*{_ALNUM})")
# Regla 1: raíces de calificadores de subpoblación o fracción (un token que empieza así marca la etiqueta).
RAICES_SUBPOBLACION = (
    "positiv", "negativ", "naive", "naif", "virgen", "memori", "memory", "activad", "activat", "inmadur",
    "immatur", "reticulad", "reticulat", "subpoblac", "subset", "fraccion", "fraction",
)
TOKENS_SUBPOBLACION = ("hla",)
# Regla 6: recuento absoluto («R.A.» compactado da «ra»).
RAICES_ABSOLUTO = ("absolut",)
TOKENS_ABSOLUTO = ("abs", "ra")
# Regla 3: separadores de partes. Separa todo signo que no es letra, dígito ni espacio, salvo los que acompañan a un
# token sin cortar la etiqueta: punto, paréntesis, corchetes, llaves, comillas, apóstrofo, «^» de un exponente, «_», el
# guion simple (- ‐ ‑), «%» y «#». Así separan la lista de la tarea (; / + , — – | : &) y también otras rayas y barras
# (‒ ― − ‖ ¦ ∣ ⧸), puntos medios, viñetas, flechas, «=», «*»… El «*» entre dos dígitos es un exponente («10*3/uL») y no
# separa. Un signo que acompaña a un token solo lo hace si lo toca: aislado, con un espacio o un extremo a cada lado,
# separa («Glucosa - K», «Hemoglobina . A1c»). El guion, «_» y «^» solo unen dos tokens pegados («ALT-GPT», «10^3»);
# el punto solo acompaña al token anterior (abreviatura o decimal: «Fosf. Alcalinas», «1.25»). «%» y «#» son tokens:
# nunca separan.
_ACOMPANAN = r".()\[\]{}'\"\u2018-\u201f\u00ab\u00bb\u2039\u203a\^_\-\u2010\u2011"
_NO_SEPARAN = _ACOMPANAN + r"%#*"
_UNEN = r"\-\u2010\u2011_\^"
_SEPARADOR_RE = re.compile(
    rf"[^\w\s{_NO_SEPARAN}]"
    r"|(?<![0-9])\*|\*(?![0-9])"
    rf"|(?:(?<=\s)|^)[{_ACOMPANAN}]+(?=\s|$)"
    rf"|(?<!{_ALNUM})[{_UNEN}]|[{_UNEN}](?!{_ALNUM})"
    rf"|(?<!{_ALNUM})\."
    rf"|(?<!{_ALNUM})(?:y|and)(?!{_ALNUM})"
)
_GUION_ENTRE_TOKENS_RE = re.compile(rf"{_ALNUM}[\-\u2010\u2011]{_ALNUM}")
# Regla 3: una parte que es una razón o un índice (también son exclusiones globales del catálogo).
RAICES_RAZON_INDICE = ("relacion", "razon", "cocient", "indic", "ratio", "index")
TOKENS_RAZON_INDICE = ("rel", "ind", "idx")
# Regla 8: tokens que una key de porcentaje de la fórmula leucocitaria admite fuera de sus alias.
NEUTROS_DIFERENCIAL = frozenset({
    "%", "porcentaje", "porcentual", "percent", "percentage", "pct", "relativo", "relativos", "relativa",
    "relativas", "relative", "de", "del", "en", "sangre", "blood", "total", "totales",
})
# Regla 9: la etiqueta dice que el valor es calculado. «Cálculo» no: también es un cálculo renal («Calcio en cálculo»).
TOKENS_CALCULADO = (
    "calc", "calculado", "calculada", "calculados", "calculadas", "calculated", "calculation", "friedewald",
)
# Regla 8: tokens de unidad, neutros fuera de la fórmula leucocitaria.
TOKENS_UNIDAD = frozenset({
    "dl", "ml", "ul", "mm3", "mm", "mg", "ug", "ng", "pg", "mmol", "umol", "nmol", "pmol", "meq", "ui", "iu", "mui",
    "miu", "uui", "uiu", "kat", "ukat", "fl", "x10", "m2", "seg", "s",
})
# Regla 8: las demás keys admiten, fuera de sus alias, calificadores neutros (muestra, ayuno, método, unidades) y la
# potencia de diez de una unidad: «Glucose, fasting», «Plaquetas x 10^3/µL», «Glucosa (GOD-PAP)». Otra palabra puede
# ser otro analito fuera del catálogo («Microalbúmina/Creatinina», «Tirotropina T3») o una subpoblación. «A» no es
# neutra: «Hemoglobina A» es la fracción HbA.
NEUTROS_CALIFICADOR = NEUTROS_DIFERENCIAL | frozenset({
    # muestra, ayuno, sensibilidad y forma de informar
    "serico", "serica", "sericos", "sericas", "serum", "suero", "plasma", "plasmatico", "plasmatica", "venoso",
    "venosa", "venous", "capilar", "capillary", "basal", "ayunas", "ayuno", "fasting", "cuantitativo",
    "cuantitativa", "quantitative", "ultrasensible", "us", "hs", "alta", "sensibilidad", "sensitivity",
    *TOKENS_CALCULADO, "directo", "direct", "medido", "medida", "measured", "nivel", "niveles", "level", "levels",
    "concentracion", "concentration", "resultado", "result", "examen", "prueba", "test",
    "la", "el", "los", "las", "por",
    # vitamina D: 25-OH
    "oh",
    # método
    "metodo", "method", "tecnica", "enzimatico", "enzimatica", "enzymatic", "colorimetrico", "colorimetrica",
    "colorimetric", "cinetico", "cinetica", "kinetic", "hplc", "ngsp", "jaffe", "hexoquinasa", "hexokinase",
    "oxidasa", "oxidase", "god", "pap", "chod", "gpo", "eclia", "ecl", "cmia", "clia", "quimioluminiscencia",
    "electroquimioluminiscencia", "chemiluminescence", "inmunoensayo", "immunoassay", "turbidimetria",
    "inmunoturbidimetria", "turbidimetric", "nefelometria", "nephelometry", "automatizado", "automatizada",
    "automated", "impedancia", "impedance", "citometria", "cytometry",
    # unidades (las letras sueltas «g», «l», «u» y «x», solo en su contexto: ver abajo)
    *TOKENS_UNIDAD,
})
# Regla 8: «g», «l» y «u» solo son neutras dentro de una unidad: unidas por una barra a otra unidad, a otra de esas
# letras o a la potencia de diez («g/dL», «mg/L», «U/L», «10^9/L»), y la «g» de «g%». Sueltas, o junto a una barra
# sin una unidad al otro lado, pueden ser otra cosa («Creatinina U», «Creatinina/U»: orina; «Hemoglobina G»: una
# variante). La «x», solo antes de la potencia de diez o del volumen de un recuento («x 10^3/µL», «x mm3»).
LETRAS_DE_UNIDAD = ("g", "l", "u")
SIGUEN_A_LA_X = ("10", "mm3", "ul")
_BARRAS = r"/\u2044\u2215"
_CADENA_DE_UNIDAD_RE = re.compile(rf"{_ALNUM}+(?:[{_BARRAS}]{_ALNUM}+)+")
_G_PORCENTAJE_RE = re.compile(rf"(?<!{_ALNUM})g%")
# Regla 8: «D2» y «D3» de la vitamina D solo son neutros juntos («(D2+D3)»: el total); uno solo es una fracción.
NEUTROS_JUNTOS = frozenset({"d2", "d3"})
# Regla 8: un número suelto solo es neutro como potencia de diez de una unidad («x 10^3/µL», «10^9/L», «x10^6») o si
# es parte del nombre de la key (está en uno de sus alias: el 25 de «25 oh vitamina d»). Otro número puede cambiar el
# analito: tiempo o carga («Glucosa 240'», «Glucosa 50 g»), muestra de una serie («Glucosa 2»), subfracción o
# isoenzima («Colesterol HDL-2», «Deshidrogenasa láctica 1»).
EXPONENTES_UNIDAD = ("3", "6", "9", "12")


@functools.lru_cache(maxsize=None)
def _descomponer(char: str) -> str:
    """NFKD de un carácter, salvo un diacrítico suelto («´», «¨», «¸», «˜»…): NFKD lo volvería un espacio más una marca
    combinante y la etiqueta perdería un signo que separa (regla 3: «Hemoglobina ´ A1c»)."""
    descompuesto = unicodedata.normalize("NFKD", char)
    if len(descompuesto) > 1 and descompuesto[0] == " " and all(map(unicodedata.combining, descompuesto[1:])):
        return char
    return descompuesto


def _plano(texto: str | None) -> str:
    # un superíndice es un exponente: «10³/µL» -> «10^3/µL» (NFKD lo pegaría al número: «103»)
    texto = _SUPERINDICE_RE.sub(lambda exponente: "^" + exponente.group(0).translate(_SUPERINDICES), texto or "")
    plano = "".join(map(_descomponer, texto))
    # sin tildes ni caracteres de formato invisibles (guion blando, ancho cero, marcas de dirección: categoría Cf)
    plano = "".join(
        char for char in plano if not unicodedata.combining(char) and unicodedata.category(char) != "Cf"
    ).lower()
    return plano.replace("µ", "u").replace("μ", "u")


def _tokens_plano(plano: str) -> tuple[str, ...]:
    return tuple(_TOKEN_RE.findall(plano))


def _partes_plano(plano: str) -> tuple[tuple[str, ...], ...]:
    return tuple(trozo for trozo in map(_tokens_plano, _SEPARADOR_RE.split(plano)) if trozo)


def tokens(texto: str | None) -> tuple[str, ...]:
    """Tokens normalizados de una etiqueta o un alias."""
    return _tokens_plano(_plano(texto))


def normalizar(texto: str | None) -> str:
    """Forma normalizada (tokens separados por un espacio)."""
    return " ".join(tokens(texto))


def partes(texto: str | None) -> tuple[tuple[str, ...], ...]:
    """Regla 3: los tokens de cada parte de la etiqueta cortada en sus separadores (sin partes vacías)."""
    return _partes_plano(_plano(texto))


def tiene_separador(texto: str | None) -> bool:
    """La etiqueta tiene más de una parte, o un guion pegado entre dos tokens."""
    plano = _plano(texto)
    return len(_partes_plano(plano)) > 1 or _GUION_ENTRE_TOKENS_RE.search(plano) is not None


def _contiene(secuencia: tuple[str, ...], buscada: tuple[str, ...]) -> bool:
    largo = len(buscada)
    if largo == 0 or largo > len(secuencia):
        return False
    return any(secuencia[inicio:inicio + largo] == buscada for inicio in range(len(secuencia) - largo + 1))


def _es_alias_corto(alias_tokens: tuple[str, ...]) -> bool:
    return len(alias_tokens) == 1 and len(alias_tokens[0]) <= MAX_LARGO_ALIAS_CORTO


def _alias_en_parte(parte: tuple[str, ...], alias_tokens: tuple[str, ...]) -> bool:
    if _es_alias_corto(alias_tokens):
        return parte == alias_tokens
    return _contiene(parte, alias_tokens)


def _coincide(trozos, alias_tokens: tuple[str, ...], alias) -> bool:
    """Regla 7: el alias largo cabe en una parte; el corto es una parte entera y las demás confirman la key."""
    if not _es_alias_corto(alias_tokens):
        return any(_contiene(trozo, alias_tokens) for trozo in trozos)
    return alias_tokens in trozos and all(
        any(_alias_en_parte(trozo, otros_tokens) for _texto, otros_tokens in alias) for trozo in trozos
    )


def _compactar(etiqueta_tokens: tuple[str, ...]) -> tuple[str, ...]:
    """Une letras sueltas seguidas y cada token de letras con el número que lo sigue: («c», «d», «4») -> («cd4»,)."""
    compacta: list[str] = []
    solo_letras_sueltas = False  # el último token compacto salió solo de letras sueltas
    for token in etiqueta_tokens:
        letra_suelta = len(token) == 1 and token.isalpha()
        if compacta and letra_suelta and solo_letras_sueltas:
            compacta[-1] += token
        elif compacta and compacta[-1].isalpha() and token[0].isdigit():
            compacta[-1] += token
            solo_letras_sueltas = False
        else:
            compacta.append(token)
            solo_letras_sueltas = letra_suelta
    return tuple(compacta)


def marcador_subpoblacion(texto: str | None) -> str | None:
    """Regla 1: el calificador de subpoblación o fracción que trae la etiqueta, o None."""
    plano = _plano(texto)
    encontrado = _CD_NUMERO_RE.search(plano)
    if encontrado:
        return f"«CD» con número («{encontrado.group(0).strip()}»)"
    for patron in (_SIGNO_SUFIJO_RE, _SIGNO_PREFIJO_RE, _SIGNO_SUELTO_RE):
        encontrado = patron.search(plano)
        if encontrado:
            contexto = plano[max(0, encontrado.start() - 10):encontrado.end() + 10].strip()
            return f"signo «{encontrado.group(0)}» que califica a un token («{contexto}»)"
    etiqueta_tokens = _tokens_plano(plano)
    for token in etiqueta_tokens + _compactar(etiqueta_tokens):
        if token in TOKENS_SUBPOBLACION or token.startswith(RAICES_SUBPOBLACION):
            return f"calificador «{token}»"
    return None


def _marcador_absoluto(etiqueta_tokens: tuple[str, ...]) -> str | None:
    for token in etiqueta_tokens + _compactar(etiqueta_tokens):
        if token in TOKENS_ABSOLUTO or token.startswith(RAICES_ABSOLUTO):
            return token
    return None


def _razon_o_indice(etiqueta_tokens) -> str | None:
    for token in etiqueta_tokens:
        if token in TOKENS_RAZON_INDICE or token.startswith(RAICES_RAZON_INDICE):
            return token
    return None


def _analitos_nombrados(etiqueta_tokens: tuple[str, ...], entradas) -> dict[str, str]:
    """Keys cuyo alias aparece como secuencia de tokens, sin mirar exclusiones ni largo, en orden de aparición.

    No cuenta una aparición contenida en una aparición más larga de un alias de OTRA key.
    """
    apariciones = []
    for key, alias, _exclusiones in entradas:
        for texto, alias_tokens in alias:
            largo = len(alias_tokens)
            for inicio in range(len(etiqueta_tokens) - largo + 1):
                if etiqueta_tokens[inicio:inicio + largo] == alias_tokens:
                    apariciones.append((inicio, inicio + largo, key, texto))
    nombradas: dict[str, str] = {}
    for inicio, fin, key, texto in sorted(apariciones, key=lambda aparicion: (aparicion[0], -aparicion[1])):
        cubierta = any(
            otra != key and otro_inicio <= inicio and fin <= otro_fin and otro_fin - otro_inicio > fin - inicio
            for otro_inicio, otro_fin, otra, _ in apariciones
        )
        if not cubierta:
            nombradas.setdefault(key, texto)
    return nombradas


def _nombradas(trozos, entradas) -> dict[str, str]:
    """Regla 3: los analitos nombrados en cada parte (nunca por un alias que cruce un separador)."""
    nombradas: dict[str, str] = {}
    for trozo in trozos:
        for key, alias in _analitos_nombrados(trozo, entradas).items():
            nombradas.setdefault(key, alias)
    return nombradas


def _primera_exclusion(etiqueta_tokens: tuple[str, ...], exclusiones) -> str | None:
    compacta = _compactar(etiqueta_tokens)
    for texto, excl_tokens in exclusiones:
        if _contiene(etiqueta_tokens, excl_tokens) or _contiene(compacta, excl_tokens):
            return texto
    return None


def _primera_raiz(etiqueta_tokens: tuple[str, ...], raices: tuple[str, ...]) -> str | None:
    return next((token for token in etiqueta_tokens if raices and token.startswith(raices)), None)


def _numero_de_unidad(trozo: tuple[str, ...], posicion: int) -> bool:
    """Regla 8: el «10» de una potencia de diez seguido de su exponente, o el exponente que sigue a «10» o «x10»."""
    token = trozo[posicion]
    if token == "10":
        return posicion + 1 < len(trozo) and trozo[posicion + 1] in EXPONENTES_UNIDAD
    return token in EXPONENTES_UNIDAD and posicion > 0 and trozo[posicion - 1] in ("10", "x10")


def _letras_de_unidad(plano: str) -> frozenset[str]:
    """Regla 8: las letras sueltas («g», «l», «u») que la etiqueta trae dentro de una unidad: unidas por una barra a
    otra unidad, a otra de esas letras o a la potencia de diez («g/dL», «U/L», «10^9/L»), y la «g» de «g%»."""
    sin_espacios = re.sub(rf"\s*([{_BARRAS}])\s*", r"\1", plano)
    letras = set()
    for cadena in _CADENA_DE_UNIDAD_RE.findall(sin_espacios):
        piezas = re.split(rf"[{_BARRAS}]", cadena)
        for posicion, pieza in enumerate(piezas):
            vecinas = piezas[max(0, posicion - 1):posicion] + piezas[posicion + 1:posicion + 2]
            if pieza in LETRAS_DE_UNIDAD and any(
                    vecina in TOKENS_UNIDAD or vecina in LETRAS_DE_UNIDAD or vecina.isdigit() for vecina in vecinas):
                letras.add(pieza)
    if _G_PORCENTAJE_RE.search(sin_espacios):
        letras.add("g")
    return frozenset(letras)


def _calificador_no_reconocido(trozos, alias, diferencial: bool, letras_de_unidad=frozenset()) -> str | None:
    """Regla 8: el primer token fuera de los alias de la key que no es neutro, o None. En la fórmula leucocitaria
    ningún número es neutro; en las demás keys, la potencia de diez de una unidad y los números del nombre de la key."""
    neutros = NEUTROS_DIFERENCIAL if diferencial else NEUTROS_CALIFICADOR
    if not diferencial:
        neutros = neutros | letras_de_unidad
        neutros = neutros | {token for _texto, alias_tokens in alias for token in alias_tokens if token.isdigit()}
        if NEUTROS_JUNTOS <= {token for trozo in trozos for token in trozo}:
            neutros = neutros | NEUTROS_JUNTOS
    for trozo in trozos:
        cubiertos: set[int] = set()
        for _texto, alias_tokens in alias:
            largo = len(alias_tokens)
            for inicio in range(len(trozo) - largo + 1):
                if trozo[inicio:inicio + largo] == alias_tokens:
                    cubiertos.update(range(inicio, inicio + largo))
        for posicion, token in enumerate(trozo):
            if posicion in cubiertos or token in neutros:
                continue
            if not diferencial and token.isdigit() and _numero_de_unidad(trozo, posicion):
                continue
            if not diferencial and token == "x" and any(trozo[posicion + 1:posicion + 2] == (siguiente,)
                                                        for siguiente in SIGUEN_A_LA_X):
                continue
            return token
    return None


def _validar_alias(texto: str, alias_tokens: tuple[str, ...], dueno: str) -> None:
    if not alias_tokens:
        raise ValueError(f"{dueno}: alias vacío tras normalizar: {texto!r}")
    if any(not token.isascii() for token in alias_tokens):
        raise ValueError(f"{dueno}: el alias {texto!r} trae letras fuera del alfabeto latino básico")
    if len(partes(texto)) != 1 or any(token in ("y", "and") for token in alias_tokens):
        raise ValueError(f"{dueno}: el alias {texto!r} cruza un separador")


def validar_catalogo(catalogo: dict) -> None:
    """Lanza ValueError si el catálogo no cumple las reglas del resolutor."""
    if catalogo.get("formato") != FORMATO_CATALOGO:
        raise ValueError(f"formato de catálogo inesperado: {catalogo.get('formato')!r}")
    marcadores = catalogo.get("marcadores")
    if not isinstance(marcadores, list) or not marcadores:
        raise ValueError("el catálogo no trae marcadores")
    globales = [(texto, tokens(texto)) for texto in catalogo.get("exclusiones_globales", [])]
    for texto, excl_tokens in globales:
        if not excl_tokens:
            raise ValueError(f"exclusión global vacía tras normalizar: {texto!r}")
    raices = tuple(catalogo.get("exclusiones_globales_raices", []))
    for raiz in raices:
        if tokens(raiz) != (raiz,):
            raise ValueError(f"raíz de exclusión global que no es un token normalizado: {raiz!r}")
    duenos: dict[tuple[str, ...], str] = {}
    vistas: set[str] = set()
    for marcador in marcadores:
        key = marcador.get("key")
        if not key or key in vistas or key.startswith(PREFIJO_OTRO):
            raise ValueError(f"key vacía, repetida o reservada: {key!r}")
        vistas.add(key)
        grupo = marcador.get("grupo")
        if grupo not in GRUPOS:
            raise ValueError(f"{key}: grupo inesperado {grupo!r}")
        if grupo == GRUPO_ADICIONAL and (
            marcador.get("loinc_code") is not None or marcador.get("loinc_verified") is not False
            or marcador.get("loinc_candidates") or marcador.get("loinc_criterio") is not None
        ):
            raise ValueError(f"{key}: un marcador adicional no lleva código LOINC en esta ronda")
        propias = []
        for texto in marcador.get("exclude_if_contains", []):
            excl_tokens = tokens(texto)
            if not excl_tokens:
                raise ValueError(f"{key}: exclusión vacía tras normalizar: {texto!r}")
            propias.append((texto, excl_tokens))
        if not marcador.get("aliases"):
            raise ValueError(f"{key}: sin alias")
        for alias in marcador["aliases"]:
            alias_tokens = tokens(alias)
            _validar_alias(alias, alias_tokens, key)
            dueno = duenos.setdefault(alias_tokens, key)
            if dueno != key:
                raise ValueError(f"alias {alias!r} resuelve a dos keys: {dueno} y {key}")
            bloqueo = _primera_exclusion(alias_tokens, globales + propias) or _primera_raiz(alias_tokens, raices)
            if bloqueo is not None:
                raise ValueError(f"{key}: el alias {alias!r} queda bloqueado por la exclusión {bloqueo!r}")
            subpoblacion = marcador_subpoblacion(alias)
            if subpoblacion is not None:
                raise ValueError(f"{key}: el alias {alias!r} queda bloqueado por la regla de subpoblación: {subpoblacion}")
            absoluto = _marcador_absoluto(alias_tokens)
            if absoluto is not None and key in CLAVES_DIFERENCIAL:
                raise ValueError(f"{key}: el alias {alias!r} queda bloqueado por el recuento absoluto «{absoluto}»")
    for otro in catalogo.get("otros_analitos", []):
        nombre = otro.get("nombre")
        if not nombre or not otro.get("aliases") or not otro.get("por_que"):
            raise ValueError(f"otro analito sin nombre, alias o por qué: {otro!r}")
        for alias in otro["aliases"]:
            alias_tokens = tokens(alias)
            _validar_alias(alias, alias_tokens, f"otro analito {nombre}")
            if alias_tokens in duenos:
                raise ValueError(f"el alias {alias!r} del otro analito {nombre} es de la key {duenos[alias_tokens]}")


@functools.lru_cache(maxsize=4)
def _cargar(ruta: str) -> dict:
    catalogo = json.loads(Path(ruta).read_text(encoding="utf-8"))
    validar_catalogo(catalogo)
    return catalogo


def cargar_catalogo(ruta: str | Path | None = None) -> dict:
    """Catálogo validado (se cachea por ruta). No modificar el dict devuelto."""
    return _cargar(str(Path(ruta) if ruta is not None else RUTA_CATALOGO))


def grupo_de(key: str, ruta_catalogo: str | Path | None = None) -> str | None:
    """Grupo de una key del catálogo («core», «supplementary» o «adicional»), o None si no está."""
    return _indice(str(Path(ruta_catalogo) if ruta_catalogo is not None else RUTA_CATALOGO)).grupos.get(key)


class _Indice(NamedTuple):
    globales: tuple
    raices: tuple
    entradas: tuple
    otros: tuple
    grupos: dict
    alias_de: dict
    por_que_otro: dict


@functools.lru_cache(maxsize=4)
def _indice(ruta: str) -> _Indice:
    catalogo = _cargar(ruta)
    globales = tuple((texto, tokens(texto)) for texto in catalogo.get("exclusiones_globales", []))
    entradas = []
    for marcador in catalogo["marcadores"]:
        alias = tuple((texto, tokens(texto)) for texto in marcador["aliases"])
        exclusiones = tuple((texto, tokens(texto)) for texto in marcador.get("exclude_if_contains", []))
        entradas.append((marcador["key"], alias, exclusiones))
    otros = tuple(
        (PREFIJO_OTRO + otro["nombre"], tuple((texto, tokens(texto)) for texto in otro["aliases"]), ())
        for otro in catalogo.get("otros_analitos", [])
    )
    return _Indice(
        globales=globales,
        raices=tuple(catalogo.get("exclusiones_globales_raices", [])),
        entradas=tuple(entradas),
        otros=otros,
        grupos={marcador["key"]: marcador["grupo"] for marcador in catalogo["marcadores"]},
        alias_de={key: alias for key, alias, _exclusiones in entradas},
        por_que_otro={PREFIJO_OTRO + otro["nombre"]: otro["por_que"] for otro in catalogo.get("otros_analitos", [])},
    )


def _resultado(key, alias, motivo, candidatas=(), advertencias=(), requiere_porcentaje=False, reason=None,
               grupo=None, metodo=None) -> dict:
    return {
        "key": key,
        "alias": alias,
        "motivo": motivo,
        "candidatas": list(candidatas),
        "advertencias": list(advertencias),
        "requiere_porcentaje": requiere_porcentaje,
        "grupo": grupo,
        "reason": reason,
        "metodo": metodo,
    }


def _describir(nombradas: dict[str, str]) -> str:
    return ", ".join(
        f"otro analito fuera del catálogo («{alias}»)" if key.startswith(PREFIJO_OTRO) else f"{key} («{alias}»)"
        for key, alias in nombradas.items()
    )


def resolver(etiqueta: str | None, ruta_catalogo: str | Path | None = None) -> dict:
    """Resuelve una etiqueta de examen.

    Devuelve ``{"key": str|None, "alias": str|None, "motivo": str, "candidatas": [str], "advertencias": [str],
    "requiere_porcentaje": bool, "grupo": str|None, "reason": str|None, "metodo": str|None}``.

    - ``key`` es None si la etiqueta no trae alias, si una regla de rechazo o una exclusión la descarta o si es
      ambigua; ``reason`` dice entonces por qué con un código de ``REASONS`` y ``candidatas`` lista las keys en
      juego (la pantalla pregunta «¿este valor es X o Y?»). Con key, ``reason`` es None y ``candidatas`` es [key].
    - ``grupo``: «core» y «supplementary» (las 36 keys) o «adicional» (fuera de las 36: valor en la unidad impresa,
      nunca en cálculos).
    - ``requiere_porcentaje=True`` (fórmula leucocitaria sin «%» en la etiqueta): la key solo vale si la unidad del
      resultado es %; con otra unidad la fila es un recuento absoluto y debe DESCARTARSE (no retenerse en esa key,
      ni siquiera como error de unidad).
    - ``metodo="calculado"`` si la etiqueta dice que el valor es calculado.
    """
    ruta = str(Path(ruta_catalogo) if ruta_catalogo is not None else RUTA_CATALOGO)
    indice = _indice(ruta)
    plano = _plano(etiqueta)
    etiqueta_tokens = _tokens_plano(plano)
    if not etiqueta_tokens:
        return _resultado(None, None, "etiqueta vacía tras normalizar", reason=REASON_VACIA)

    subpoblacion = marcador_subpoblacion(etiqueta)
    if subpoblacion is not None:
        return _resultado(
            None, None, f"subpoblación o fracción: {subpoblacion}; no es el marcador general",
            advertencias=[ADVERTENCIA_SUBPOBLACION], reason=REASON_SUBPOBLACION,
        )

    raro = next((token for token in etiqueta_tokens if not token.isascii()), None)
    if raro is not None:
        return _resultado(
            None, None, f"símbolo no reconocido «{raro}»: ante la duda no se asigna",
            advertencias=[ADVERTENCIA_AMBIGUA], reason=REASON_SIMBOLO,
        )

    trozos = _partes_plano(plano)
    if not trozos:
        return _resultado(None, None, "la etiqueta solo trae separadores", reason=REASON_SIN_ALIAS)
    nombradas = _nombradas(trozos, indice.entradas + indice.otros)
    reales = [key for key in nombradas if not key.startswith(PREFIJO_OTRO)]

    if len(trozos) > 1:
        razon = _razon_o_indice(tuple(token for trozo in trozos for token in trozo))
        if razon is not None or len(nombradas) > 1:
            motivo = f"ambigua: etiqueta compuesta de {len(trozos)} partes"
            if razon is not None:
                motivo += f"; una parte es una razón o un índice («{razon}»)"
            if nombradas:
                motivo += f"; nombra {_describir(nombradas)}"
            return _resultado(
                None, None, motivo, candidatas=reales, advertencias=[ADVERTENCIA_COMPUESTA], reason=REASON_COMPUESTA,
            )

    exclusion_global = _primera_exclusion(etiqueta_tokens, indice.globales) or _primera_raiz(
        etiqueta_tokens, indice.raices)
    if exclusion_global is not None:
        return _resultado(
            None, None,
            f"excluida: contiene «{exclusion_global}» (exclusión global: otra muestra, razón o índice, depuración "
            "o resultado anterior)",
            reason=REASON_EXCLUSION_GLOBAL,
        )

    if len(nombradas) > 1:
        compuesta = _GUION_ENTRE_TOKENS_RE.search(plano) is not None
        return _resultado(
            None, None,
            f"ambigua: {'etiqueta compuesta que' if compuesta else 'la etiqueta'} nombra {len(nombradas)} analitos: "
            f"{_describir(nombradas)}",
            candidatas=reales,
            advertencias=[ADVERTENCIA_COMPUESTA if compuesta else ADVERTENCIA_AMBIGUA],
            reason=REASON_COMPUESTA if compuesta else REASON_AMBIGUA,
        )
    if nombradas and not reales:
        otro, alias_otro = next(iter(nombradas.items()))
        return _resultado(
            None, None, f"«{alias_otro}» es otro analito, fuera del catálogo: {indice.por_que_otro[otro]}",
            reason=REASON_OTRO_ANALITO,
        )

    absoluto = _marcador_absoluto(etiqueta_tokens)
    porcentaje = next((key for key in reales if key in CLAVES_DIFERENCIAL), None)
    if absoluto is not None and porcentaje is not None:
        return _resultado(
            None, None, f"recuento absoluto: «{absoluto}» con la key de porcentaje {porcentaje}",
            advertencias=[ADVERTENCIA_SUBPOBLACION], reason=REASON_RECUENTO_ABSOLUTO,
        )

    coincidencias: dict[str, str] = {}
    excluidas: dict[str, tuple[str, str]] = {}
    cortos: dict[str, str] = {}  # abreviatura dentro de una etiqueta más larga: no resuelve, pero compite
    for key, alias, exclusiones in indice.entradas:
        mejor = None
        mejor_largo = 0
        corto = None
        for texto, alias_tokens in alias:
            if _coincide(trozos, alias_tokens, alias):
                if len(alias_tokens) > mejor_largo:
                    mejor, mejor_largo = texto, len(alias_tokens)
            elif corto is None and _es_alias_corto(alias_tokens) and any(
                    _contiene(trozo, alias_tokens) for trozo in trozos):
                corto = texto
        if mejor is None and corto is None:
            continue
        bloqueo = _primera_exclusion(etiqueta_tokens, exclusiones)
        if bloqueo is not None:
            if mejor is not None:
                excluidas[key] = (mejor, bloqueo)
            continue
        if mejor is not None:
            coincidencias[key] = mejor
        else:
            cortos[key] = corto

    # Un alias largo que solo calza si se ignoran los separadores no resuelve, pero es una duda para preguntar:
    # «Hemoglobina / glicosilada» -> ¿hba1c?
    cruzadas: dict[str, str] = {}
    for key, alias, exclusiones in indice.entradas:
        if key in coincidencias or key in cortos or _primera_exclusion(etiqueta_tokens, exclusiones) is not None:
            continue
        cruzado = next((
            texto for texto, alias_tokens in alias
            if not _es_alias_corto(alias_tokens) and _contiene(etiqueta_tokens, alias_tokens)
            and not any(_contiene(trozo, alias_tokens) for trozo in trozos)
        ), None)
        if cruzado is not None:
            cruzadas[key] = cruzado

    if len(coincidencias) > 1 or cortos or cruzadas:
        detalle = ", ".join(
            [f"{key} («{alias}»)" for key, alias in coincidencias.items()]
            + [f"{key} (abreviatura «{alias}» dentro de una etiqueta más larga)" for key, alias in cortos.items()]
            + [f"{key} (alias «{alias}» que cruza un separador)" for key, alias in cruzadas.items()]
        )
        return _resultado(
            None, None, f"ambigua: coincide con {detalle}",
            candidatas=list(coincidencias) + list(cortos) + list(cruzadas),
            advertencias=[ADVERTENCIA_AMBIGUA], reason=REASON_AMBIGUA,
        )
    if not coincidencias:
        if excluidas:
            detalle = "; ".join(
                f"{key} por el alias «{alias}» pero contiene «{bloqueo}»"
                for key, (alias, bloqueo) in excluidas.items()
            )
            return _resultado(None, None, f"excluida: {detalle}", reason=REASON_EXCLUIDA)
        return _resultado(None, None, "sin alias del catálogo en la etiqueta", reason=REASON_SIN_ALIAS)

    key, alias = next(iter(coincidencias.items()))
    ajenas = {
        otra: (alias_otra, bloqueo) for otra, (alias_otra, bloqueo) in excluidas.items()
        if not _contiene(tokens(alias), tokens(alias_otra))
    }
    if ajenas:
        detalle = "; ".join(
            f"{otra} por el alias «{alias_otra}» (excluida por «{bloqueo}»)" for otra, (alias_otra, bloqueo) in ajenas.items()
        )
        return _resultado(
            None, None, f"ambigua: coincide con {key} («{alias}») pero nombra otro analito: {detalle}",
            candidatas=[key, *ajenas], advertencias=[ADVERTENCIA_AMBIGUA], reason=REASON_AMBIGUA,
        )
    calificador = _calificador_no_reconocido(
        trozos, indice.alias_de[key], key in CLAVES_DIFERENCIAL, _letras_de_unidad(plano))
    if calificador is not None and key in CLAVES_DIFERENCIAL:
        return _resultado(
            None, None,
            f"subpoblación posible: «{calificador}» no es un calificador neutro para la key de porcentaje {key}",
            advertencias=[ADVERTENCIA_SUBPOBLACION], reason=REASON_CALIFICADOR,
        )
    if calificador is not None:
        return _resultado(
            None, None,
            f"ambigua: coincide con {key} («{alias}») pero «{calificador}» no es un calificador neutro (puede ser "
            "otro analito o una subpoblación)",
            candidatas=[key], advertencias=[ADVERTENCIA_AMBIGUA], reason=REASON_CALIFICADOR,
        )

    forma = "abreviatura como parte entera" if _es_alias_corto(tokens(alias)) else "secuencia de tokens"
    requiere_porcentaje = key in CLAVES_DIFERENCIAL and "%" not in etiqueta_tokens
    metodo = "calculado" if any(token in TOKENS_CALCULADO for token in etiqueta_tokens) else None
    advertencias = []
    if requiere_porcentaje:
        advertencias.append(
            "la etiqueta no dice «%»: vale solo si la unidad es %; con otra unidad es un recuento absoluto y se descarta"
        )
    if metodo is not None:
        advertencias.append(ADVERTENCIA_CALCULADO)
    return _resultado(
        key, alias, f"alias «{alias}» ({forma})", candidatas=[key], advertencias=advertencias,
        requiere_porcentaje=requiere_porcentaje, grupo=indice.grupos[key], metodo=metodo,
    )
