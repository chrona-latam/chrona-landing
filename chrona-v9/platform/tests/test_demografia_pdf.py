from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import pdfplumber
import pytest

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "platform/tests/fixtures/pdf"
PROPIOS = ROOT / "platform/tests/fixtures/ingesta_c"
sys.path.insert(0, str(ROOT / "platform/backend"))
sys.path.insert(0, str(PROPIOS))

from demografia_pdf import detectar_identificadores, extraer_demografia
from generar_pdf import pdf_texto


@pytest.mark.parametrize("nombre", [
    "01_limpio", "02_abreviaturas", "03_unidades_SI", "04_dos_columnas",
    "05_multipagina", "06_escaneado", "07_trampas", "08_colisiones",
])
def test_demografia_fixtures_contra_truth(nombre):
    truth = json.loads((FIXTURES / "truth.json").read_text())[nombre]
    with pdfplumber.open(FIXTURES / f"{nombre}.pdf") as pdf:
        resultado = extraer_demografia([p.extract_text() for p in pdf.pages])
    # Decisión 1: estos fixtures no traen las dos fechas del encabezado.
    assert resultado["age"] is None
    assert resultado["age_reason"] in {"falta_fecha_nacimiento", "falta_fecha_toma", "fecha_formato_ambiguo"}
    assert resultado["sex"] == truth.get("sex")
    if "age" in truth:
        assert resultado["sex_reason"] is None


@pytest.mark.parametrize("caso", json.loads((PROPIOS / "demografia.json").read_text()))
def test_variantes_sinteticas_por_pdf(caso):
    with pdfplumber.open(io.BytesIO(pdf_texto([caso["text"]]))) as pdf:
        resultado = extraer_demografia([p.extract_text() for p in pdf.pages])
    assert resultado["age"] == caso["age"]
    assert resultado["edad_impresa"] == caso["edad_impresa"]
    assert resultado["sex"] == caso["sex"]


@pytest.mark.parametrize("paginas,motivo", [
    (["Edad: 51\nEdad: 52"], "falta_fecha_nacimiento"),
    (["Edad: 51", "Edad: 52"], "falta_fecha_nacimiento"),
    (["Edad: 51\nEdad: ?"], "falta_fecha_nacimiento"),
    (["Edad: 51\nF. Nac: 1980-03-15\nFecha toma: 2026-03-15"], "edad_discrepa_con_fechas"),
    (["F. Nac: 1980-03-15"], "falta_fecha_toma"),
    (["Fecha toma: 2026-03-15"], "falta_fecha_nacimiento"),
    (["F. Nac: 03/1980\nFecha toma: 2026-03-15"], "fecha_incompleta_o_invalida"),
    (["F. Nac: 15/03/8\nFecha toma: 2026-03-15"], "fecha_incompleta_o_invalida"),
    (["F. Nac: 31/02/1980\nFecha toma: 2026-03-15"], "fecha_incompleta_o_invalida"),
    (["Edad: 46\nF. Nac: 03/1980"], "fecha_incompleta_o_invalida"),
    (["F. Nac: 2026-03-15\nFecha toma: 1980-03-15"], "fechas_inconsistentes"),
    (["F. Nac: 1980-03-15\nFecha toma: 2026-03-15\nFecha toma: 2026-03-16"], "fechas_ambiguas"),
    (["F. Nac: 1980-03-15", "F. Nac: 1981-03-15"], "fechas_ambiguas"),
    (["F. Nac: 2000-02-29\nFecha toma: 2025-02-28"], "aniversario_bisiesto_requiere_revision"),
])
def test_edad_ambigua_o_fechas_insuficientes(paginas, motivo):
    resultado = extraer_demografia(paginas)
    assert resultado["age"] is None
    assert resultado["age_reason"] == motivo


@pytest.mark.parametrize("fecha,edad", [("2025-03-01", 25), ("2024-02-28", 23), ("2024-02-29", 24)])
def test_nacimiento_bisiesto(fecha, edad):
    assert extraer_demografia(f"F. Nac: 2000-02-29\nFecha toma: {fecha}")["age"] == edad


@pytest.mark.parametrize("texto,edad,motivo", [
    ("Date of birth: 05/10/1975\nCollection date: 07/08/2026",
     None, "fecha_formato_ambiguo"),
    ("Edad: 50\nDate of birth: 05/10/1975\nCollection date: 07/08/2026",
     None, "fecha_formato_ambiguo"),
    ("F. Nac: 05/10/1975\nFecha toma: 07/08/2026",
     None, "fecha_formato_ambiguo"),
    ("DOB: 12/01/1980\nCollection date: 06/15/2026",
     None, "fecha_formato_ambiguo"),
    ("DOB: 03/15/1980\nCollection date: 06/15/2026", 46, None),
    ("F. Nac: 15/03/1980\nFecha toma: 15/06/2026", 46, None),
    ("DOB: 05/10/1975\nCollection date: 2026-12-15", 51, None),
    ("DOB: 05/10/1975\nCollection date: 2026-01-15", 50, None),
    ("DOB: 01/01/1980\nCollection date: 01/01/2026", 46, None),
    ("DOB: 2000-02-29\nCollection date: 02/28/2025",
     None, "aniversario_bisiesto_requiere_revision"),
    ("DOB: 2000-02-29\nCollection date: 03/01/2025",
     None, "fecha_formato_ambiguo"),
    # Incluso dos fechas iguales ambiguas pueden referirse a días distintos.
    ("DOB: 05/10/1975\nCollection date: 05/10/2026",
     None, "fecha_formato_ambiguo"),
])
def test_b2_no_elige_convencion_de_fecha(texto, edad, motivo):
    with pdfplumber.open(io.BytesIO(pdf_texto([texto]))) as pdf:
        resultado = extraer_demografia([p.extract_text() for p in pdf.pages])
    assert resultado["age"] == edad
    assert resultado["age_reason"] == motivo


def test_repeticiones_identicas_y_fechas_coherentes():
    texto = "Edad: 46 Sexo: Female\nF. Nac: 1980-03-15\nFecha toma: 2026-03-15"
    resultado = extraer_demografia([texto, texto])
    assert resultado["age"] == 46
    assert resultado["age_reason"] is None
    assert resultado["sex"] == "female"
    assert resultado["sex_reason"] is None
    assert resultado["fecha_nacimiento"] == "1980-03-15"
    assert resultado["fecha_toma"] == "2026-03-15"


@pytest.mark.parametrize("paginas", [["Sexo: F\nSexo: M"], ["Sex: Female", "Sexo: Masculino"]])
def test_conflictos_de_sexo(paginas):
    resultado = extraer_demografia(paginas)
    assert resultado["sex"] is None
    assert resultado["sex_reason"] == "sexo_ambiguo"


@pytest.mark.parametrize("valor", ["Mujer", "Masculinidad", "Familiar", "F/M", "Male/Female", "?", "", "Médico"])
def test_sexo_no_se_reconoce_por_substring(valor):
    resultado = extraer_demografia(f"Sexo: {valor}")
    assert resultado["sex"] is None
    assert resultado["sex_reason"] == "sexo_formato_no_reconocido"


@pytest.mark.parametrize("valor", [
    "2026", "51.5", "51,5", "51/03/2026", "51-60 años", "51 a 60 años",
    "<51", "-51", "51 meses", "51a 14m", "51abc", "51 folio 123", "",
])
def test_no_recorta_un_token_invalido_a_edad(valor):
    resultado = extraer_demografia(f"Edad: {valor}")
    assert resultado["age"] is None
    assert resultado["age_reason"] == "falta_fecha_nacimiento"
    assert resultado["edad_impresa_reason"] == "edad_formato_no_reconocido"


@pytest.mark.parametrize("texto", [
    "Nombre: MARIA SINTETICA", "Paciente: M", "M", "Femenino", "Folio: 51",
    "RUT: 51.234.567-8", "Fecha: 14/03/2026", "Propiedad: 51", "Stage: 45",
    "Nota: Edad: 60 Sexo: M", "Referencia Edad: 60 Sexo: M",
    "Valores normales para 51 años", "Médico: M F",
    "Médico: EJEMPLO Edad: 51 Sexo: M",
    "Examen Resultado Unidad Referencia\nEdad: 51\nSexo: M",
])
def test_no_infiere_desde_nombre_folio_prosa_o_tabla(texto):
    resultado = extraer_demografia(texto)
    assert resultado["age"] is None
    assert resultado["sex"] is None


@pytest.mark.parametrize("texto,sexo", [
    ("Laboratorio Sintetico de Prueba\nNota: rango aplicable a pacientes mayores de\n"
     "65 años\nSexo: F\nExamen Resultado Unidad Referencia\nGlucosa 92 mg/dL 70-100", "female"),
    ("Indicaciones: ayuno de\n12 a\nSexo: F\nGlucosa 90", None),
    ("Nota: rango de referencia\n65 years\nSexo: F", "female"),
])
def test_b1_linea_suelta_no_es_edad_del_paciente(texto, sexo):
    with pdfplumber.open(io.BytesIO(pdf_texto([texto]))) as pdf:
        resultado = extraer_demografia([p.extract_text() for p in pdf.pages])
    assert resultado["age"] is None
    assert resultado["age_reason"] == "falta_fecha_nacimiento"
    assert resultado["edad_impresa"] is None
    assert resultado["sex"] == sexo
    assert resultado["sex_reason"] == (None if sexo else "sexo_no_encontrado")


@pytest.mark.parametrize("texto", [
    "Laboratorio Sintetico\nIntervalo validado para pacientes\nedad 65 años\n"
    "Sexo: F\nExamen Resultado Unidad Referencia\nGlucosa 92 mg/dL",
    "Reference interval applies to patients\nage 65\nSex: F\n"
    "Test Result Units Reference",
])
def test_b3_prosa_minuscula_no_es_edad(texto):
    with pdfplumber.open(io.BytesIO(pdf_texto([texto]))) as pdf:
        resultado = extraer_demografia([p.extract_text() for p in pdf.pages])
    assert resultado["age"] is None
    assert resultado["age_reason"] == "falta_fecha_nacimiento"
    assert resultado["edad_impresa"] is None
    assert resultado["sex"] == "female"
    assert resultado["sex_reason"] is None


@pytest.mark.parametrize("etiqueta", ["sexo masculino", "Sexo Masculino", "Sex Male"])
@pytest.mark.parametrize("paginas_intermedias", [[], [""]])
def test_b3_notas_despues_de_tabla_no_aportan_sexo(etiqueta, paginas_intermedias):
    paginas = ["Edad: 40\nExamen Resultado Unidad Referencia\nGlucosa 92 mg/dL"]
    paginas += paginas_intermedias + [f"Rango aplicable a personas de\n{etiqueta}"]
    with pdfplumber.open(io.BytesIO(pdf_texto(paginas))) as pdf:
        resultado = extraer_demografia(p.extract_text() for p in pdf.pages)
    assert resultado["age"] is None
    assert resultado["edad_impresa"] == 40
    assert resultado["sex"] is None
    assert resultado["sex_reason"] == "sexo_no_encontrado"


@pytest.mark.parametrize("etiqueta", ["edad 65", "Edad 65", "Age 65"])
def test_b3_notas_despues_de_tabla_no_aportan_edad(etiqueta):
    paginas = ["Sexo: F\nTest Result Units Reference\nGlucose 92 mg/dL",
               f"Intervalo validado para pacientes\n{etiqueta}"]
    with pdfplumber.open(io.BytesIO(pdf_texto(paginas))) as pdf:
        resultado = extraer_demografia([p.extract_text() for p in pdf.pages])
    assert resultado["age"] is None
    assert resultado["age_reason"] == "falta_fecha_nacimiento"
    assert resultado["edad_impresa"] is None
    assert resultado["sex"] == "female"
    assert resultado["sex_reason"] is None


@pytest.mark.parametrize("paginas,edad,sexo", [
    (["Edad 38\nSexo Femenino\nExamen Resultado Unidad Referencia"], 38, "female"),
    (["Age 45\nSex Female\nTest Result Units Reference"], 45, "female"),
    (["EDAD 38\nSEXO FEMENINO"], 38, "female"),
    (["Laboratorio Sintetico", "Edad 38\nSexo Femenino\nResultados"], 38, "female"),
    # Decisión 2: las páginas posteriores ya no aportan valores, ni con «:».
    (["Edad: 38\nResultados", "sexo: femenino"], 38, None),
])
def test_b3_conserva_encabezados_admitidos(paginas, edad, sexo):
    with pdfplumber.open(io.BytesIO(pdf_texto(paginas))) as pdf:
        resultado = extraer_demografia([p.extract_text() for p in pdf.pages])
    assert resultado["age"] is None
    assert resultado["edad_impresa"] == edad
    assert resultado["sex"] == sexo
    assert resultado["sex_reason"] == (None if sexo else "sexo_no_encontrado")


def test_campos_invalidos_no_se_ocultan_con_datos_validos():
    resultado = extraer_demografia("Edad: ?\nSexo: F\nSexo: ?\nF. Nac: 1980-01-01\nFecha toma: 2026-01-01")
    assert resultado["age"] is None
    assert resultado["sex"] is None


def test_fecha_informe_no_sustituye_fecha_de_toma():
    resultado = extraer_demografia("F. Nac: 1980-01-01\nFecha informe: 2026-01-01")
    assert resultado["age"] is None
    assert resultado["age_reason"] == "falta_fecha_toma"


@pytest.mark.parametrize("texto,nombre,rut,nacimiento", [
    ("Paciente: PERSONA SINTETICA CARRIL C", True, False, False),
    ("Nombre: PERSONA SINTETICA CARRIL C", True, False, False),
    ("Patient name: SYNTHETIC PERSON", True, False, False),
    ("RUT: 12.345.678-5", False, True, False),
    ("12345678-5", False, True, False),
    ("RUN: 12.345.678-K", False, True, False),
    ("Fecha de nacimiento: 2000-01-01", False, False, True),
    ("F. Nac: 2000-01-01", False, False, True),
    ("DOB: 2000-01-01", False, False, True),
    ("Glucosa 92 mg/dL\nEdad: 51 Sexo: F", False, False, False),
])
def test_solo_booleanos_para_identificadores(texto, nombre, rut, nacimiento):
    resultado = detectar_identificadores([texto])
    assert resultado == {
        "contains_direct_identifiers": nombre or rut or nacimiento,
        "name_detected": nombre, "rut_detected": rut,
        "birth_date_detected": nacimiento, "raw_text_retained": False,
    }
    assert all(type(v) is bool for v in resultado.values())


def test_ninguna_salida_retiene_identificadores_sinteticos():
    texto = "Nombre: PERSONA SINTETICA CARRIL C RUT: 12.345.678-5\nEdad: 38 Sexo: F F. Nac: 01/01/1988"
    with pdfplumber.open(io.BytesIO(pdf_texto([texto]))) as pdf:
        paginas = [p.extract_text() for p in pdf.pages]
    salida = json.dumps([extraer_demografia(paginas), detectar_identificadores(paginas)])
    for identificador in ["PERSONA SINTETICA CARRIL C", "12.345.678-5", "01/01/1988"]:
        assert identificador not in salida
    assert extraer_demografia(paginas)["fecha_nacimiento"] == "1988-01-01"


def test_entrada_vacia_y_generador_de_paginas():
    assert extraer_demografia([None, ""])["age"] is None
    assert extraer_demografia(iter(["Edad: 51", "Sexo: F"]))["sex"] == "female"
    assert not detectar_identificadores([])["contains_direct_identifiers"]


@pytest.mark.parametrize("rotulo", [
    "Fecha O.Atención", "Médico Jefe", "Responsable técnico", "Laboratory Supervisor",
    "Observaciones administrativas", "Área", "VALIDADO POR", "Sample Location",
])
def test_r4_c_rotulos_generales_terminan_campo(rotulo):
    texto = f"F. Nacimiento : 14/06/1985 Sexo: M {rotulo} : DATO SINTETICO"
    assert extraer_demografia(texto)["sex"] == "male"
    texto = f"Sex: Female {rotulo}: DATO SINTETICO"
    assert extraer_demografia(texto)["sex"] == "female"
    texto = f"Edad: 40 años 4 meses {rotulo}: DATO SINTETICO"
    assert extraer_demografia(texto)["edad_impresa"] == 40


@pytest.mark.parametrize("nota,campo", [
    ("VALORES APLICABLES A PACIENTES DE\nEDAD 65 AÑOS", "age"),
    ("RANGO PARA MUJERES DE\nEDAD 50", "age"),
    ("REFERENCIA EXCLUSIVA PARA\nSEXO MASCULINO", "sex"),
    ("VALORES SEGUN\nSEXO F", "sex"),
    ("REFERENCE APPLIES TO PATIENTS\nAGE 65", "age"),
    ("RANGES ONLY FOR\nSEX MALE", "sex"),
    ("Rango Valido Para Pacientes De\nEdad 70", "age"),
    ("Aplica A Pacientes De\nEdad 65 Años", "age"),
    ("Nota: valido para pacientes de\nSexo masculino", "sex"),
    ("Carta al paciente. Rango para\nSexo Femenino", "sex"),
    ("Rango aplicable a pacientes con\nEdad: 65", "age"),
    ("Intervalo validado en adultos de\nEdad: 65 años", "age"),
    ("Rango aplicable desde\nEdad: 65", "age"),
    ("Rango aplicable a\nsexo: masculino", "sex"),
    ("Referencia pediatrica -\nEdad: 10", "age"),
    ("Reference interval,\nSex: Male", "sex"),
    ("Adjusted by\n\nSEX: MALE", "sex"),
])
def test_r4_e_b4_inputs_auditor_y_variantes(nota, campo):
    otro = "Sexo: F" if campo == "age" else "Edad: 40"
    with pdfplumber.open(io.BytesIO(pdf_texto([nota + "\n" + otro]))) as pdf:
        resultado = extraer_demografia(p.extract_text() for p in pdf.pages)
    assert resultado[campo] is None
    assert resultado[f"{campo}_reason"] is not None
    if campo == "age":
        assert resultado["edad_impresa"] is None


@pytest.mark.parametrize("tabla", [
    "Analisis Valor Unidades", "Parametro Valor", "Examen Valor Unidades",
    "Analito Valor Unidades", "Examen Medida Resultado Referencia",
    "Unidad de\nMedida", "TEST RESULT UNITS REFERENCE", "Resultados",
    "Reference ranges", "Prueba Valores", "Análisis Unidades", "Examen Medida",
])
@pytest.mark.parametrize("nota", ["Sexo: Masculino", "SEX MALE", "sexo: masculino"])
def test_r4_e_b5_notas_no_completan_encabezado(tabla, nota):
    paginas = ["Edad: 40\n" + tabla + "\nGlucosa 92 mg/dL", "", nota]
    resultado = extraer_demografia(paginas)
    assert resultado["sex"] is None
    assert resultado["sex_reason"] == "sexo_no_encontrado"


@pytest.mark.parametrize("nota", [
    "Sexo: M", "Sex: Male", "SEXO MASCULINO", "SEX MALE",
    "Edad: 41", "Age: 41 years", "EDAD 41", "AGE 41",
])
def test_r4_e_notas_solo_pueden_producir_conflictos(nota):
    resultado = extraer_demografia(["F. Nac: 1985-03-03\nFecha toma: 2025-03-03\nEdad: 40 Sexo: F\nExamen Resultado", nota])
    campo = "sex" if nota.lower().startswith("sex") else "age"
    assert resultado[campo] is None
    assert resultado[f"{campo}_reason"] in {"edad_ambigua", "sexo_ambiguo"}


def test_r4_e_conector_no_se_propaga_a_otra_pagina():
    resultado = extraer_demografia(["Carta al paciente. Rango para", "Edad: 40 Sexo: F"])
    assert resultado["edad_impresa"] == 40
    assert resultado["sex"] == "female"


@pytest.mark.parametrize("nacimiento,toma,edad", [
    ("1985-06-14", "2025-03-03", 39),
    ("1985-06-14", "2025-06-13", 39),
    ("1985-06-14", "2025-06-14", 40),
    ("1985-06-14", "2025-06-15", 40),
    ("2000-12-31", "2026-01-01", 25),
    ("2025-03-03", "2025-03-03", 0),
    ("2000-02-29", "2024-02-29", 24),
    ("1980-03-15", "2026-03-14", 45),
])
def test_r4_a_edad_a_la_toma(nacimiento, toma, edad):
    resultado = extraer_demografia(f"DOB: {nacimiento}\nCollection date: {toma}")
    assert resultado["age"] == edad
    assert resultado["age_reason"] is None
    assert resultado["fecha_nacimiento"] == nacimiento
    assert resultado["fecha_toma"] == toma
    assert resultado["edad_impresa"] is None


@pytest.mark.parametrize("edad", [
    "Edad: 39", "EDAD : 39 años", "Edad 39", "Age: 39 years",
    "AGE 39 Y", "Age 39 y", "Edad: 39a 4m", "Edad: 39 años 2 meses",
])
def test_r4_a_sin_nacimiento_edad_impresa_solo_contrasta(edad):
    resultado = extraer_demografia("Fecha toma: 2025-03-03\n" + edad)
    assert resultado["age"] is None
    assert resultado["age_reason"] == "falta_fecha_nacimiento"
    assert resultado["edad_impresa"] == 39
    assert resultado["fecha_toma"] == "2025-03-03"


@pytest.mark.parametrize("edad", [
    "Edad: 40", "EDAD : 40 años", "Edad 40", "Age: 40 years",
    "AGE 40 Y", "Age 40 y", "Edad: 40a 4m", "Edad: 40 años 2 meses",
])
def test_r4_a_discrepancia_da_ambos_valores(edad):
    resultado = extraer_demografia("F. Nacimiento: 1985-06-14\nFecha toma: 2025-03-03\n" + edad)
    assert resultado["age"] is None
    assert resultado["age_reason"] == "edad_discrepa_con_fechas"
    assert resultado["edad_impresa"] == 40
    assert resultado["edad_calculada"] == 39
    assert resultado["age_candidatas"] == [39, 40]


@pytest.mark.parametrize("rotulo,valor", [
    ("Fecha Toma de Muestra", "03/03/25 8:12"),
    ("FECHA DE TOMA DE MUESTRA", "03/03/2025 08:12"),
    ("Fecha toma muestra", "03/03/25"),
    ("Fecha de toma", "03/03/2025"),
    ("Fecha extracción", "03-03-25 8:12:09"),
    ("Fecha muestreo", "03.03.2025 00:00"),
    ("Collection date", "2025-03-03T08:12:09"),
    ("Sample collection date", "2025-03-03 23:59:59"),
])
def test_r4_b_fecha_toma_con_y_sin_hora(rotulo, valor):
    texto = f"F. Nacimiento: 14/06/1985\n{rotulo}: {valor} Médico Jefe: FICTICIO"
    with pdfplumber.open(io.BytesIO(pdf_texto([texto]))) as pdf:
        resultado = extraer_demografia(p.extract_text() for p in pdf.pages)
    assert resultado["fecha_toma"] == "2025-03-03"
    assert resultado["fecha_toma_reason"] is None
    assert resultado["fecha_nacimiento"] == "1985-06-14"
    assert resultado["age"] == 39


@pytest.mark.parametrize("nacimiento,toma", [
    ("", "03/03/25 8:12"),
    ("", "03-03-25"),
    ("", "03.03.25 08:12:00"),
    ("", "29/02/00"),
    ("DOB: 1885-06-14\n", "03/03/25"),
    ("F. Nacimiento: 1900-01-01\n", "03/03/25 23:59"),
    ("F. NAC: 1925-03-03\n", "03/03/25"),
    ("Fecha de nacimiento: 01/01/1901\n", "31/12/26"),
])
def test_r4_b_siglo_ambiguo_no_usa_edad_impresa(nacimiento, toma):
    resultado = extraer_demografia(nacimiento + f"Collection date: {toma}\nEdad: 39")
    assert resultado["fecha_toma"] is None
    assert resultado["fecha_toma_reason"] == "siglo_ambiguo"
    assert resultado["age"] is None
    assert resultado["edad_impresa"] == 39


@pytest.mark.parametrize("hora", ["24:00", "8:60", "8:12:60", "-1:12", "8:1", "8:12 basura", "25:12:00", "8:12Z"])
def test_r4_b_hora_invalida_no_se_trunca(hora):
    resultado = extraer_demografia(f"DOB: 1985-06-14\nCollection date: 03/03/25 {hora}")
    assert resultado["fecha_toma"] is None
    assert resultado["fecha_toma_reason"] == "fecha_incompleta_o_invalida"
    assert resultado["age"] is None


@pytest.mark.parametrize("rotulo", [
    "Fecha Impresión", "Fecha de impresión", "Fecha Recepción", "Fecha Validación",
    "Fecha O.Atención", "Report date", "Fecha informe", "Resultado Anterior",
])
def test_r4_a_b_fechas_ajenas_no_sustituyen_toma(rotulo):
    resultado = extraer_demografia(f"F. Nacimiento: 1985-06-14\n{rotulo}: 2026-10-02\nEdad: 39")
    assert resultado["fecha_toma"] is None
    assert resultado["fecha_toma_reason"] == "falta_fecha_toma"
    assert resultado["age"] is None
    assert resultado["age_reason"] == "falta_fecha_toma"


@pytest.mark.parametrize("valor", ["03/04/25", "4/3/2025", "03-04-25", "04.03.2025", "05/10/25 8:12", "10/05/25", "01/12/2025", "12/01/25 08:12:00"])
def test_r4_b_fecha_ambigua_no_se_expone_aunque_edad_coincida(valor):
    resultado = extraer_demografia(f"DOB: 1980-01-01\nCollection date: {valor}")
    assert resultado["fecha_toma"] is None
    assert resultado["fecha_toma_reason"] == "fecha_formato_ambiguo"
    assert len(resultado["fecha_toma_candidatas"]) == 2
    assert resultado["age"] == 45  # Ambas lecturas dan el mismo entero.


@pytest.mark.parametrize("edad", ["Age 45 y", "AGE 45 Y", "Age: 45 y", "AGE : 45 Y", "Age 45y", "Age: 45y 2m", "Age: 45 y 11 months", "Age: 45 years"])
def test_r4_f_m8_y_con_fechas_y_sin_ellas(edad):
    resultado = extraer_demografia("DOB: 1980-03-03\nCollection date: 2025-03-03\n" + edad)
    assert resultado["age"] == 45
    assert resultado["edad_impresa"] == 45
    assert resultado["age_reason"] is None
    sin_fechas = extraer_demografia(edad)
    assert sin_fechas["age"] is None
    assert sin_fechas["edad_impresa"] == 45


@pytest.mark.parametrize("campo,rotulo,valor", [
    ("nacimiento", "F. Nacimiento", "1985-06-14"),
    ("nacimiento", "DOB", "1985-06-14"),
    ("nacimiento", "Date of birth", "14/06/1985"),
    ("nacimiento", "F. NAC", "1985-06-14"),
    ("toma", "Fecha toma", "2025-03-03"),
    ("toma", "Collection date", "2025-03-03"),
    ("toma", "Fecha Toma de Muestra", "03/03/25 8:12"),
    ("toma", "Sample collection date", "03/03/2025"),
])
def test_r4_a_b_fechas_posteriores_no_completan_encabezado(campo, rotulo, valor):
    cabecera = "Fecha toma: 2025-03-03" if campo == "nacimiento" else "F. Nacimiento: 1985-06-14"
    resultado = extraer_demografia([cabecera + "\nExamen Resultado", f"{rotulo}: {valor}"])
    assert resultado[f"fecha_{campo}"] is None
    assert resultado[f"fecha_{campo}_reason"] == f"falta_fecha_{campo}"
    assert resultado["age"] is None


@pytest.mark.parametrize("campo,raw", [
    ("Sexo: M", "M"), ("SEXO : M", "M"), ("sex: m", "m"), ("Sex: M", "M"),
    ("Sexo M", "M"), ("SEX M", "M"), ("Sexo : m", "m"), ("Sexo: M;", "M"),
])
def test_r4_d_m_sin_hm_conserva_letra_y_confirma(campo, raw):
    resultado = extraer_demografia(campo)
    assert resultado["sex"] == "male"
    assert resultado["sex_reason"] is None
    assert resultado["sex_raw"] == raw
    assert resultado["requiere_confirmacion"] == {"age": True, "sex": True, "fecha_nacimiento": True}


@pytest.mark.parametrize("texto", [
    "Formulario H/M\nSexo: M",
    "Sexo (H/M): M",
    "Sexo H / M : M",
    "Sex: M (H/M)",
    "Sexo: M\nOpciones: H (hombre) / M (mujer)",
    "H [ ] M [X]\nSexo: M",
    "[ ] H [X] M\nSexo: M",
    "SEX: M\nOptions: H, M",
    "Sexo: M\nLeyenda H / M",
    "Sexo: M Opciones: H M",
    "Sexo: M H [ ]",
    "Sexo: M\nH",
    "[ ]H [X]M\nSexo: M",
    "☐H ☑M\nSexo: M",
])
def test_r4_d_formulario_hm_no_asigna_masculino(texto):
    resultado = extraer_demografia(texto)
    assert resultado["sex"] is None
    assert resultado["sex_reason"] == "sexo_ambiguo_HM"
    assert resultado["sex_raw"] == "M"
    assert resultado["sex_candidatas"] == ["female", "male"]
    assert resultado["requiere_confirmacion"]["sex"] is True


@pytest.mark.parametrize("texto", [
    "", "Edad: 40", "Sexo: F", "F. Nacimiento: 1985-06-14",
    "DOB: 1980-01-01\nCollection date: 2025-01-01",
    "Sexo: M\nSexo: F", "Sexo: M\nOpciones: H/M",
    "Nombre: PERSONA FICTICIA RUT: 11.111.111-1\nFecha toma: 2025-03-03",
])
def test_r4_d_confirmacion_siempre_incluso_ausencia_o_conflicto(texto):
    assert extraer_demografia(texto)["requiere_confirmacion"] == {
        "age": True, "sex": True, "fecha_nacimiento": True,
    }


@pytest.mark.parametrize("rotulo", [
    "F. Nacimiento", "F. NAC", "Fecha Nacimiento", "Fecha de nacimiento",
    "Date of birth", "DOB", "f. nacimiento", "FECHA DE NACIMIENTO",
])
def test_r4_d_nacimiento_solo_iso_sin_nombres_rut_o_logs(rotulo, caplog, capsys):
    texto = f"Nombre: PERSONA SINTETICA RUT: 12.345.678-5\n{rotulo}: 14/06/1985 Sexo: M"
    resultado = extraer_demografia(texto)
    assert resultado["fecha_nacimiento"] == "1985-06-14"
    assert resultado["fecha_nacimiento_reason"] is None
    assert resultado["requiere_confirmacion"]["fecha_nacimiento"] is True
    serializado = json.dumps(resultado)
    for prohibido in ("PERSONA SINTETICA", "12.345.678-5", "14/06/1985", rotulo):
        assert prohibido not in serializado
    assert not caplog.records
    assert capsys.readouterr() == ("", "")


@pytest.mark.parametrize("linea", [
    "Hemoglobina g/dL 15.1", "Hormona Estimulante de la Tiroides (TSH) 1.85",
    "Método: HPLC", "Laboratory: CHEMISTRY", "Referencia: hombres",
    "Nombre: HERNAN FICTICIO", "Hemograma", "ID: MH123",
])
def test_r4_d_no_infiere_hm_de_substrings(linea):
    resultado = extraer_demografia("Sexo: M\n" + linea)
    assert resultado["sex"] == "male"
    assert resultado["sex_reason"] is None


def test_r4_g_fixture_09_completo_con_trampas():
    with pdfplumber.open(PROPIOS / "09_formato_unidad_primero.pdf") as pdf:
        assert len(pdf.pages) == 9
        resultado = extraer_demografia(p.extract_text() for p in pdf.pages)
    assert resultado == {
        "age": 39, "age_reason": None, "age_candidatas": [],
        "edad_impresa": None, "edad_impresa_reason": "edad_no_encontrado", "edad_calculada": 39,
        "sex": "male", "sex_reason": None, "sex_raw": "M", "sex_candidatas": [],
        "fecha_toma": "2025-03-03", "fecha_toma_reason": None, "fecha_toma_candidatas": [],
        "fecha_nacimiento": "1985-06-14", "fecha_nacimiento_reason": None, "fecha_nacimiento_candidatas": [],
        "requiere_confirmacion": {"age": True, "sex": True, "fecha_nacimiento": True},
    }


@pytest.mark.parametrize("linea", [
    "Tiroxina Libre (FT4) ng/dL 1.21", "T4 libre (FT4) ng/dL 1.21",
    "T4L ng/dL 1.21", "25-OH-Vitamina D ng/mL 27.3", "Vitamina B12 pg/mL 400",
    "Hemoglobina glicosilada A1c % 5.2", "Eritrocitos x 10^6/µL 5.12",
    "Leucocitos 10^3/µL 7.4", "Plaquetas x10^9/L 250", "Free T4 ng/dL 1.21",
    "GLYCATED HEMOGLOBIN (A1c) % 5.2", "Red blood cells x 10^6/uL 5.12",
])
def test_r4_comun2_numeros_de_etiqueta_unidad_no_son_demografia(linea):
    for texto in (linea, "Examen Medida Resultado Referencia\n" + linea):
        resultado = extraer_demografia(texto)
        assert resultado["age"] is None
        assert resultado["edad_impresa"] is None
        assert resultado["sex"] is None
        assert resultado["fecha_toma"] is None
        assert resultado["fecha_nacimiento"] is None
        assert resultado["age_reason"] == "falta_fecha_nacimiento"
    cabecera = "F. Nacimiento: 14/06/1985 Sexo: M\nFecha toma: 03/03/25 8:12"
    resultado = extraer_demografia(cabecera + "\nExamen Medida Resultado\n" + linea)
    assert resultado["age"] == 39
    assert resultado["sex"] == "male"
    assert resultado["fecha_toma"] == "2025-03-03"


@pytest.mark.parametrize("token", ["FT4", "T4", "T4L", "25-OH", "B12", "A1c", "x 10^6/µL", "10^3/µL", "x10^9/L"])
def test_r4_comun2_token_de_analito_tampoco_es_edad_impresa(token):
    resultado = extraer_demografia("DOB: 1985-06-14\nCollection date: 2025-03-03\nAge: " + token)
    assert resultado["edad_impresa"] is None
    assert resultado["edad_impresa_reason"] == "edad_formato_no_reconocido"
    assert resultado["age"] is None
    assert resultado["age_reason"] == "edad_formato_no_reconocido"


@pytest.mark.parametrize("trampa", [
    "Fecha Impresión: 2 de octubre de 2026",
    "Resultado Anterior: 11/09/24 09:05",
    "Fecha Recepción: 03/03/25 15:09",
    "Fecha Validación: 04/03/25 16:18",
    "Fecha O.Atención: 03/03/25",
    "Nota: aplicable a mayores de 18 años",
    "Adulto (>=20 años)",
    "Reference: adults aged 18 years and over",
])
def test_r4_g_trampas_no_crean_ni_cambian_fechas(trampa):
    vacio = extraer_demografia(trampa)
    assert vacio["age"] is None
    assert vacio["edad_impresa"] is None
    assert vacio["fecha_toma"] is None
    assert vacio["fecha_nacimiento"] is None
    texto = "F. Nacimiento : 14/06/1985 Sexo: M Fecha O.Atención : 03/03/25\n"
    texto += "Fecha Toma de Muestra : 03/03/25 8:12 Médico Jefe: Dr. Sintetico\n" + trampa
    resultado = extraer_demografia(texto)
    assert resultado["age"] == 39
    assert resultado["fecha_toma"] == "2025-03-03"
    assert resultado["fecha_nacimiento"] == "1985-06-14"
    assert resultado["sex"] == "male"


@pytest.mark.parametrize("rotulo,valor", [
    ("F. Nacimiento", "1885-06-14"), ("DOB", "1885-06-14"),
    ("Date of birth", "14/06/1885"), ("F. NAC", "?"),
    ("Fecha toma", "2125-03-03"), ("Collection date", "2125-03-03"),
    ("Fecha Toma de Muestra", "03/03/2125 8:12"), ("Sample collection date", "?"),
])
def test_r4_b_e_conflicto_posterior_retira_siglo_dependiente(rotulo, valor):
    if rotulo in {"F. Nacimiento", "DOB", "Date of birth", "F. NAC"}:
        texto = "DOB: 1985-06-14\nFecha toma: 03/03/25"
        campo = "toma"
    else:
        texto = "DOB: 14/06/85\nFecha toma: 2025-03-03"
        campo = "nacimiento"
    resultado = extraer_demografia([texto + "\nExamen Resultado", f"{rotulo}: {valor}"])
    assert resultado[f"fecha_{campo}"] is None
    assert resultado[f"fecha_{campo}_reason"] == "siglo_ambiguo"
    assert len(resultado[f"fecha_{campo}_candidatas"]) == 2
    assert resultado["age"] is None
