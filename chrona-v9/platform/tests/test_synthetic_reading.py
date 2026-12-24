"""Regression checks for the public V9 exercise. Only fictional measurements."""
import pytest
import lector_filas
import real_reading_demo as reading
import server
from _authenticated_client import AuthenticatedClient


@pytest.mark.parametrize("raw,kind,low,high", [
    ("Menor o igual a 200", "hasta", None, "200"),
    ("MAYOR O IGUAL A 40", "desde", "40", None),
    ("menor o igual a 4,5", "hasta", None, "4,5"),
    ("Mayor que 50", "mayor_a", "50", None),
    ("Menor a 200", "menor_a", None, "200"),
])
def test_one_sided_lab_reference(raw,kind,low,high):
    assert lector_filas.tipo_y_limites(raw)==(kind,low,high)
    for limit in (raw,f"({raw})"):
        read=lector_filas.leer_filas([f"Colesterol total 204 mg/dL {limit} H"])
        assert len(read)==1
        assert read[0].valor=="204" and read[0].referencia==raw
        assert read[0].bandera=="H"


def test_synthetic_guided_exercise(monkeypatch):
    monkeypatch.setattr(server, "EXAMPLE_DEMO", True)
    demo=AuthenticatedClient(server.app)
    manifest=demo.get("/api/demo-case/reading").json()
    assert manifest["synthetic"] is True and len(manifest["pages"])==6
    newest=server.complete_example_case()['entries'][-1]
    assert manifest["person"]["lab_date"]==newest["labDate"]
    rows=demo.post("/api/demo-case/reading/extract",json={}).json()["rows"]
    assert len(rows)==36 and not any(r["confirmed"] for r in rows)
    payload={"demographics_confirmed":True,"rows":[dict(row,confirmed=True) for row in rows]}
    output=demo.post("/api/demo-case/reading/confirm",json=payload).json()
    check=output['control_check']
    assert check["expected"]==check['accounted_for']==36
    assert not (check['missing'] or check['additional'] or check['different'])
    expected={k:r['value'] for k,r in {**newest['biomarkers'],**newest['supplementary']}.items() if k!='crp'}
    assert output['inputs']['biomarkers']==expected
    assert len(output['excluded'])==1
    assert output['excluded'][0]['reason']=='metodo_pcr_no_confirmado'
    assert output['analysis']==server.analyze(output['inputs'])
    report=demo.get("/api/demo-case/reading/report.pdf")
    assert report.content==reading.report_bytes()
    assert demo.get("/api/demo-case/reading/pages/6.png").content.startswith(b"\x89PNG")
    assert demo.get("/api/demo-case/reading/pages/7.png").status_code==404
    monkeypatch.setattr(server, "EXAMPLE_DEMO", False)
    regular=AuthenticatedClient(server.app)
    assert regular.get("/api/demo-case/reading").status_code==404


def test_flag_after_range_needs_explicit_marker_and_no_previous_result():
    control = 'Colesterol total 204 mg/dL (Menor o igual a 200)'
    for line in (control, control+' [188 20/03/24] H',control+' H Método',control+' *'):
        assert lector_filas.leer_filas([line])[0].bandera is None
    assert lector_filas.leer_filas([control+' H'])[0].bandera=='H'
