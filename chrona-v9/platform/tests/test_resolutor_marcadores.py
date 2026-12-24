"""Resolutor de nombres de marcadores (carril A, Ola 1): etiqueta -> key interna, sin substring suelto."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "platform" / "backend"))

import resolutor_marcadores as resolutor  # noqa: E402
from pdf_parser import SUPPLEMENTARY_FIELDS, SUPPORTED_FIELDS, UNSUPPORTED_ALIASES  # noqa: E402


ESPERADOS = json.loads((ROOT / "platform/tests/fixtures/pdf/esperados.json").read_text(encoding="utf-8"))
ETIQUETAS = json.loads((ROOT / "platform/tests/fixtures/ingesta_a/etiquetas_resolutor.json").read_text(encoding="utf-8"))
CATALOGO = resolutor.cargar_catalogo()
KEYS_PRINCIPALES = set(SUPPORTED_FIELDS) | set(SUPPLEMENTARY_FIELDS)


def _etiquetas_golden() -> list[tuple[str, str, str | None]]:
    filas = []
    for fixture_id, fixture in ESPERADOS["fixtures"].items():
        for analito in fixture["analitos"]:
            filas.append((fixture_id, analito["etiqueta_pdf"], analito["key"]))
    return filas


def _alias_por_key() -> list[tuple[str, str]]:
    return [(marcador["key"], alias) for marcador in CATALOGO["marcadores"] for alias in marcador["aliases"]]


def test_catalogo_cubre_las_36_keys_en_orden():
    """Las 36 keys en orden y, al final, los 14 adicionales de la ronda 4 (pdf_parser.UNSUPPORTED_ALIASES)."""
    keys = [marcador["key"] for marcador in CATALOGO["marcadores"] if marcador["grupo"] != "adicional"]
    assert keys == list(SUPPORTED_FIELDS) + list(SUPPLEMENTARY_FIELDS)
    assert len(keys) == 36
    adicionales = [marcador["key"] for marcador in CATALOGO["marcadores"] if marcador["grupo"] == "adicional"]
    assert adicionales == list(UNSUPPORTED_ALIASES)
    assert [marcador["key"] for marcador in CATALOGO["marcadores"]] == keys + adicionales


@pytest.mark.parametrize("key,alias", _alias_por_key())
def test_cada_alias_resuelve_a_su_key(key, alias):
    resultado = resolutor.resolver(alias)
    assert resultado["key"] == key, resultado["motivo"]


@pytest.mark.parametrize("fixture_id,etiqueta,key", _etiquetas_golden())
def test_etiquetas_de_los_fixtures_pdf(fixture_id, etiqueta, key):
    """Las etiquetas reales de esperados.json (gen.py, gen2.py, gen_08_colisiones.py)."""
    resultado = resolutor.resolver(etiqueta)
    if key is not None:
        assert resultado["key"] == key, f"{fixture_id} {etiqueta!r}: {resultado['motivo']}"
        return
    if fixture_id == "03_unidades_SI" and etiqueta == "Lymphocytes":
        # Linfocitos ABSOLUTOS (x10^9/L) con la misma etiqueta que el porcentaje: solo la unidad los distingue.
        # El resolutor no ve unidades; marca que la key exige unidad % y la Ola 2 debe descartar la fila.
        assert resultado["key"] == "lymphocyte_pct"
        assert resultado["requiere_porcentaje"] is True
        return
    if etiqueta in ADICIONALES_DE_08:
        # Sin key de las 36 (esperados.json de la Ola 0), pero marcador adicional desde la ronda 4: se reconoce para
        # leer su valor y nunca cae en una de las 36 keys.
        assert (resultado["key"], resultado["grupo"]) == (ADICIONALES_DE_08[etiqueta], "adicional"), resultado
        return
    assert resultado["key"] is None, f"{fixture_id} {etiqueta!r} no debe resolver: {resultado}"


# 08_colisiones: filas sin key de las 36 que son adicionales (pdf_golden2: «08: vldl, direct_bilirubin»).
ADICIONALES_DE_08 = {"Colesterol VLDL": "vldl", "Bilirrubina directa": "direct_bilirubin"}


@pytest.mark.parametrize(
    "fila", ETIQUETAS["fuera_de_la_verdad"] + ETIQUETAS["formas_de_pdf_parser"], ids=lambda fila: fila["etiqueta"]
)
def test_etiquetas_de_generadores_y_de_pdf_parser(fila):
    resultado = resolutor.resolver(fila["etiqueta"])
    assert resultado["key"] == fila["key"], resultado["motivo"]
    if "requiere_porcentaje" in fila:
        assert resultado["requiere_porcentaje"] is fila["requiere_porcentaje"]


@pytest.mark.parametrize("fila", ETIQUETAS["trampas"], ids=lambda fila: fila["etiqueta"])
def test_trampas(fila):
    resultado = resolutor.resolver(fila["etiqueta"])
    assert resultado["key"] == fila["key"], f"{fila['por_que']}: {resultado}"
    if fila["key"] is None:
        assert resultado["alias"] is None
        assert resultado["motivo"]


@pytest.mark.parametrize("fila", ETIQUETAS["auditoria_ola1"], ids=lambda fila: f"{fila['hallazgo']}-{fila['etiqueta']}")
def test_regresiones_auditoria_ola1(fila):
    """B1 muestra incompatible, B2 subpoblación celular, B3 alias corto que ocultaba un segundo analito."""
    resultado = resolutor.resolver(fila["etiqueta"])
    assert resultado["key"] == fila["key"], f"{fila['por_que']}: {resultado}"
    if fila["key"] is None:
        assert resultado["alias"] is None and not resultado["requiere_porcentaje"]


@pytest.mark.parametrize("etiqueta", ["Glucosa / BUN", "Creatinina / ALB"])
def test_alias_corto_cuenta_para_la_ambiguedad(etiqueta):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] is None
    assert resultado["motivo"].startswith("ambigua")
    assert len(resultado["candidatas"]) == 2


# Ronda 3 de la auditoría de la Ola 1: reglas generales de rechazo (docs/ingesta/carril_a_catalogo_loinc.md,
# «Reglas de rechazo»). Incluye todos los inputs del auditor de las rondas 1 y 2.
REGLA_1_SUBPOBLACION = [
    # auditor, rondas 1 y 2
    "Linfocitos CD-4 %", "Recuento de plaquetas inmaduras", "Linfocitos CD20+ %", "Linfocitos C.D.20+ %",
    "Monocitos CD14+ CD16+ %",
    # «CD» + número con cualquier escritura
    "Linfocitos CD20 %", "Linfocitos CD-20 %", "Linfocitos CD 20 %", "LINFOCITOS C.D.20 %", "linfocitos c-d-20",
    "Linfocitos cd4", "Lymphocytes CD19 %", "Monocitos CD14/CD16 %", "Lymphocytes (CD4) %", "Leucocitos CD45",
    "Neutrophils CD64", "Linfocitos T CD4/CD8", "Linfocitos B (CD19)", "Lymphocytes CD3+CD4+ %",
    "Linfocitos C D 56 %", "Linfocitos CD 4 positivos",
    # signo + o - que califica a un token
    "Linfocitos HLA-DR+ %", "Linfocitos DR+", "Linfocitos DR + %", "Monocitos DR- %", "Hemoglobina +",
    "Na+", "K+", "Glucosa / Ca++", "Neutrófilos (+)",
    # calificadores de subpoblación o fracción
    "Linfocitos positivos %", "Lymphocytes positive %", "Linfocitos doble negativos %", "Linfocitos naive %",
    "Lymphocytes naïve %", "Linfocitos vírgenes", "Linfocitos de memoria %", "Lymphocytes memory %",
    "Neutrófilos activados %", "Leucocitos activados", "Activated lymphocytes", "Neutrófilos inmaduros %",
    "Immature granulocytes", "Plaquetas inmaduras", "Plaquetas reticuladas", "Reticulated platelets",
    "Eritrocitos reticulados", "Subpoblaciones de linfocitos %", "Lymphocyte subsets %",
    "Fracción de plaquetas inmaduras (IPF)", "Plaquetas fracción inmadura", "Monocitos HLA DR %",
    # «abs»/«absoluto» con una key de porcentaje
    "Linfocitos abs.", "Linfocitos Abs. %", "Neutrófilos absolutos", "Neutrophils abs", "Lymphocytes absolute",
    "Recuento absoluto de linfocitos", "MONOCITOS ABSOLUTOS", "Monocytes, absolute",
]
REGLA_2_COMPUESTA = [
    # auditor, rondas 1 y 2
    "Glucosa / BUN", "Creatinina / ALB", "Glucosa / Ca ionizado", "Glucosa / Calcio ionizado",
    # alias corto o excluido como token en cualquier parte, con cada separador
    "GLUCOSA/CA IONIZADO", "glucosa-ca ionizado", "Ca ionizado / Glucosa", "Glucose / Ca ionized",
    "Glucosa / Ca iónico", "Glucosa y Ca", "Glucose and K", "Na, K", "Na; K; Cl", "Sodio & Potasio",
    "Glucosa + Creatinina", "Hb/Hto", "Hemoglobina-Hematocrito", "Hemoglobina / Hb A1c", "Glucosa / ALB / Crea",
    "TSH / T4L", "Glucosa, HbA1c", "Creatinine / BUN", "Colesterol total y HDL", "Colesterol HDL y LDL",
    "ALT / AST", "GPT-GOT", "Sodio y potasio", "Albumin, creatinine", "BUN/Crea", "Glucosa - K",
    "Colesterol total / TG", "Hemoglobina / Hto", "Na / K", "Hemoglobina gr/dL",
]
REGLA_3_AMBIGUA = [
    "Glucosa (Ca ionizado)", "Calcio corregido por albúmina", "Folato en glóbulos rojos", "Glucosa Creatinina",
    "Sodio Potasio", "Na K", "Albumin creatinine", "TSH T4 libre", "Linfocitos Monocitos %", "Glucose BUN",
]
CONTROLES_POSITIVOS = [
    ("Ca", "calcium"), ("CA", "calcium"), ("Calcio", "calcium"), ("Hemoglobina glicosilada", "hba1c"),
    ("Hemoglobina glicosilada (HbA1c)", "hba1c"), ("Hemoglobina glicosilada A1c", "hba1c"), ("Hb A1c", "hba1c"),
    ("Nitrógeno ureico (BUN)", "bun"), ("Potasio (K)", "potassium"), ("Sodio (Na)", "sodium"),
    ("Creatinina (Crea)", "creatinine"), ("Hemoglobina (Hb)", "hemoglobin"), ("GOT/AST", "ast"),
    ("GPT/ALT", "alt"), ("ALT-GPT", "alt"), ("RDW-CV", "rdw"), ("C-reactive protein", "crp"),
    ("25-OH Vitamina D", "vitamin_d_25oh"), ("25-HIDROXI VITAMINA D (D2+D3)", "vitamin_d_25oh"),
    ("Vitamina D 25-OH", "vitamin_d_25oh"), ("Colesterol LDL (calc)", "ldl"), ("Linfocitos %", "lymphocyte_pct"),
    ("Recuento de plaquetas", "platelets"), ("Transaminasa piruvica (GPT)", "alt"),
    ("Proteína C Reactiva Ultrasensible", "crp"), ("Amplitud de distribución eritrocitaria", "rdw"),
    ("Anticuerpos anti-peroxidasa tiroidea", "anti_tpo"), ("T4 libre", "free_t4"),
]


@pytest.mark.parametrize("etiqueta", REGLA_1_SUBPOBLACION)
def test_regla_1_subpoblacion_o_fraccion(etiqueta):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] is None, resultado
    assert resultado["alias"] is None and not resultado["requiere_porcentaje"]
    assert resolutor.ADVERTENCIA_SUBPOBLACION in resultado["advertencias"], resultado


@pytest.mark.parametrize("etiqueta", REGLA_2_COMPUESTA)
def test_regla_2_etiqueta_compuesta(etiqueta):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] is None, resultado
    assert resultado["alias"] is None and not resultado["requiere_porcentaje"]
    assert resolutor.ADVERTENCIA_COMPUESTA in resultado["advertencias"], resultado
    assert len(resultado["candidatas"]) >= 2


@pytest.mark.parametrize("etiqueta", REGLA_3_AMBIGUA)
def test_regla_3_ambiguedad_sin_separador(etiqueta):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] is None, resultado
    assert resultado["motivo"].startswith("ambigua")
    assert resultado["advertencias"], resultado


def test_alias_excluido_cuenta_como_otro_analito():
    """«Ca» ionizado es una exclusión de calcium, pero sigue nombrando un analito: nunca habilita a glucose."""
    resultado = resolutor.resolver("Glucosa / Ca ionizado")
    assert sorted(resultado["candidatas"]) == ["calcium", "glucose"]
    assert resolutor.resolver("Ca ionizado")["key"] is None


@pytest.mark.parametrize("etiqueta,key", CONTROLES_POSITIVOS)
def test_reglas_de_rechazo_no_tocan_controles_positivos(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] == key, resultado
    assert resolutor.ADVERTENCIA_SUBPOBLACION not in resultado["advertencias"]


@pytest.mark.parametrize("key,alias", _alias_por_key())
def test_ningun_alias_dispara_las_reglas_de_rechazo(key, alias):
    assert resolutor.marcador_subpoblacion(alias) is None
    rechazo = {resolutor.ADVERTENCIA_SUBPOBLACION, resolutor.ADVERTENCIA_COMPUESTA, resolutor.ADVERTENCIA_AMBIGUA}
    assert not rechazo & set(resolutor.resolver(alias)["advertencias"])


def test_validacion_rechaza_alias_de_subpoblacion():
    catalogo = _catalogo_minimo(aliases=["creatinina", "creatinina+"])
    with pytest.raises(ValueError, match="subpoblación"):
        resolutor.validar_catalogo(catalogo)


def test_compactar_une_calificadores_separados():
    assert resolutor._compactar(("linfocitos", "cd", "4", "%")) == ("linfocitos", "cd4", "%")
    assert resolutor._compactar(("linfocitos", "c", "d", "4")) == ("linfocitos", "cd4")
    assert resolutor._compactar(("hb", "a1c")) == ("hb", "a1c")
    assert resolutor._compactar(("vitamina", "d", "25", "oh")) == ("vitamina", "d25", "oh")


def test_folato_de_sangre_total_nunca_lleva_el_loinc_serico():
    for etiqueta in ("Folate whole blood", "Folato en sangre total", "Folate RBC"):
        assert resolutor.resolver(etiqueta)["key"] != "folate_serum"


def test_ambiguedad_no_resuelve_y_dice_por_que():
    resultado = resolutor.resolver("Albúmina / Creatinina")
    assert resultado["key"] is None
    assert sorted(resultado["candidatas"]) == ["albumin", "creatinine"]
    assert resultado["motivo"].startswith("ambigua")


def test_exclusion_dice_que_la_descarto():
    resultado = resolutor.resolver("Hemoglobina corpuscular media")
    assert resultado["key"] is None
    assert "hemoglobin" in resultado["motivo"] and "corpuscular" in resultado["motivo"]


def test_exclusion_global_dice_que_la_descarto():
    resultado = resolutor.resolver("Sodio urinario")
    assert resultado["key"] is None
    assert "urinario" in resultado["motivo"]


def test_porcentaje_explicito_no_exige_confirmar_unidad():
    assert resolutor.resolver("Linfocitos %")["requiere_porcentaje"] is False
    assert resolutor.resolver("Linfocitos")["requiere_porcentaje"] is True
    assert resolutor.resolver("Glucosa")["requiere_porcentaje"] is False


@pytest.mark.parametrize("etiqueta", ["", "   ", None, "...", "—"])
def test_etiqueta_vacia(etiqueta):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] is None and resultado["motivo"]


def test_normalizacion_tildes_mayusculas_y_puntuacion():
    assert resolutor.tokens("Ácido Úrico") == ("acido", "urico")
    assert resolutor.tokens("GOT/AST") == ("got", "ast")
    assert resolutor.tokens("LINF %") == ("linf", "%")
    assert resolutor.tokens("Linfocitos abs.") == ("linfocitos", "abs")
    assert resolutor.tokens("25-OH") == ("25", "oh")
    assert resolutor.normalizar("  Nitrógeno   ureico (BUN) ") == "nitrogeno ureico bun"
    for etiqueta in ("FOSFORO", "fósforo", "Fósforo.", "FÓSFORO:"):
        assert resolutor.resolver(etiqueta)["key"] == "phosphorus"


def test_alias_corto_solo_como_etiqueta_completa():
    assert resolutor.resolver("Hb")["key"] == "hemoglobin"
    assert resolutor.resolver("Hb fetal")["key"] is None
    assert resolutor.resolver("K")["key"] == "potassium"
    assert resolutor.resolver("CT")["key"] == "total_cholesterol"
    assert resolutor.resolver("CT scan")["key"] is None


def _catalogo_minimo(**marcador_extra) -> dict:
    base = {"key": "glucose", "grupo": "core", "aliases": ["glucosa"], "exclude_if_contains": []}
    return {"formato": resolutor.FORMATO_CATALOGO, "exclusiones_globales": ["orina"],
            "marcadores": [base, {"key": "creatinine", "grupo": "core", "aliases": ["creatinina"],
                                  "exclude_if_contains": [], **marcador_extra}]}


def test_validacion_rechaza_alias_en_dos_keys():
    catalogo = _catalogo_minimo(aliases=["creatinina", "Glucosa"])
    with pytest.raises(ValueError, match="dos keys"):
        resolutor.validar_catalogo(catalogo)


def test_validacion_rechaza_alias_bloqueado_por_su_exclusion():
    catalogo = _catalogo_minimo(aliases=["creatinina en orina"])
    with pytest.raises(ValueError, match="bloqueado"):
        resolutor.validar_catalogo(catalogo)


def test_validacion_rechaza_key_repetida():
    catalogo = _catalogo_minimo(key="glucose")
    with pytest.raises(ValueError, match="repetida"):
        resolutor.validar_catalogo(catalogo)


def test_catalogo_alternativo_por_ruta(tmp_path):
    ruta = tmp_path / "catalogo.json"
    ruta.write_text(json.dumps(_catalogo_minimo()), encoding="utf-8")
    assert resolutor.resolver("Creatinina", ruta)["key"] == "creatinine"
    assert resolutor.resolver("Hemoglobina", ruta)["key"] is None


# ---------------------------------------------------------------------------------------------------------
# Ronda 4 de la Ola 1 (orquesta/olas/ingesta/tareas/correccion_r4.md, carril A; auditoría r3: B2, B3 y M1).
# Cada lista trae los inputs del auditor o de la tarea, variantes propias (mayúsculas, puntuación, español e
# inglés) y controles positivos. Doc: docs/ingesta/carril_a_catalogo_loinc.md, «Ronda 4».
# ---------------------------------------------------------------------------------------------------------

def _none_con(etiqueta: str, advertencia: str | None = None, reason: str | None = None) -> dict:
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] is None, resultado
    assert resultado["alias"] is None and resultado["grupo"] is None and not resultado["requiere_porcentaje"]
    assert resultado["reason"] in resolutor.REASONS, resultado
    if advertencia is not None:
        assert advertencia in resultado["advertencias"], resultado
    if reason is not None:
        assert resultado["reason"] == reason, resultado
    return resultado


# (a) Separadores: cierra B3. Ningún alias cruza un separador.
R4_SEPARADORES_NONE = [
    # obligatorios
    "Hemoglobina; A1c", "Hb / A1c", "Hemoglobina + A1c", "Hemoglobin, A1c", "Hemoglobina — A1c", "Ind. SGOT/SGPT",
    # cada separador de la lista, pegado o con espacios, en mayúsculas y en inglés
    "HEMOGLOBINA;A1C", "hemoglobina/a1c", "Hemoglobina–A1c", "Hemoglobina – A1c", "Hemoglobina | A1c",
    "Hemoglobina : A1c", "Hemoglobina & A1c", "Hemoglobina y A1c", "Hemoglobin and A1c", "Hb ; HbA1c",
    "Hemoglobina—A1c", "HEMOGLOBIN / A1C",
    # combinados y con tres analitos
    "Glucosa / Creatinina / Albúmina", "Na, K, Cl", "Sodium, potassium and chloride", "Glucose; HbA1c; TSH",
    "ALT & AST & GGT", "Colesterol total y HDL y LDL", "Hemoglobin A1c / Glucose", "SGOT/SGPT", "Na; K / Cl",
    # además de la lista: guion simple con espacios a los dos lados, otras rayas, punto medio, viñeta, barra inversa
    "Hemoglobina - A1c", "Hemoglobina ‒ A1c", "Hemoglobina ― A1c", "Hemoglobina − A1c", "Hemoglobina · A1c",
    "Hemoglobina • A1c", "Hemoglobina \\ A1c", "Hemoglobina／A1c",
    # una parte es una razón o un índice
    "Indice SGOT/SGPT", "Relación AST:ALT", "Ratio BUN/Crea", "Rel. Alb/Crea", "IND. SGOT / SGPT",
    "(INR : International Normalized Ratio)",
    # los adicionales y los otros analitos del catálogo también cuentan como analito nombrado
    "Colesterol LDL / VLDL", "T4 libre / T4 total", "Vitamina B12 / Folato", "Urea / Nitrógeno Ureico",
    "Urea - Nitrógeno Ureico",
]
R4_GUION_SIMPLE_NO_SEPARA = [
    ("25-OH-Vitamina D", "vitamin_d_25oh"), ("ALT-GPT", "alt"), ("RDW-CV", "rdw"),
    ("25-OH-VITAMINA D", "vitamin_d_25oh"), ("alt-gpt", "alt"), ("Rdw-Cv", "rdw"),
    ("25-oh-vitamin d", "vitamin_d_25oh"),
    ("Vitamina D 25-OH", "vitamin_d_25oh"), ("Hb-A1c", "hba1c"), ("HDL-C", "hdl"), ("LDL-C", "ldl"),
    ("Anti-TPO", "anti_tpo"), ("C-reactive protein", "crp"), ("T4-libre", "free_t4"), ("Gamma-GT", "ggt"),
    ("Vitamina-B12", "vitamin_b12"),
]
R4_MISMA_KEY_EN_TODAS_LAS_PARTES = [
    ("GOT/AST", "ast"), ("AST/GOT", "ast"), ("GPT/ALT", "alt"), ("AST — GOT", "ast"), ("SGOT - AST", "ast"),
    ("Potasio / K", "potassium"), ("Sodio sérico:", "sodium"), ("Hemoglobina total:", "hemoglobin"),
    ("Glucosa: basal", "glucose"), ("Calcium, total", "calcium"), ("Glucose, fasting", "glucose"),
    ("25-HIDROXI VITAMINA D (D2+D3)", "vitamin_d_25oh"), ("25–OH vitamin D", "vitamin_d_25oh"),
    ("Hemoglobina glicosilada; A1c", "hba1c"), ("Proteína C reactiva / ultrasensible", "crp"), ("- Glucosa", "glucose"),
]
# Una abreviatura sola en una parte, o un alias que solo calza cruzando un separador: pregunta, no key.
R4_PARTE_SIN_CONFIRMAR = [
    ("TG / Tiroglobulina", "triglycerides"), ("PCR / ultrasensible", "crp"), ("RDW − CV", "rdw"),
    ("GOT / mitocondrial", "ast"), ("Hemoglobina / glicosilada", "hba1c"), ("Tiroxina / libre", "free_t4"),
    ("Fosfatasa / alcalina", "alkaline_phosphatase"), ("Bilirrubina / Total", "bilirubin"),
]


@pytest.mark.parametrize("etiqueta", R4_SEPARADORES_NONE)
def test_r4_separadores_etiqueta_compuesta(etiqueta):
    resultado = _none_con(etiqueta, resolutor.ADVERTENCIA_COMPUESTA, resolutor.REASON_COMPUESTA)
    assert resultado["motivo"].startswith("ambigua")


@pytest.mark.parametrize("etiqueta", R4_SEPARADORES_NONE[:6])
def test_r4_separadores_obligatorios_listan_las_candidatas(etiqueta):
    """Toda duda es una pregunta: «¿este valor es X o Y?»."""
    candidatas = resolutor.resolver(etiqueta)["candidatas"]
    esperadas = ["ast", "alt"] if "SGOT" in etiqueta else ["hemoglobin", "hba1c"]
    assert candidatas == esperadas


@pytest.mark.parametrize("etiqueta,key", R4_GUION_SIMPLE_NO_SEPARA + R4_MISMA_KEY_EN_TODAS_LAS_PARTES)
def test_r4_guion_simple_y_misma_key_siguen_resolviendo(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] == key, resultado
    assert resultado["reason"] is None


@pytest.mark.parametrize("etiqueta,candidata", R4_PARTE_SIN_CONFIRMAR)
def test_r4_parte_sin_confirmar_es_una_pregunta(etiqueta, candidata):
    resultado = _none_con(etiqueta, resolutor.ADVERTENCIA_AMBIGUA, resolutor.REASON_AMBIGUA)
    assert candidata in resultado["candidatas"]


def test_r4_partes():
    assert resolutor.partes("Hemoglobina; A1c") == (("hemoglobina",), ("a1c",))
    assert resolutor.partes("25-OH-Vitamina D") == (("25", "oh", "vitamina", "d"),)
    assert resolutor.partes("Glucosa - K") == (("glucosa",), ("k",))
    assert resolutor.partes("Colesterol total y HDL") == (("colesterol", "total"), ("hdl",))
    assert resolutor.partes("Sodio sérico:") == (("sodio", "serico"),)
    assert resolutor.tiene_separador("Hemoglobina-Hematocrito") and not resolutor.tiene_separador("Glucosa basal")


# (b) Signos: cierra B2. Un signo pegado a un token lo califica aunque después vengan más palabras.
R4_SIGNOS_NONE = [
    # obligatorios
    "TCR+ lymphocytes %", "TCR- lymphocytes %", "Linfocitos TCR+ circulantes %", "Neutrófilos MPO+ circulantes %",
    "MPO− neutrophils %",
    # ⁺ ⁻, mayúsculas, signo antes del token, raya pegada, español e inglés
    "TCR⁺ lymphocytes %", "MPO⁻ neutrophils %", "tcr+ LINFOCITOS", "Linfocitos TCR+ %", "MPO+ Neutrófilos",
    "Neutrophils MPO- total %", "Lymphocytes TCR− %", "Monocitos DR+ intermedios %", "Linfocitos -TCR %",
    "Linfocitos +TCR %", "MPO– neutrophils %", "TCR— lymphocytes", "Neutrófilos MPO+, %", "Linfocitos (TCR+) %",
    "Plaquetas CD61+ grandes", "Leucocitos+ totales", "Hemoglobina- A1c", "Hemoglobina -A1c",
]
# Ion aislado con su carga: pérdida aceptada (decisión 5 del usuario).
R4_IONES = ["Na⁺", "K⁺", "Ca⁺⁺", "Na+", "K +", "Ca2+", "Ion Na+", "Cl⁻"]


@pytest.mark.parametrize("etiqueta", R4_SIGNOS_NONE + R4_IONES)
def test_r4_signo_pegado_marca_subpoblacion(etiqueta):
    _none_con(etiqueta, resolutor.ADVERTENCIA_SUBPOBLACION, resolutor.REASON_SUBPOBLACION)


@pytest.mark.parametrize("etiqueta,key", [
    ("25-HIDROXI VITAMINA D (D2+D3)", "vitamin_d_25oh"), ("Vitamina D (D2+D3)", "vitamin_d_25oh"),
    ("ALT-GPT", "alt"), ("Colesterol LDL-C", "ldl"), ("Anti-TPO", "anti_tpo"), ("Pre-albúmina", None),
    ("Colesterol No-HDL", None), ("C-reactive protein", "crp"),
])
def test_r4_signo_pegado_por_los_dos_lados_no_califica(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] == key, resultado
    assert resolutor.ADVERTENCIA_SUBPOBLACION not in resultado["advertencias"]


# (c) M1: HLA con puntos o espacios -> None con «subpoblación».
R4_HLA = [
    "Linfocitos H.L.A.-DR %", "Linfocitos H. L. A. DR %", "Linfocitos H L A DR %", "Monocitos H.L.A. DR",
    "Lymphocytes H.L.A.-DR %", "linfocitos h.l.a.dr", "Neutrófilos H-L-A-DR %", "Linfocitos HLA–DR %",
    "Monocytes h l a dr %",
]


@pytest.mark.parametrize("etiqueta", R4_HLA)
def test_r4_hla_con_puntos_o_espacios(etiqueta):
    _none_con(etiqueta, resolutor.ADVERTENCIA_SUBPOBLACION, resolutor.REASON_SUBPOBLACION)


# (d) Etiquetas del fixture 09 (todas las celdas «Examen» del generador) y del 10.
@pytest.mark.parametrize(
    "fila", ETIQUETAS["ronda4_fixture_09"] + ETIQUETAS["ronda4_fixture_10"], ids=lambda fila: fila["etiqueta"]
)
def test_r4_etiquetas_de_los_fixtures_09_y_10(fila):
    resultado = resolutor.resolver(fila["etiqueta"])
    assert (resultado["key"], resultado["grupo"]) == (fila["key"], fila["grupo"]), f"{fila['por_que']}: {resultado}"
    if "reason" in fila:
        assert resultado["reason"] == fila["reason"], resultado


R4_VARIANTES_09 = [
    ("Fosf. Alcalina", "alkaline_phosphatase"), ("FOSF. ALCALINAS", "alkaline_phosphatase"),
    ("Fosf Alcalinas", "alkaline_phosphatase"), ("fosf.alcalina", "alkaline_phosphatase"),
    ("Fosfatasas alcalinas", "alkaline_phosphatase"), ("S.G.O.T.", "ast"), ("Sgot", "ast"), ("SGOT (AST)", "ast"),
    ("S.G.P.T.", "alt"), ("SGPT (ALT)", "alt"), ("NITRÓGENO UREICO", "bun"), ("N. Ureico", "bun"),
    ("Nitrógeno ureico (BUN)", "bun"), ("Colesterol LDL (Calculado)", "ldl"), ("LDL calculado", "ldl"),
    ("Col. LDL calc.", "ldl"), ("Colesterol LDL Friedewald", "ldl"), ("Col. VLDL calculado", "vldl"),
    ("VLDL Calculado", "vldl"), ("Neutrófilos Segmentados", "neutrophil_pct"),
    ("NEUTRÓFILOS (SEGMENTADOS)", "neutrophil_pct"), ("Neutrófilos Seg.", "neutrophil_pct"),
    ("HORMONA ESTIMULANTE DE LA TIROIDES (TSH)", "tsh"), ("Hormona Estimulante del Tiroides", "tsh"),
    ("T.S.H.", "tsh"), ("Tirotropina (TSH)", "tsh"), ("TIROXINA LIBRE (FT4)", "free_t4"),
    ("Tiroxina libre FT4", "free_t4"), ("T4 Libre", "free_t4"), ("25(OH) Vitamina D", "vitamin_d_25oh"),
    ("25-OH Vit. D", "vitamin_d_25oh"), ("VITAMINA D 25-OH", "vitamin_d_25oh"), ("Hb glicosilada", "hba1c"),
    ("HEMOGLOBINA GLICOSILADA A1C", "hba1c"), ("Hemoglobina Glicosilada (A1c)", "hba1c"),
]
R4_VARIANTES_09_NONE = [
    # «Urea» no es bun
    ("Urea", "otro_analito"), ("UREA", "otro_analito"), ("Urea sérica", "otro_analito"), ("Urea (g/L)", None),
    ("Nitrógeno ureico (urea)", "ambigua"), ("Urea / BUN", "etiqueta_compuesta"),
    # no-HDL
    ("Colesterol no HDL", None), ("Colesterol No - HDL", None), ("Non-HDL cholesterol", None),
    ("No-HDL colesterol", None),
    # «R.A.» es recuento absoluto
    ("R.A. Linfocitos", "recuento_absoluto"), ("R.A. Neutrófilos", "recuento_absoluto"),
    ("R. A. Linfocitos", "recuento_absoluto"), ("RA Neutrófilos", "recuento_absoluto"),
    ("Rcto. Abs. Linfocitos", "recuento_absoluto"), ("R.A. Monocitos", "recuento_absoluto"),
    ("r.a. linfocitos", "recuento_absoluto"), ("R.A.Neutrofilos", "recuento_absoluto"),
    ("Linfocitos R.A.", "recuento_absoluto"), ("R/A Linfocitos", "recuento_absoluto"),
    ("Recuento Absoluto Neutrófilos", "recuento_absoluto"),
    # razones e índices calculados
    ("Índice SGOT/SGPT", "etiqueta_compuesta"), ("Ind SGOT/SGPT", "etiqueta_compuesta"),
    ("Relación SGOT/SGPT", "etiqueta_compuesta"), ("FIB-4", None), ("Índice FIB 4", None), ("INDICE FIB-4", None),
    ("CKD-EPI", None), ("eGFR CKD-EPI", None), ("Creatinina CKD-EPI", None), ("VFG (CKD-EPI)", None),
    # resultado anterior
    ("Resultados Anteriores Creatinina (mg/dL)", "exclusion_global"), ("Creatinina previa", "exclusion_global"),
    ("Hemoglobina anterior", "exclusion_global"), ("Glucosa (resultado previo)", "exclusion_global"),
    ("Previous glucose", "exclusion_global"), ("Creatinina: resultado anterior", None),
]


@pytest.mark.parametrize("etiqueta,key", R4_VARIANTES_09)
def test_r4_variantes_de_las_filas_del_fixture_09(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] == key, resultado


@pytest.mark.parametrize("etiqueta,reason", R4_VARIANTES_09_NONE)
def test_r4_variantes_del_fixture_09_que_no_resuelven(etiqueta, reason):
    resultado = _none_con(etiqueta, reason=reason)
    if reason == resolutor.REASON_RECUENTO_ABSOLUTO:
        assert resolutor.ADVERTENCIA_SUBPOBLACION in resultado["advertencias"]
        assert "recuento absoluto" in resultado["motivo"]


@pytest.mark.parametrize("etiqueta,key", [
    ("Colesterol LDL Calculado", "ldl"), ("Colesterol VLDL Calculado", "vldl"), ("LDL calculado", "ldl"),
    ("Colesterol LDL (calc)", "ldl"), ("LDL-C calculated", "ldl"), ("Col. LDL calc.", "ldl"),
    ("Colesterol LDL Friedewald", "ldl"), ("VLDL CALCULADO", "vldl"),
])
def test_r4_metodo_calculado_anotado(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert (resultado["key"], resultado["metodo"]) == (key, "calculado"), resultado
    assert resolutor.ADVERTENCIA_CALCULADO in resultado["advertencias"]


@pytest.mark.parametrize("etiqueta", ["Colesterol LDL", "LDL directo", "Colesterol HDL", "Glucosa", "Colesterol VLDL"])
def test_r4_sin_metodo_calculado(etiqueta):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] and resultado["metodo"] is None
    assert resolutor.ADVERTENCIA_CALCULADO not in resultado["advertencias"]


# (e) Adicionales: grupo «adicional», LOINC null; nunca una de las 36 keys, ni al revés.
ADICIONALES = [marcador for marcador in CATALOGO["marcadores"] if marcador["grupo"] == "adicional"]


@pytest.mark.parametrize("key,alias", [(m["key"], a) for m in ADICIONALES for a in m["aliases"]])
def test_r4_alias_de_un_adicional_resuelve_con_su_grupo(key, alias):
    resultado = resolutor.resolver(alias)
    assert (resultado["key"], resultado["grupo"]) == (key, "adicional"), resultado
    assert resolutor.grupo_de(key) == "adicional"


@pytest.mark.parametrize("key,alias", [
    (m["key"], a) for m in CATALOGO["marcadores"] if m["grupo"] != "adicional" for a in m["aliases"]
])
def test_r4_alias_de_las_36_nunca_es_adicional(key, alias):
    resultado = resolutor.resolver(alias)
    assert resultado["key"] == key and resultado["grupo"] in ("core", "supplementary"), resultado


def test_r4_adicionales_cubren_unsupported_aliases_y_las_etiquetas_del_fixture_09():
    assert [m["key"] for m in ADICIONALES] == list(UNSUPPORTED_ALIASES)
    for marcador in ADICIONALES:
        assert marcador["loinc_code"] is None and marcador["loinc_verified"] is False
        assert marcador["loinc_candidates"] == [] and marcador["loinc_criterio"] is None
    for etiqueta, key in (("LDH", "ldh"), ("Proteinas Totales", "total_proteins"),
                          ("Bilirrubina Directa", "direct_bilirubin"), ("INR", "inr"),
                          ("Colesterol VLDL Calculado", "vldl")):
        assert resolutor.resolver(etiqueta)["key"] == key


R4_ADICIONALES_ETIQUETAS = [
    ("Vitamina B12", "vitamin_b12"), ("VITAMINA B 12", "vitamin_b12"), ("Ferritina sérica", "ferritin"),
    ("VLDL colesterol", "vldl"), ("BILIRRUBINA DIRECTA", "direct_bilirubin"),
    ("Bilirrubina indirecta", "indirect_bilirubin"), ("Tiempo de protrombina", "prothrombin_time"),
    ("TPO. Protrombina", "prothrombin_time"), ("Protrombina (%)", "prothrombin_pct"), ("Uremia", "uremia"),
    ("Proteínas totales", "total_proteins"), ("Deshidrogenasa láctica", "ldh"), ("HOMA-IR", "homa_ir"),
    ("HOMA (IR)", "homa_ir"), ("Insulina basal", "fasting_insulin"), ("Tiroxina (T4)", "total_t4"),
    ("T4 Total", "total_t4"), ("T4", "total_t4"),
]
# Lo que no debe ser nunca: «Bilirrubina Directa» no es bilirubin; «Vitamina B12» no es folate_serum; «T4 total»
# no es free_t4.
R4_ADICIONAL_NUNCA_PRINCIPAL = [
    ("Bilirrubina Directa", "bilirubin"), ("Vitamina B12", "folate_serum"), ("T4 total", "free_t4"),
    ("Tiroxina total", "free_t4"), ("Colesterol VLDL", "ldl"), ("Uremia", "bun"), ("Insulina basal", "glucose"),
    ("HOMA-IR", "glucose"), ("TPO. Protrombina", "anti_tpo"), ("Proteinas Totales", "albumin"),
]
R4_PRINCIPAL_NUNCA_ADICIONAL = [
    ("Bilirrubina Total", "bilirubin"), ("Folato", "folate_serum"), ("T4 libre", "free_t4"), ("FT4", "free_t4"),
    ("Tiroxina (T4) libre", "free_t4"), ("Colesterol LDL", "ldl"), ("Nitrógeno ureico", "bun"),
    ("Glucosa basal", "glucose"), ("Albúmina", "albumin"), ("Anticuerpos anti-TPO", "anti_tpo"),
]
R4_ADICIONALES_NONE = [
    "HOMA-B", "HOMA %B", "HOMA-S", "Insulina post carga", "Insulina", "Vitamina B12 activa",
    "Bilirrubina directa / total", "Tiempo de protrombina (INR)", "Tiempo de protrombina %", "LDH isoenzimas",
    "Proteínas totales en orina", "T4 L", "T4, libre", "Colesterol No-VLDL", "Vitamina B1", "Vitamina B6",
]


@pytest.mark.parametrize("etiqueta,key", R4_ADICIONALES_ETIQUETAS)
def test_r4_etiquetas_de_adicionales(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert (resultado["key"], resultado["grupo"]) == (key, "adicional"), resultado


@pytest.mark.parametrize("etiqueta,prohibida", R4_ADICIONAL_NUNCA_PRINCIPAL)
def test_r4_adicional_nunca_es_una_de_las_36(etiqueta, prohibida):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] != prohibida and resultado["key"] not in KEYS_PRINCIPALES
    assert resultado["grupo"] == "adicional", resultado


@pytest.mark.parametrize("etiqueta,key", R4_PRINCIPAL_NUNCA_ADICIONAL)
def test_r4_principal_nunca_es_adicional(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] == key and resultado["grupo"] in ("core", "supplementary"), resultado


@pytest.mark.parametrize("etiqueta", R4_ADICIONALES_NONE)
def test_r4_adicionales_que_no_resuelven(etiqueta):
    _none_con(etiqueta)


# (f) «Fosf. Alcalinas» (requisito 4 del usuario).
@pytest.mark.parametrize("etiqueta", [
    "Fosf. Alcalinas", "Fosf. Alcalina", "FOSF. ALCALINAS", "fosf alcalinas", "Fosf Alcalina", "Fosf.Alcalinas",
    "fosf. alcalinas:", "FOSF ALCALINA",
])
def test_r4_fosf_alcalinas(etiqueta):
    resultado = resolutor.resolver(etiqueta)
    assert (resultado["key"], resultado["grupo"]) == ("alkaline_phosphatase", "core"), resultado


@pytest.mark.parametrize("etiqueta", ["Fosf. Alcalina ósea", "Fosf. Alcalinas / LDH", "Fosf. Alcalina isoenzimas"])
def test_r4_fosf_alcalinas_respeta_exclusiones_y_separadores(etiqueta):
    _none_con(etiqueta)


# Común 2: un número que forma parte de la etiqueta nunca separa la etiqueta ni la cambia de analito.
R4_NUMEROS_DE_LA_ETIQUETA = [
    ("Tiroxina Libre (FT4)", "free_t4"), ("T4 libre (FT4)", "free_t4"), ("T4L", "free_t4"), ("FT4", "free_t4"),
    ("T4", "total_t4"), ("25-OH Vitamina D", "vitamin_d_25oh"), ("Vitamina D 25-OH", "vitamin_d_25oh"),
    ("Vitamina B12", "vitamin_b12"), ("Vitamina B 12", "vitamin_b12"), ("HbA1c", "hba1c"),
    ("Hemoglobina glicosilada A1c", "hba1c"), ("A1C", "hba1c"), ("Plaquetas x 10^3/µL", "platelets"),
    ("Recuento de plaquetas 10^3/µL", "platelets"), ("Eritrocitos x 10^6/µL", "rbc"), ("Leucocitos x10^9/L", "wbc"),
    ("Hormona Estimulante de la Tiroides (TSH)uUI/mL", "tsh"),
]
R4_NUMEROS_QUE_CAMBIAN_EL_ANALITO = [
    "Vitamina D3", "Vitamina D 3", "Vit D 3", "1,25-dihidroxi vitamina D", "1,25-(OH)2 Vitamina D", "T3", "FT3",
    "Hemoglobina A2", "Vitamina B1", "CD4", "Linfocitos x 10^3/µL",
]


@pytest.mark.parametrize("etiqueta,key", R4_NUMEROS_DE_LA_ETIQUETA)
def test_r4_numeros_de_la_etiqueta_resuelven_completos(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key


@pytest.mark.parametrize("etiqueta", R4_NUMEROS_QUE_CAMBIAN_EL_ANALITO)
def test_r4_numeros_que_cambian_el_analito(etiqueta):
    _none_con(etiqueta)


def test_r4_tokens_conservan_los_numeros_de_la_etiqueta():
    assert resolutor.tokens("Tiroxina Libre (FT4)") == ("tiroxina", "libre", "ft4")
    assert resolutor.tokens("Vitamina B12") == ("vitamina", "b12")
    assert resolutor.tokens("HbA1c") == ("hba1c",)
    assert resolutor.tokens("T4L") == ("t4l",)


# Común 1: toda respuesta sin key trae un motivo legible por máquina; con key, reason es None.
@pytest.mark.parametrize("etiqueta", [
    "", "Hemoglobina; A1c", "TCR+ lymphocytes %", "Linfocitos γδ %", "Sodio urinario", "Glucosa Creatinina",
    "Urea", "R.A. Linfocitos", "Hemoglobina corpuscular media", "Linfocitos TCR %", "Ac. Anti DNA",
])
def test_r4_reason_legible_por_maquina(etiqueta):
    _none_con(etiqueta)


def test_r4_reason_de_cada_regla():
    esperados = {
        "": resolutor.REASON_VACIA, "Linfocitos CD4 %": resolutor.REASON_SUBPOBLACION,
        "Linfocitos γδ %": resolutor.REASON_SIMBOLO, "Glucosa / K": resolutor.REASON_COMPUESTA,
        "Sodio urinario": resolutor.REASON_EXCLUSION_GLOBAL, "Glucosa Creatinina": resolutor.REASON_AMBIGUA,
        "Urea": resolutor.REASON_OTRO_ANALITO, "Linfocitos abs.": resolutor.REASON_RECUENTO_ABSOLUTO,
        "Hemoglobina corpuscular media": resolutor.REASON_EXCLUIDA,
        "Linfocitos TCR %": resolutor.REASON_CALIFICADOR, "Ac. Anti DNA": resolutor.REASON_SIN_ALIAS,
    }
    assert {etiqueta: resolutor.resolver(etiqueta)["reason"] for etiqueta in esperados} == esperados
    resuelta = resolutor.resolver("Glucosa")
    assert (resuelta["reason"], resuelta["grupo"], resuelta["candidatas"]) == (None, "core", ["glucose"])


# Endurecimiento de la ronda 4 (mismos principios; ante la duda None): exclusiones por raíz, letras de otros
# alfabetos, calificadores no neutros en la fórmula leucocitaria.
R4_EXCLUSIONES_POR_RAIZ = [
    "Leucocitos fecales", "Eritrocitos urinarios", "Leucocitos en líquidos",
    "Recuento de leucocitos en líquidos biológicos", "Glucosa en orinas", "Proteínas urinarias", "Sodio urinarios",
    "Creatinina urinaria 24 h", "Clearence de creatinina", "Glucosa en líquidos", "Leucocitos en heces",
    "Cloruro en fluido pleural",
]
R4_SIMBOLOS = ["Linfocitos γδ %", "Hemoglobina β", "γ-GT", "Linfocitos TCRαβ %", "Neutrófilos κ %", "Glucosa ß",
               "Hemoglobina Ω", "Linfocitos λ"]
R4_CALIFICADOR_EN_DIFERENCIAL = [
    "TCR + lymphocytes %", "Linfocitos TCR %", "Neutrófilos MPO %", "Linfocitos circulantes %",
    "Neutrófilos con granulación tóxica", "Linfocitos vacuolados", "Monocitos inflamatorios %", "Linfocitos + TCR",
    "TCR+lymphocytes %", "Eosinófilos / Linfocitos %",
]
R4_CONTROLES_DIFERENCIAL = [
    ("Linfocitos %", "lymphocyte_pct"), ("LINF %", "lymphocyte_pct"), ("Lymphocytes (%)", "lymphocyte_pct"),
    ("% Linfocitos", "lymphocyte_pct"), ("Linfocitos relativos %", "lymphocyte_pct"),
    ("Linfocitos en sangre %", "lymphocyte_pct"), ("Porcentaje de linfocitos", "lymphocyte_pct"),
    ("Monocitos (%)", "monocyte_pct"), ("Neutrophils (%)", "neutrophil_pct"),
    ("Neutrófilos segmentados %", "neutrophil_pct"), ("SEGMENTADOS", "neutrophil_pct"),
    ("Neutrófilos totales %", "neutrophil_pct"),
]


@pytest.mark.parametrize("etiqueta", R4_EXCLUSIONES_POR_RAIZ)
def test_r4_exclusiones_globales_por_raiz(etiqueta):
    _none_con(etiqueta, reason=resolutor.REASON_EXCLUSION_GLOBAL)


@pytest.mark.parametrize("etiqueta", R4_SIMBOLOS)
def test_r4_letras_de_otros_alfabetos_no_resuelven(etiqueta):
    _none_con(etiqueta)


@pytest.mark.parametrize("etiqueta", R4_CALIFICADOR_EN_DIFERENCIAL)
def test_r4_calificador_no_neutro_en_la_formula_leucocitaria(etiqueta):
    _none_con(etiqueta)


@pytest.mark.parametrize("etiqueta,key", R4_CONTROLES_DIFERENCIAL)
def test_r4_controles_de_la_formula_leucocitaria(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key


@pytest.mark.parametrize("etiqueta,key", [
    ("Gluco\u00adsa", "glucose"), ("Glu\u200bcosa", "glucose"), ("Urea nitrogen", "bun"),
    ("Blood urea nitrogen", "bun"), ("Hemoglobina glicosilada", "hba1c"), ("Calcio", "calcium"),
])
def test_r4_controles_de_normalizacion(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key


@pytest.mark.parametrize(
    "fila", ETIQUETAS["ronda4_auditoria_r3"], ids=lambda fila: f"{fila['hallazgo']}-{fila['etiqueta']}"
)
def test_r4_entradas_del_auditor_ronda_3(fila):
    """B2, B3, M1, tablas de variantes por regla y controles de hallazgos/auditoria_ola1_codex_a_r3.md."""
    resultado = resolutor.resolver(fila["etiqueta"])
    assert resultado["key"] == fila["key"], f"{fila['por_que']}: {resultado}"
    if fila["hallazgo"] in ("B2", "M1"):
        assert resolutor.ADVERTENCIA_SUBPOBLACION in resultado["advertencias"]
    if fila["hallazgo"] == "B3":
        assert resolutor.ADVERTENCIA_COMPUESTA in resultado["advertencias"]


def test_r4_validacion_rechaza_alias_que_cruza_un_separador():
    with pytest.raises(ValueError, match="cruza un separador"):
        resolutor.validar_catalogo(_catalogo_minimo(aliases=["creatinina", "creatinina / plasma"]))
    with pytest.raises(ValueError, match="cruza un separador"):
        resolutor.validar_catalogo(_catalogo_minimo(aliases=["creatinina y urea"]))


def test_r4_validacion_rechaza_grupo_desconocido_y_adicional_con_loinc():
    with pytest.raises(ValueError, match="grupo"):
        resolutor.validar_catalogo(_catalogo_minimo(grupo="otro"))
    with pytest.raises(ValueError, match="LOINC"):
        resolutor.validar_catalogo(_catalogo_minimo(grupo="adicional", loinc_code="2160-0", loinc_verified=False,
                                                    loinc_candidates=[], loinc_criterio=None))


def test_r4_validacion_rechaza_alias_bloqueado_por_una_raiz_global():
    catalogo = _catalogo_minimo(aliases=["creatinina", "creatininuria"])
    catalogo["exclusiones_globales_raices"] = ["creatininur"]
    with pytest.raises(ValueError, match="bloqueado"):
        resolutor.validar_catalogo(catalogo)


# Regla 8 extendida a todas las keys: fuera de sus alias, solo calificadores neutros (muestra, ayuno, método,
# unidades) y números. Otra palabra puede ser otro analito fuera del catálogo: pregunta, nunca la key conocida.
R4_OTRO_ANALITO_DESCONOCIDO = [
    # con separador (también los de la lista de la tarea)
    "Microalbúmina/Creatinina", "Proteínas/Creatinina", "Albumin/Globulin", "Creatinina / Cistatina C",
    "Glucosa / Fructosamina", "Tirotropina / T3", "Glucosa; Fructosamina", "Creatinine, cystatin C",
    "Glucosa y Fructosamina", "Colesterol total / Apo B", "Sodio | Litio", "Cortisol/Creatinina",
    # sin separador
    "Glucosa Fructosamina", "Tirotropina T3", "Creatinina Cistatina C", "Sodio Litio", "Albúmina Globulina",
    "Hemoglobina Haptoglobina", "Colesterol total Apo B", "Calcio PTH", "Plaquetas agregadas", "Eritrocitos crenados",
]
R4_CALIFICADORES_NEUTROS = [
    ("Glucosa: basal", "glucose"), ("Calcium, total", "calcium"), ("Glucose, fasting", "glucose"),
    ("Creatinine, serum", "creatinine"), ("Glucose, plasma", "glucose"), ("Glucosa en suero", "glucose"),
    ("Proteína C reactiva / ultrasensible", "crp"), ("Proteína C reactiva cuantitativa", "crp"),
    ("Glucosa (GOD-PAP)", "glucose"), ("Colesterol total (CHOD-PAP)", "total_cholesterol"),
    ("Creatinina (Jaffé)", "creatinine"), ("Creatinina enzimática", "creatinine"), ("HbA1c (HPLC)", "hba1c"),
    ("Hemoglobina (automatizado)", "hemoglobin"), ("Glucosa capilar", "glucose"),
    ("Creatinina en sangre total", "creatinine"), ("Nivel de glucosa", "glucose"), ("Glucosa (mg/dL)", "glucose"),
    ("Colesterol LDL, calculado", "ldl"), ("VLDL colesterol", "vldl"), ("Col. VLDL", "vldl"),
]
R4_TIEMPO_CONTROL_Y_OTRAS_MEDICIONES = [
    # tiempo: curva de glucosa u orina de 24 h
    "Glucosa 2h", "Glucosa 2 h", "Glucosa 120'", "Glucosa 75 g", "Creatinina 24 h", "Sodio 24 horas", "Potasio 24h",
    "Calcio 24 hrs", "Ácido úrico 24 h", "Glucose 2 hr",
    # control, contenido intracelular, razones escritas de otro modo
    "Tiempo de protrombina control", "INR control", "Glucosa control", "Potasio eritrocitario",
    "Sodio intracelular", "Proporción albúmina/globulina", "Cuociente albúmina/creatinina",
    "Cuociente Proteínas/Creatinina",
    # otras mediciones de lipoproteínas y de reticulocitos
    "Colesterol LDL oxidado", "LDL pequeñas y densas", "HDL subfracciones", "Partículas de LDL",
    "Triglicéridos postprandiales", "Triglicéridos post carga", "VCM reticulocitario",
]


@pytest.mark.parametrize("etiqueta", R4_OTRO_ANALITO_DESCONOCIDO)
def test_r4_otro_analito_desconocido_es_una_pregunta(etiqueta):
    resultado = _none_con(etiqueta)
    assert resultado["reason"] in (resolutor.REASON_CALIFICADOR, resolutor.REASON_AMBIGUA, resolutor.REASON_EXCLUIDA)


@pytest.mark.parametrize("etiqueta,key", R4_CALIFICADORES_NEUTROS)
def test_r4_calificadores_neutros_siguen_resolviendo(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] == key, resultado


@pytest.mark.parametrize("etiqueta", R4_TIEMPO_CONTROL_Y_OTRAS_MEDICIONES)
def test_r4_tiempo_control_y_otras_mediciones(etiqueta):
    _none_con(etiqueta)


def test_r4_neutros_no_nombran_analitos():
    """Ningún token neutro (tampoco los que lo son solo en su contexto) es alias de una key ni una exclusión global."""
    catalogo = resolutor.cargar_catalogo()
    neutros = (resolutor.NEUTROS_CALIFICADOR | resolutor.NEUTROS_JUNTOS | set(resolutor.LETRAS_DE_UNIDAD)
               | {"x", *resolutor.EXPONENTES_UNIDAD, *resolutor.SIGUEN_A_LA_X})
    alias = {token for m in catalogo["marcadores"] for a in m["aliases"] for token in resolutor.tokens(a)
             if (token,) in {resolutor.tokens(x) for x in m["aliases"]}}
    assert not alias & neutros
    globales = {tokens for texto in catalogo["exclusiones_globales"] for tokens in [resolutor.tokens(texto)]}
    assert not {(token,) for token in neutros} & globales


# Verificación final de la ronda 4 (sondeo adversario propio sobre 76a7240; mismos principios, ante la duda None).
# Cada lista: variantes nuevas por regla y controles que deben seguir resolviendo. Doc: «Verificación final».

# Regla 3: separa todo signo que no es letra, dígito ni espacio (salvo los que acompañan a un token). Antes, un
# separador fuera de la lista dejaba pasar el patrón de B3: «Hemoglobina ‖ A1c» -> hba1c.
R4F_SEPARADORES_FUERA_DE_LA_LISTA = [
    "Hemoglobina ‖ A1c", "Hb ⧸ A1c", "Hemoglobin ∣ A1c", "HEMOGLOBINA ¦ A1C", "Hemoglobina → A1c", "Hb = A1c",
    "Hemoglobina * A1c", "Hemoglobina、A1c", "Hb ・ A1c", "Hemoglobina ⁃ A1c", "Hemoglobin ± A1c", "Hb ⊕ HbA1c",
    "Glucosa ‖ Creatinina ‖ Albúmina", "Sodium ⧸ Potassium", "Hemoglobina ° A1c",
]
R4F_SEPARADORES_FUERA_DE_LA_LISTA_SIN_KEY = [
    # una parte sola no confirma la key del alias que cruzaría el signo
    ("T4 ‖ libre", "free_t4"), ("Urea ‖ Nitrogen", "bun"), ("Hemoglobina ‖ glicosilada", "hba1c"),
    ("Free ‖ T4", "free_t4"), ("Glycated ‖ hemoglobin", "hba1c"), ("Tiroxina T4 ‖ libre", "free_t4"),
    ("Amplitud de distribución ‖ eritrocitaria", "rdw"), ("Hb、glicada", "hba1c"),
]
R4F_SEPARADORES_CONTROLES = [
    # el «*» entre dígitos es un exponente; comillas, corchetes, llaves y «_» no separan
    ("Leucocitos x 10*3/uL", "wbc"), ("Plaquetas 10*9/L", "platelets"), ("Glucosa*", "glucose"),
    ("*Colesterol HDL", "hdl"), ("Tiroxina Libre «FT4»", "free_t4"), ('Hemoglobina glicosilada "A1c"', "hba1c"),
    ("Colesterol HDL [mg/dL]", "hdl"), ("Proteína C reactiva {hs}", "crp"), ("Ácido_úrico", "uric_acid"),
    ("Glucosa ’basal’", "glucose"),
]


@pytest.mark.parametrize("etiqueta", R4F_SEPARADORES_FUERA_DE_LA_LISTA)
def test_r4f_separadores_fuera_de_la_lista(etiqueta):
    _none_con(etiqueta, resolutor.ADVERTENCIA_COMPUESTA, resolutor.REASON_COMPUESTA)


@pytest.mark.parametrize("etiqueta,prohibida", R4F_SEPARADORES_FUERA_DE_LA_LISTA_SIN_KEY)
def test_r4f_alias_que_cruzaria_un_separador_fuera_de_la_lista(etiqueta, prohibida):
    resultado = _none_con(etiqueta)
    assert resultado["key"] != prohibida


@pytest.mark.parametrize("etiqueta,key", R4F_SEPARADORES_CONTROLES)
def test_r4f_signos_que_no_separan(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key


# Regla 3: un signo de los que acompañan a un token (punto, paréntesis, comillas, «^», «_»…) solo lo hace si lo toca;
# aislado entre espacios separa. Antes «Hemoglobina . A1c» o «Hemoglobina _ A1c» -> hba1c (el patrón de B3).
R4F_SIGNO_AISLADO = [
    "Hemoglobina . A1c", "Hb . A1c", "HEMOGLOBINA _ A1C", "Hemoglobina ^ A1c", "Hemoglobina ' A1c",
    'Hemoglobin " A1c', "Hemoglobina « A1c »", "Hemoglobina ( A1c )", "Hemoglobina .. A1c", "Glucosa . Creatinina",
]
R4F_SIGNO_AISLADO_SIN_KEY = [
    ("T4 . libre", "free_t4"), ("T4 _ libre", "free_t4"), ("Tiroxina ^ libre", "free_t4"),
    ("Hemoglobina . glicosilada", "hba1c"), ("Urea . nitrogen", "bun"),
    ("Fosfatasa _ alcalina", "alkaline_phosphatase"),
    ("Proteína C ' reactiva", "crp"), ("Colesterol . HDL", "hdl"),
]
R4F_SIGNO_QUE_TOCA_UN_TOKEN = [
    ("Hb. A1c", "hba1c"), ("Hb.A1c", "hba1c"), ("Hemoglobina (A1c)", "hba1c"),
    ("Fosf. Alcalinas", "alkaline_phosphatase"), ("Col. LDL calc.", "ldl"), ("Glucosa ( basal )", "glucose"),
    ("Colesterol HDL ( calc )", "hdl"), ("- Glucosa", "glucose"), ("Glucosa .", "glucose"),
    ("Ácido_úrico", "uric_acid"),
]


@pytest.mark.parametrize("etiqueta", R4F_SIGNO_AISLADO)
def test_r4f_signo_aislado_separa(etiqueta):
    _none_con(etiqueta, resolutor.ADVERTENCIA_COMPUESTA, resolutor.REASON_COMPUESTA)


@pytest.mark.parametrize("etiqueta,prohibida", R4F_SIGNO_AISLADO_SIN_KEY)
def test_r4f_alias_que_cruzaria_un_signo_aislado(etiqueta, prohibida):
    resultado = _none_con(etiqueta)
    assert resultado["key"] != prohibida


@pytest.mark.parametrize("etiqueta,key", R4F_SIGNO_QUE_TOCA_UN_TOKEN)
def test_r4f_signo_que_toca_un_token_no_separa(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key


# Regla 1: «±» y «∓» son signos como + y −. Antes «Linfocitos± %» o «Linfocitos (±) %» -> lymphocyte_pct.
R4F_SIGNO_MAS_MENOS = [
    "Linfocitos± %", "Linfocitos (±) %", "LINFOCITOS ± %", "Neutrófilos ∓ %", "±Linfocitos %", "Monocitos (∓)",
    "Lymphocytes± %", "Neutrophils (±)", "TCR± lymphocytes %", "Linfocitos DR± %",
]


@pytest.mark.parametrize("etiqueta", R4F_SIGNO_MAS_MENOS)
def test_r4f_signo_mas_menos_marca_subpoblacion(etiqueta):
    _none_con(etiqueta, resolutor.ADVERTENCIA_SUBPOBLACION, resolutor.REASON_SUBPOBLACION)


# Normalización: un diacrítico suelto («´», «¨», «¸», «˜»…) es un signo y separa; NFKD lo volvía un espacio. Antes
# «Hemoglobina ´ A1c» o «Hb ¨ A1c» -> hba1c (el patrón de B3).
R4F_DIACRITICO_SUELTO = [
    "Hemoglobina ´ A1c", "Hb ¨ A1c", "HEMOGLOBIN ´ A1C", "Hemoglobina ¸ A1c", "Hemoglobina ˜ A1c", "Hemoglobina ¯ A1c",
    "Hemoglobina˘A1c", "Glucosa ¨ Creatinina", "Hb ˝ A1c", "Hemoglobina ‾ A1c",
]
R4F_DIACRITICO_SUELTO_SIN_KEY = [
    ("Nitrógeno ´ ureico", "bun"), ("T4 ¨ libre", "free_t4"), ("Hemoglobina ´ glicosilada", "hba1c"),
    ("Fosfatasa ˜ alcalina", "alkaline_phosphatase"),
]
ACENTO = chr(0x301)  # tilde combinante: una vocal acentuada escrita en dos caracteres
R4F_TILDES_CONTROLES = [
    ("Fósforo", "phosphorus"), ("Fo" + ACENTO + "sforo", "phosphorus"),
    ("A" + ACENTO + "cido u" + ACENTO + "rico", "uric_acid"),
    ("Nitrógeno ureico", "bun"), ("Glucosa´", "glucose"), ("Proteína C reactiva", "crp"),
]


@pytest.mark.parametrize("etiqueta", R4F_DIACRITICO_SUELTO)
def test_r4f_diacritico_suelto_separa(etiqueta):
    _none_con(etiqueta, resolutor.ADVERTENCIA_COMPUESTA, resolutor.REASON_COMPUESTA)


@pytest.mark.parametrize("etiqueta,prohibida", R4F_DIACRITICO_SUELTO_SIN_KEY)
def test_r4f_alias_que_cruzaria_un_diacritico_suelto(etiqueta, prohibida):
    resultado = _none_con(etiqueta)
    assert resultado["key"] != prohibida


@pytest.mark.parametrize("etiqueta,key", R4F_TILDES_CONTROLES)
def test_r4f_tildes_siguen_resolviendo(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key


# Regla 8: un número suelto solo es neutro como potencia de diez de una unidad o si está en un alias de la key. Antes
# todo número era neutro: «Glucosa 50 g» (carga), «Glucosa 240'» (tiempo), «Glucosa 2» (serie) -> glucose;
# «Colesterol HDL-2» (subfracción) -> hdl; «Deshidrogenasa láctica 1» (isoenzima) -> ldh.
R4F_NUMEROS_SUELTOS = [
    "Glucosa 50 g", "Glucosa 100 g", "Glucosa 240'", "Glucosa 45'", "Glucosa 2", "Glucosa (2)", "GLUCOSE 300",
    "Colesterol HDL 2", "Colesterol HDL-2", "HDL cholesterol 3", "Colesterol LDL 1", "Deshidrogenasa láctica 1",
    "Fosfatasa alcalina 1", "Insulina basal 30'", "Vitamina D 1-OH", "Creatinina 2", "Sodio 2", "Plaquetas 2",
]
R4F_NUMEROS_CONTROLES = [
    ("Plaquetas x 10^3/µL", "platelets"), ("Plaquetas x 10³/µL", "platelets"), ("Leucocitos x10⁹/L", "wbc"),
    ("Eritrocitos (x10^12/L)", "rbc"), ("Recuento de plaquetas (x 10^3 /µL)", "platelets"),
    ("Leucocitos 10^9/L", "wbc"), ("25-OH Vit. D", "vitamin_d_25oh"), ("25–OH vitamin D", "vitamin_d_25oh"),
    ("Vitamina D 25", "vitamin_d_25oh"), ("Vitamina B 12", "vitamin_b12"),
]


@pytest.mark.parametrize("etiqueta", R4F_NUMEROS_SUELTOS)
def test_r4f_numero_suelto_no_es_neutro(etiqueta):
    _none_con(etiqueta, reason=resolutor.REASON_CALIFICADOR)


@pytest.mark.parametrize("etiqueta,key", R4F_NUMEROS_CONTROLES)
def test_r4f_potencia_de_diez_y_numeros_del_nombre(etiqueta, key):
    resultado = resolutor.resolver(etiqueta)
    assert resultado["key"] == key, resultado


# Regla 8: «D2» o «D3» solo es una fracción (25-OH D3); juntos son el total. Antes «Vitamina D (D3)» resolvía.
R4F_VITAMINA_D_UNA_FRACCION = [
    "Vitamina D (D3)", "Vitamina D, D3", "Vitamina D (D2)", "Vitamina D 25-OH (D3)", "Vitamina D 25-OH D2",
    "25-OH Vitamina D (D3)", "Vitamin D (D2)", "VITAMINA D TOTAL D3",
]
R4F_VITAMINA_D_TOTAL = [
    "Vitamina D (D2+D3)", "25-OH Vitamina D (D2 + D3)", "Vitamina D total (D2/D3)", "25-HIDROXI VITAMINA D (D2+D3)",
    "Vitamin D (D2 and D3)",
]


@pytest.mark.parametrize("etiqueta", R4F_VITAMINA_D_UNA_FRACCION)
def test_r4f_vitamina_d_con_una_sola_fraccion(etiqueta):
    _none_con(etiqueta)


@pytest.mark.parametrize("etiqueta", R4F_VITAMINA_D_TOTAL)
def test_r4f_vitamina_d_total_d2_d3(etiqueta):
    assert resolutor.resolver(etiqueta)["key"] == "vitamin_d_25oh"


# Regla 8: «g», «l» y «u» solo son neutras dentro de una unidad (unidas por una barra a otra unidad, a otra de esas
# letras o a la potencia de diez, y «g%»), y la «x» antes de «10», «mm3» o «µL». Antes «u» era neutra: «Creatinina U»
# (U de orina) -> creatinine; y «a»: «Hemoglobina A» (fracción HbA) -> hemoglobin. Una barra sin unidad al otro lado
# no hace de la letra una unidad: «Creatinina/U» es la U de orina.
R4F_LETRAS_SUELTAS = [
    "Creatinina U", "Creatinina (U)", "Sodio U", "Glucosa U", "Calcio U", "Albúmina U", "Creatinina en U",
    "Ácido úrico U", "Hemoglobina A", "Hemoglobina A %", "Hemoglobina G", "Glucosa X", "Creatinina L",
    "Creatinina/U", "Creatinina / U", "Sodio/U", "Hemoglobina / G", "Albúmina g/", "Glucosa / L", "Creatinina U/P",
    "Potasio (U)", "Leucocitos x 1000", "Linfocitos x mm3",
]
R4F_LETRAS_DE_UNIDAD_CONTROLES = [
    ("Hemoglobina (g/dL)", "hemoglobin"), ("Hemoglobina g/L", "hemoglobin"), ("Creatinina mg/L", "creatinine"),
    ("Fosfatasa alcalina U/L", "alkaline_phosphatase"), ("Fosfatasa alcalina (U / L)", "alkaline_phosphatase"),
    ("Potasio mEq/L", "potassium"), ("Sodio (mmol / L)", "sodium"), ("Leucocitos x 10^3/uL", "wbc"),
    ("Albúmina g/L", "albumin"), ("Sodio U / L", "sodium"), ("Creatinina (U/L)", "creatinine"),
    ("Hemoglobina g%", "hemoglobin"), ("Hemoglobina (g%)", "hemoglobin"), ("Glucosa mg%", "glucose"),
    ("Leucocitos x mm3", "wbc"), ("Recuento de leucocitos x mm3", "wbc"), ("Plaquetas x mm3", "platelets"),
    ("Eritrocitos x µL", "rbc"),
]


@pytest.mark.parametrize("etiqueta", R4F_LETRAS_SUELTAS)
def test_r4f_letra_suelta_no_es_neutra(etiqueta):
    _none_con(etiqueta, reason=resolutor.REASON_CALIFICADOR)


@pytest.mark.parametrize("etiqueta,key", R4F_LETRAS_DE_UNIDAD_CONTROLES)
def test_r4f_letras_de_una_unidad(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key


# Exclusiones: la hemoglobina en suero o plasma es hemoglobina libre (como «plasmática», que ya estaba) y HPLC o
# NGSP son de la HbA1c; las plaquetas en plasma son un recuento en plasma rico en plaquetas. «Cálculo» (renal) no
# es «calculado».
R4F_OTRA_MEDICION = [
    "Hemoglobina en plasma", "Hemoglobina sérica", "Plasma hemoglobin", "Hemoglobina (suero)", "Serum hemoglobin",
    "Hemoglobina (HPLC)", "Hemoglobina NGSP %", "Plaquetas en plasma", "Calcio en cálculo",
]
R4F_OTRA_MEDICION_CONTROLES = [
    ("Hemoglobina en sangre total", "hemoglobin"), ("Hemoglobina capilar", "hemoglobin"),
    ("Hemoglobina glicosilada (HPLC)", "hba1c"), ("HbA1c (NGSP)", "hba1c"), ("Plaquetas", "platelets"),
    ("Colesterol LDL (calc.)", "ldl"),
]


@pytest.mark.parametrize("etiqueta", R4F_OTRA_MEDICION)
def test_r4f_otra_medicion(etiqueta):
    _none_con(etiqueta)


@pytest.mark.parametrize("etiqueta,key", R4F_OTRA_MEDICION_CONTROLES)
def test_r4f_otra_medicion_controles(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key


# Normalización: todo carácter de formato invisible (categoría Cf, también las marcas de dirección) se quita antes de
# cortar en tokens; un superíndice es un exponente.
@pytest.mark.parametrize("etiqueta,key", [
    ("Hemo\u200eglobina", "hemoglobin"), ("Gluco\u2066sa", "glucose"), ("Hemoglobina\u200f; A1c", None),
    ("Creatinina\u2060 U", None), ("Leucocitos x 10\u00b3/\u00b5L", "wbc"), ("Linfocitos CD\u2074\u2075 %", None),
])
def test_r4f_normalizacion_de_invisibles_y_superindices(etiqueta, key):
    assert resolutor.resolver(etiqueta)["key"] == key
    assert resolutor.tokens("10\u00b3") == ("10", "3")
