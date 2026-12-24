"""Evaluador autónomo del modelo D1 congelado; únicamente parámetros agregados."""
import json
import math
from pathlib import Path

MODEL_PATH = Path(__file__).resolve().parents[2] / 'chrona_age/modelo/reloj_D1.json'
MODEL = json.loads(MODEL_PATH.read_text(encoding='utf-8'))
REQUIRED = tuple(MODEL['preprocesamiento']['marcadores'])
LABEL = 'Investigacional · calibrado con población chilena (ENS 2016-2017) · validación interna, sin validación externa'
# Cantidades internas del modelo: el puntaje lineal y el riesgo a 5 años (desenlace D1,
# mortalidad) se usan para calcular la edad del reloj, pero no salen en la API (auditoría I-3).
INTERNAL_KEYS = ('score', 'risk_5y')


def _valid(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and value > 0


def evaluate_chrona_age_internal(age, sex, biomarkers, unit_errors=None):
    """Exige siete valores positivos finitos y unidades confirmadas; no imputa.

    Devuelve también ``score`` y ``risk_5y``; solo para el test de equivalencia.
    """
    unit_errors = unit_errors or {}
    unit_unconfirmed = [key for key in REQUIRED if key in unit_errors]
    missing = [key for key in REQUIRED if key not in unit_errors and not _valid(biomarkers.get(key))]
    result = dict(status='no calculable', missing=missing, unit_unconfirmed=unit_unconfirmed,
                  age=None, delta=None, acceleration=None, display_age=None, out_of_model_range=[],
                  label=LABEL, needs_clinical_review=True)
    if missing or unit_unconfirmed:
        return result
    if not _valid(age) or sex not in ('female', 'male'):
        raise ValueError('Edad y sexo de referencia requeridos')
    female = int(sex == 'female')
    p = MODEL['preprocesamiento']
    b = MODEL['gompertz']['coef']
    score = b['edad'] * age + b['mujer'] * female
    out_of_model_range = []
    for key in REQUIRED:
        lo, hi = p['winsor_lim'][key]
        if not lo <= biomarkers[key] <= hi:
            out_of_model_range.append(dict(field=key, value=biomarkers[key], limits=[lo, hi],
                                           side='below' if biomarkers[key] < lo else 'above'))
        value = min(hi, max(lo, biomarkers[key]))
        if key in p['log']:
            value = math.log(value)
        score += b[key] * (value - p['media'][key]) / p['sd'][key]
    cap = MODEL['capa_calibracion']
    z = min(8, max(-8, (score - cap['mu']) / cap['sd']))
    risk = 1 - math.exp(-math.exp(cap['beta'] * z) * cap['H0_medio']['5'])
    f = min(1 - 1e-12, max(1e-12, risk))
    r = MODEL['referencia']
    h = math.expm1(r['gamma_tiempo'] * 5) / r['gamma_tiempo']
    clock_age = (math.log(-math.log1p(-f)) - math.log(h) - r['a_medio'] - r['b_sexo_mujer'] * female) / r['b_edad']
    slope, intercept = MODEL['aceleracion'][str(female)]
    lo, hi = MODEL['limites_presentacion']
    display = f'<{lo:g}' if clock_age < lo else f'>{hi:g}' if clock_age > hi else f'{clock_age:.0f}'
    result.update(status='disponible', age=clock_age, delta=clock_age - age,
                  acceleration=clock_age - (intercept + slope * age),
                  score=score, risk_5y=risk, display_age=display, out_of_model_range=out_of_model_range)
    return result


def evaluate_chrona_age(age, sex, biomarkers, unit_errors=None):
    """Resultado público: sin el puntaje lineal ni el riesgo a 5 años."""
    result = evaluate_chrona_age_internal(age, sex, biomarkers, unit_errors)
    for key in INTERNAL_KEYS:
        result.pop(key, None)
    return result
