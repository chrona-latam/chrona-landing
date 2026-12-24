import json
import math
import sys
from pathlib import Path

from _authenticated_client import AuthenticatedClient as TestClient

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'platform/backend'))
from chrona_age_clock import REQUIRED, evaluate_chrona_age, evaluate_chrona_age_internal
from server import app

CASES = json.loads((Path(__file__).parent / 'fixtures/chrona_age_synthetic.json').read_text())['cases']


@pytest.mark.parametrize('case', CASES)
def test_equivalence_original_frozen_clock(case):
    result = evaluate_chrona_age_internal(case['age'], case['sex'], case['biomarkers'])
    for actual, expected in [('age', 'edad_reloj'), ('acceleration', 'aceleracion'), ('score', 'score'), ('risk_5y', 'F5')]:
        assert abs(result[actual] - case['expected'][expected]) < 1e-6
    assert result['status'] == 'disponible'
    assert abs(result['delta'] - (case['expected']['edad_reloj'] - case['age'])) < 1e-6
    public = evaluate_chrona_age(case['age'], case['sex'], case['biomarkers'])
    assert 'score' not in public and 'risk_5y' not in public
    assert {key: public[key] for key in ('age', 'acceleration', 'display_age')} == {
        key: result[key] for key in ('age', 'acceleration', 'display_age')}


@pytest.mark.parametrize('field', REQUIRED)
@pytest.mark.parametrize('invalid', [None, 0, -1, math.nan, math.inf])
def test_no_imputation(field, invalid):
    case = CASES[0]
    result = evaluate_chrona_age(case['age'], case['sex'], {**case['biomarkers'], field: invalid})
    assert result['status'] == 'no calculable'
    assert result['missing'] == [field]
    assert result['age'] is None


def test_unit_errors_and_demo_profiles():
    case = CASES[0]
    unconfirmed = evaluate_chrona_age(case['age'], case['sex'], case['biomarkers'], {'alt': 'unidad'})
    assert unconfirmed['status'] == 'no calculable'
    assert unconfirmed['missing'] == [] and unconfirmed['unit_unconfirmed'] == ['alt']
    with TestClient(app) as client:
        profiles = client.get('/api/profiles').json()
        results = [client.post('/api/analyze', json=p).json() for p in profiles]
    assert any(r['chrona_age']['status'] == 'disponible' for r in results)
    assert all({'chrona_age', 'chrona', 'phenoage'} <= r.keys() for r in results)
