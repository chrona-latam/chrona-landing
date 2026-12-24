"""Demografía del encabezado para confirmar en pantalla, sin persistir datos."""
from __future__ import annotations

from datetime import date
from dataclasses import dataclass
import re
import unicodedata


def _normalizar(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", texto)
                   if not unicodedata.combining(c)).lower()


def _paginas(texto_paginas):
    if isinstance(texto_paginas, str):
        return [texto_paginas]
    return texto_paginas


# plataforma-v2: también «Fecha Nac.:», «Fecha de Nac.:», «Toma de muestra:» y «F. Toma:» (I3 de la ronda 4).
_NACIMIENTO = (r"(?:fecha\s+(?:de\s+)?nac(?:imiento|\.)?|f\.?\s*nac(?:imiento)?\.?|date\s+of\s+birth|dob)")
_TOMA = (r"(?:fecha\s+(?:de\s+)?(?:toma(?:\s+(?:de\s+)?muestra)?|muestreo|extracci[oó]n)"
         r"|toma\s+(?:de\s+)?muestra|f\.?\s*toma(?:\s+(?:de\s+)?muestra)?"
         r"|(?:sample\s+)?collection\s+date)")
_NOMBRE = r"(?:nombre(?:\s+(?:del\s+)?paciente)?|paciente|patient(?:\s+name)?|name)"
_OTROS = (r"(?:rut(?:/id)?|run|id|folio|m[eé]dico|doctor|procedencia|fecha(?:\s+informe)?"
          r"|report\s+date)")
_SEXO_ETIQUETA = r"(?:sexo|sex)(?:\s*(?:\(\s*h\s*/\s*m\s*\)|h\s*/\s*m))?"
_ETIQUETAS = re.compile(
    rf"(?<!\w)(?P<label>{_NACIMIENTO}|{_TOMA}|{_NOMBRE}|edad|age|{_SEXO_ETIQUETA}|{_OTROS})\s*:",
    re.IGNORECASE,
)
_SIN_DOS_PUNTOS = re.compile(r"^(edad|age|sexo|sex)\s+(.+)$", re.IGNORECASE)
# Un rótulo desconocido también termina un valor. No confundir horas (8:12)
# con rótulos; las palabras pueden llevar puntos, acentos y guiones.
_ROTULO = re.compile(r"(?<!\w)[^\W\d_][\w.()/-]*(?:\s+[^\W\d_][\w.()/-]*)*\s*:")
_TABLA = re.compile(
    r"^(?:examen|test|analisis|analysis|analito|parametro|determinacion|prueba)\b.*"
    r"\b(?:res(?:ultado)?\.?|result|unidades|unidad|units?|medida|valores|valor|referencia|reference|rango)\b"
    r"|^(?:resultados|results|valores\s+de\s+referencia|reference\s+(?:values|ranges))\b"
    r"|^unidad(?:es)?\s+de\s*$|^medida\b"
)
_CONECTOR = re.compile(
    r"(?:\b(?:de|del|la|para|con|por|segun|en|a|y|desde|of|for|by|at|with|to|aged|patients|pacientes)"
    r"\s*[:;]?|[-–—,])\s*$"
)
_ANOS = r"(?:anos?|years?|a|y)"
_EDAD = re.compile(
    rf"(?P<anos>\d{{1,3}})(?:\s*{_ANOS}"
    r"(?:\s*(?P<meses>\d{1,2})\s*(?:meses|mes|months?|m))?)?"
)
_SEXO = {"f": "female", "femenino": "female", "female": "female",
         "m": "male", "masculino": "male", "male": "male"}
# Cabecera sin rótulos de algunos sistemas de laboratorio: «F      89a      AV0508 …» (sexo y edad en años al
# inicio de la línea). Solo en el encabezado, solo una letra F/M seguida de la edad con «a» o «años».
_SEXO_EDAD_SIN_ROTULO = re.compile(r"^(?P<sexo>[fm])\s+(?P<anos>\d{1,3})\s*(?:a|anos?)(?!\w)")
_HM = re.compile(r"(?<!\w)(?:h\s*[/|–-]\s*m|m\s*[/|–-]\s*h)(?!\w)")
_OPCION_H = re.compile(
    r"^(?:sexo|sex|opciones|options|leyenda|legend)\b.*(?<!\w)h(?!\w)"
    r"|^(?:\[[ x✓]*\]|\([ x✓]*\)|[☐☑✓])?\s*h(?!\w)"
)


# B5 (ronda 4, cerrado en plataforma-v2): el cuerpo también empieza en un encabezado de columnas que `_TABLA` no
# conoce (dos palabras de columna distintas, sin «:», plurales incluidos) o en la primera fila de datos (dígitos, sin
# «:» y sin rótulo demográfico al inicio). Antes, sin `_TABLA`, las notas posteriores contaban como encabezado.
_PALABRAS_COLUMNA = (
    r"examen(?:es)?|test(?:s)?|analisis|analysis|analito(?:s)?|parametro(?:s)?|determinacion(?:es)?|prueba(?:s)?"
    r"|estudio(?:s)?|prestacion(?:es)?|descripcion|item(?:s)?|investigation|resultado(?:s)?|result(?:s)?|res\."
    r"|valor(?:es)?|value(?:s)?|unidad(?:es)?|unid\.|unit(?:s)?|referencia|reference|rango(?:s)?|range(?:s)?"
    r"|medida|metodo|method|codigo|nombre"
)
_COLUMNA = re.compile(rf"(?<!\w)(?:{_PALABRAS_COLUMNA})(?!\w)")
_ROTULO_DEMOGRAFICO = re.compile(rf"^(?:{_NACIMIENTO}|{_TOMA}|{_NOMBRE}|edad|age|{_SEXO_ETIQUETA}|{_OTROS})\b")
# Un control anterior en el cuerpo: sus fechas son de otro examen, nunca de la toma vigente (decisión 1).
_CONTEXTO_ANTERIOR = re.compile(r"(?<!\w)(?:anterior(?:es)?|previo(?:s)?|previous|prior|historico(?:s)?|control)(?!\w)")


def _es_fila_de_datos(original: str) -> bool:
    """Una fila de resultados de un marcador conocido (no una dirección ni un teléfono del membrete)."""
    from lector_filas import leer_filas  # noqa: PLC0415  (import diferido: evita ciclos)
    from resolutor_marcadores import resolver  # noqa: PLC0415

    return any(resolver(fila.etiqueta)["key"] for fila in leer_filas([original]))


def _abre_cuerpo(linea: str, original: str) -> bool:
    if _TABLA.search(linea):
        return True
    if ":" in linea:
        return False
    if len({m.group(0) for m in _COLUMNA.finditer(linea)}) >= 2:
        return True
    return (bool(re.search(r"\d", linea)) and not _ROTULO_DEMOGRAFICO.match(linea)
            and _es_fila_de_datos(original))


def _lineas_metadatos(texto_paginas):
    """Tras el inicio del cuerpo solo se buscan contradicciones; un control anterior no aporta nada."""
    tabla_vista = False
    for pagina in _paginas(texto_paginas):
        anterior = ""
        control_anterior = False
        for linea in (pagina or "").splitlines():
            original = linea.strip()
            if not original:
                continue
            linea = _normalizar(original)
            continuacion = bool(_CONECTOR.search(anterior))
            anterior = linea
            if _abre_cuerpo(linea, original):
                tabla_vista = True
                if _CONTEXTO_ANTERIOR.search(linea):
                    control_anterior = True
                continue
            if tabla_vista and _CONTEXTO_ANTERIOR.search(linea):
                control_anterior = True
            if control_anterior:
                continue
            if not continuacion:
                yield original, tabla_vista


def _campos_linea(original, posterior):
    etiquetas = list(_ETIQUETAS.finditer(original))
    if etiquetas and etiquetas[0].start() == 0:
        # Los metadatos del médico y del informe no abren un campo del paciente.
        if _normalizar(etiquetas[0]["label"]) in {
            "medico", "doctor", "procedencia", "report date", "fecha", "fecha informe",
        }:
            return
        for indice, etiqueta in enumerate(etiquetas):
            fin = etiquetas[indice + 1].start() if indice + 1 < len(etiquetas) else len(original)
            valor = original[etiqueta.end():fin].strip(" \t|;")
            # Proteger el primer token del valor (M, F, fecha, etc.) para que
            # el rótulo general no lo consuma: «M Fecha O.Atención : ...».
            primero = re.match(r"\S+", valor)
            inicio_rotulo = primero.end() if primero else 0
            if _normalizar(etiqueta["label"]) in {"edad", "age"}:
                edad = _EDAD.match(_normalizar(valor))
                if edad:
                    inicio_rotulo = max(inicio_rotulo, edad.end())
            rotulo = _ROTULO.search(valor, inicio_rotulo)
            yield _normalizar(etiqueta["label"]), valor[:rotulo.start()].strip(" \t|;") if rotulo else valor
            if rotulo:
                # Lo que sigue pertenece a un campo ajeno, posiblemente prosa.
                return
    elif posterior or original[:1].isupper():
        simple = _SIN_DOS_PUNTOS.fullmatch(original)
        if simple:
            yield _normalizar(simple[1]), simple[2].strip()


def _leer_edad(valor):
    coincidencia = _EDAD.fullmatch(valor)
    if not coincidencia or (coincidencia["meses"] is not None and int(coincidencia["meses"]) > 11):
        return None
    return int(coincidencia["anos"])


@dataclass(frozen=True)
class _Fecha:
    candidatas: frozenset[date]
    abreviada: bool = False


def _leer_fecha(valor):
    # Mantener todas las lecturas válidas; el idioma no determina el formato.
    con_hora = re.fullmatch(r"(.+?)[ t](\d{1,2}):(\d{2})(?::(\d{2}))?", valor)
    if con_hora:
        if int(con_hora[2]) > 23 or int(con_hora[3]) > 59 or int(con_hora[4] or 0) > 59:
            return None
        valor = con_hora[1].rstrip()
    iso = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", valor)
    local = re.fullmatch(r"(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})", valor)
    abreviada = bool(local and len(local[4]) == 2)
    if iso:
        candidatos = [tuple(map(int, iso.groups()))]
    elif local:
        primero, segundo, ano = int(local[1]), int(local[3]), int(local[4])
        # Ronda 4: los dos siglos se contrastan con el nacimiento, nunca con
        # la fecha actual, la impresión ni una edad explícita.
        anos = (1900 + ano, 2000 + ano) if abreviada else (ano,)
        candidatos = [(a, m, d) for a in anos
                      for m, d in ((segundo, primero), (primero, segundo))]
    else:
        return None
    fechas = set()
    for ano, mes, dia in candidatos:
        try:
            fechas.add(date(ano, mes, dia))
        except ValueError:
            continue
    return _Fecha(frozenset(fechas), abreviada) if fechas else None


def _unico(valores, campo):
    if len(set(valores) - {None}) > 1:
        return None, "edad_ambigua" if campo == "edad" else "sexo_ambiguo"
    if None in valores:
        return None, f"{campo}_formato_no_reconocido"
    if not valores:
        return None, f"{campo}_no_encontrado"
    return valores[0], None


def extraer_demografia(texto_paginas) -> dict:
    """Recibe str o iterable de textos por página; devuelve datos y dudas.

    La edad solo se calcula con nacimiento y toma del encabezado. La fecha de
    nacimiento ISO es transitoria, solo para confirmarla: no guardar ni registrar
    esta respuesta. No usa nombres, fecha actual, impresión ni referencias.
    """
    cabecera = {campo: [] for campo in ("edad", "sexo", "nacimiento", "toma")}
    posteriores = {campo: [] for campo in cabecera}
    sexo_crudo = []
    contexto_hm = False
    for original, posterior in _lineas_metadatos(texto_paginas):
        normalizada = _normalizar(original)
        contexto_hm |= bool(_HM.search(normalizada) or _OPCION_H.search(normalizada))
        sin_rotulo = None if posterior else _SEXO_EDAD_SIN_ROTULO.match(normalizada)
        if sin_rotulo:
            cabecera["sexo"].append(_SEXO[sin_rotulo["sexo"]])
            sexo_crudo.append(original[0])
            cabecera["edad"].append(int(sin_rotulo["anos"]))
        for etiqueta, valor_crudo in _campos_linea(original, posterior):
            valor = _normalizar(valor_crudo)
            campos = posteriores if posterior else cabecera
            if etiqueta in {"edad", "age"}:
                campos["edad"].append(_leer_edad(valor))
            elif re.fullmatch(_SEXO_ETIQUETA, etiqueta):
                campos["sexo"].append(_SEXO.get(valor))
                if not posterior:
                    # Solo letras u opciones completas conocidas, nunca prosa
                    # arbitraria ni el contenido de un rótulo ajeno.
                    letra = re.match(r"[mfh](?!\w)", valor_crudo, re.IGNORECASE)
                    sexo_crudo.append(valor_crudo if valor in _SEXO else letra[0] if letra else None)
            elif re.fullmatch(_NACIMIENTO, etiqueta):
                campos["nacimiento"].append(_leer_fecha(valor))
            elif re.fullmatch(_TOMA, etiqueta):
                campos["toma"].append(_leer_fecha(valor))
    edades = cabecera["edad"]
    impresa, motivo_impresa = _unico(edades, "edad")
    sexos = cabecera["sexo"]
    sexo, motivo_sexo = _unico(sexos + posteriores["sexo"] if sexos else [], "sexo")
    if contexto_hm and any(v and v.lower() == "m" for v in sexo_crudo):
        sexo, motivo_sexo = None, "sexo_ambiguo_HM"
    raw = sexo_crudo[0] if sexo_crudo and len(set(sexo_crudo)) == 1 else None
    candidatas_sexo = sorted(set(sexos + posteriores["sexo"]) - {None}) if sexos else []
    if motivo_sexo == "sexo_ambiguo_HM":
        candidatas_sexo = ["female", "male"]
    fechas = _resolver_fechas(cabecera, posteriores)
    derivada, motivo_edad = _edad_fechas(fechas)
    edad = derivada
    candidatas = set(edades) - {None}
    if derivada is not None:
        candidatas.add(derivada)
        if edades and motivo_impresa:
            edad, motivo_edad = None, motivo_impresa
        elif impresa is not None and impresa != derivada:
            edad, motivo_edad = None, "edad_discrepa_con_fechas"
        elif posteriores["edad"]:
            # Una nota solo puede invalidar una edad ya calculada.
            edad, motivo_edad = _unico([derivada] + posteriores["edad"], "edad")
            candidatas.update(set(posteriores["edad"]) - {None})
    salida = {"age": edad, "age_reason": motivo_edad,
              "age_candidatas": sorted(candidatas) if motivo_edad else [],
              "edad_impresa": impresa, "edad_impresa_reason": motivo_impresa,
              "edad_calculada": derivada,
              "sex": sexo, "sex_reason": motivo_sexo, "sex_raw": raw,
              "sex_candidatas": candidatas_sexo if motivo_sexo else [],
              "requiere_confirmacion": {"age": True, "sex": True, "fecha_nacimiento": True}}
    for campo, (opciones, motivo) in fechas.items():
        nombre = f"fecha_{campo}"
        salida[nombre] = next(iter(opciones)).isoformat() if motivo is None else None
        salida[f"{nombre}_reason"] = motivo
        salida[f"{nombre}_candidatas"] = sorted(f.isoformat() for f in opciones) if motivo else []
    return salida


def _resolver_fechas(cabecera, posteriores):
    fechas, motivos, abreviadas = {}, {}, {}
    for campo in ("nacimiento", "toma"):
        valores = cabecera[campo]
        fechas[campo] = set().union(*(v.candidatas for v in valores if v is not None))
        abreviadas[campo] = any(v.abreviada for v in valores if v is not None)
        if not valores:
            motivos[campo] = f"falta_fecha_{campo}"
        elif None in valores:
            motivos[campo] = "fecha_incompleta_o_invalida"
        elif len({v.candidatas for v in valores}) > 1:
            motivos[campo] = "fechas_ambiguas"
        else:
            motivos[campo] = None
    # Solo el orden de las dos fechas decide entre 19xx y 20xx. No usarlo
    # para escoger una convención día/mes dentro del mismo año.
    if not any(motivos.values()):
        pares = [(n, t) for n in fechas["nacimiento"] for t in fechas["toma"] if t >= n]
        for indice, campo in enumerate(("nacimiento", "toma")):
            if abreviadas[campo]:
                anos = {p[indice].year for p in pares}
                fechas[campo] = {f for f in fechas[campo] if f.year in anos}
                if not fechas[campo]:
                    motivos[campo] = "fechas_inconsistentes"
    for campo, opciones in fechas.items():
        if motivos[campo] is None:
            otro = "toma" if campo == "nacimiento" else "nacimiento"
            if abreviadas[campo] and (motivos[otro] not in {None, "fecha_formato_ambiguo"}
                                     or len({f.year for f in opciones}) > 1):
                motivos[campo] = "siglo_ambiguo"
            elif len(opciones) > 1:
                motivos[campo] = "fecha_formato_ambiguo"
        # Lo posterior nunca completa un campo ni reduce su ambigüedad.
        if cabecera[campo]:
            originales = {v.candidatas for v in cabecera[campo] if v is not None}
            for valor in posteriores[campo]:
                if valor is None:
                    motivos[campo] = "fecha_incompleta_o_invalida"
                elif valor.candidatas not in originales and valor.candidatas != opciones:
                    motivos[campo] = "fechas_ambiguas"
    # Si una contradicción invalida la fecha usada para escoger siglo, retirar
    # también esa elección. Las notas nunca convierten una duda en certeza.
    for campo in fechas:
        otro = "toma" if campo == "nacimiento" else "nacimiento"
        if (abreviadas[campo] and motivos[campo] in {None, "fecha_formato_ambiguo", "siglo_ambiguo"}
                and motivos[otro] not in {None, "fecha_formato_ambiguo"}):
            motivos[campo] = "siglo_ambiguo"
            fechas[campo] = set().union(*(v.candidatas for v in cabecera[campo] if v is not None))
    return {campo: (fechas[campo], motivos[campo]) for campo in fechas}


def _edad_fechas(fechas):
    for opciones, motivo in fechas.values():
        if motivo and motivo != "fecha_formato_ambiguo":
            return None, motivo
    nacimientos, tomas = fechas["nacimiento"][0], fechas["toma"][0]
    # No presumir siquiera una convención compartida entre ambos campos.
    # Una edad explícita tampoco sirve para escoger la lectura conveniente.
    resultados = {_edad_entre_fechas(nacimiento, toma)
                  for nacimiento in nacimientos for toma in tomas}
    if len(resultados) > 1:
        return None, "fecha_formato_ambiguo"
    return next(iter(resultados))


def _edad_entre_fechas(nacimiento, toma):
    if toma < nacimiento:
        return None, "fechas_inconsistentes"
    # Evitar escoger una convención legal de aniversario para el 29 de febrero.
    if (nacimiento.month, nacimiento.day) == (2, 29) and (toma.month, toma.day) == (2, 28):
        try:
            date(toma.year, 2, 29)
        except ValueError:
            return None, "aniversario_bisiesto_requiere_revision"
    return toma.year - nacimiento.year - ((toma.month, toma.day) < (nacimiento.month, nacimiento.day)), None


def detectar_identificadores(texto_paginas) -> dict:
    """Señala categorías, nunca extrae ni devuelve nombres, RUT o fechas.

    La presencia de una etiqueta basta para activar el aviso, aunque su valor
    esté vacío. También detecta un RUT con formato convencional sin etiqueta.
    Es una señal preventiva, no un anonimizador de texto arbitrario.
    """
    nombre = rut = nacimiento = False
    for pagina in _paginas(texto_paginas):
        texto = _normalizar(pagina or "")
        nombre |= bool(re.search(rf"(?<!\w){_NOMBRE}\s*:", texto))
        rut |= bool(re.search(r"\b(?:rut(?:/id)?|run)\b|(?<!\w)(?:\d{1,2}\.\d{3}\.\d{3}|\d{7,8})-[\dkK]\b", texto))
        nacimiento |= bool(re.search(rf"(?<!\w){_NACIMIENTO}(?!\w)", texto))
    return {"contains_direct_identifiers": nombre or rut or nacimiento,
            "name_detected": nombre, "rut_detected": rut,
            "birth_date_detected": nacimiento, "raw_text_retained": False}
