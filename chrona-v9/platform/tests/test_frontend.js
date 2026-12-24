const assert = require('assert');
const fs = require('fs');
const path = require('path');

const V5 = path.join(__dirname, '..');
const data = require(path.join(V5, 'app', 'platform-data.js'));
const app = require(path.join(V5, 'app', 'app.js'));
const html = fs.readFileSync(path.join(V5, 'app', 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const stylesheet = path.join(V5, 'app', 'styles.css');
function readStyles(file) {
  const source = fs.readFileSync(file, 'utf8');
  return source.replace(/@import url\('([^']+)'\);/g, (_, relative) => readStyles(path.join(path.dirname(file), relative.split(/[?#]/)[0])));
}
const css = readStyles(stylesheet);
const js = fs.readFileSync(path.join(V5, 'app', 'app.js'), 'utf8');
const clockRegistry = fs.readFileSync(path.join(V5, 'backend', 'clock_registry.json'), 'utf8');

assert.strictEqual(data.coreBiomarkerCount, 31);
assert.strictEqual(data.biomarkerKeys.length, 31);
assert.deepStrictEqual(
  Object.keys(data.systems).sort(),
  ['metabolic', 'cardiometabolic', 'immune_inflammatory', 'hematological', 'renal', 'hepatic'].sort(),
);

for (const route of [
  'inicio', 'analisis', 'biomarcadores', 'sistemas', 'reloj',
  'trayectoria', 'consulta', 'metodo', 'genero', 'alcance',
]) {
  assert(html.includes(`id="view-${route}"`), `missing route ${route}`);
  assert(html.includes(`data-route="${route}"`), `missing navigation ${route}`);
}

assert(html.indexOf('platform-data.js') < html.indexOf('app.js'));
assert(html.includes('id="consent"'));
assert(html.includes('id="storageConsent"'));
assert(html.includes('id="confirmAllVisibleBtn"'));
assert(html.includes('id="pdfReviewGrid"'));
assert(html.includes('id="historyTimeline"'));
assert(html.includes('id="consultationSummary"'));
assert(html.includes('id="genderCompareChart"'));
// Relojes: las vistas se generan desde el registro único (backend/clock_registry.json);
// el HTML solo trae los contenedores y no escribe métricas a mano.
for (const id of ['clockExplainer', 'clockCards', 'clockMetricTiles', 'methodTable', 'referenceRangesNote']) {
  assert(html.includes(`id="${id}"`), `missing clock container ${id}`);
}
assert(html.includes('Relojes biológicos'));
assert(html.includes('Tres métodos distintos'));
assert(!/dos métodos/i.test(html));
assert(!html.includes('± 8,79') && !html.includes('± 6,65'), 'las métricas salen del registro, no del HTML');
assert(clockRegistry.includes('Investigacional · calibrado con población chilena (ENS 2016-2017) · validación interna, sin validación externa'));

const initial = app.createInitialState();
assert.strictEqual(initial.consent.storage, false);
assert.strictEqual(initial.history.length, 0);
assert.strictEqual(Object.keys(initial.biomarkers).length, 31);
assert(Object.values(initial.biomarkers).every(item => item.confirmed === false));

const coverageState = app.createInitialState();
data.biomarkerKeys.slice(0, 21).forEach(field => {
  coverageState.biomarkers[field].value = 1;
  coverageState.biomarkers[field].confirmed = true;
});
let coverage = app.coverageSnapshot(coverageState.biomarkers);
assert.strictEqual(coverage.count, 21);
assert.strictEqual(coverage.chronaReady, false);
coverageState.biomarkers[data.biomarkerKeys[21]].value = 1;
coverageState.biomarkers[data.biomarkerKeys[21]].confirmed = true;
coverage = app.coverageSnapshot(coverageState.biomarkers);
assert.strictEqual(coverage.count, 22);
assert.strictEqual(coverage.chronaReady, true);

const phenoState = app.createInitialState();
for (const field of [
  'albumin', 'creatinine', 'glucose', 'crp', 'lymphocyte_pct',
  'mcv', 'rdw', 'alkaline_phosphatase', 'wbc',
]) {
  phenoState.biomarkers[field].value = 1;
  phenoState.biomarkers[field].confirmed = true;
}
assert.strictEqual(app.coverageSnapshot(phenoState.biomarkers).phenoReady, true);
phenoState.biomarkers.crp.confirmed = false;
assert.strictEqual(app.coverageSnapshot(phenoState.biomarkers).phenoReady, false);

const csv = app.parseImportText('age_years,sex,lab_date,context_flags,glucose,crp\n45,female,2026-07-20,perimenopause,92,0.1\n');
assert.strictEqual(csv.profile.ageYears, 45);
assert.strictEqual(csv.profile.sex, 'female');
assert.strictEqual(csv.values.glucose, 92);
assert.strictEqual(csv.values.crp, 0.1);

const json = app.parseImportText(JSON.stringify({
  profile: {ageYears: 50, sex: 'male', labDate: '2026-07-20'},
  biomarkers: {glucose: {value: 95}, crp: {value: 0.2}},
}));
assert.strictEqual(json.values.glucose, 95);
assert.strictEqual(json.values.crp, 0.2);

assert.strictEqual(app.pdfStatusClass({unit_errors: {}, conflicted_fields: []}), 'pdf-status success');
assert.strictEqual(app.pdfStatusClass({unit_errors: {}, conflicted_fields: ['glucose']}), 'pdf-status review');
assert.strictEqual(app.pdfStatusClass({unit_errors: {glucose: 'review'}, conflicted_fields: []}), 'pdf-status review');

const layout = app.quantileLayout({
  p2_5: 1, p10: 2, p25: 3, p50: 4, p75: 5, p90: 8, p97_5: 10,
}, 4);
assert(layout.positions[1] < 15);
assert(layout.positions[5] > 75);
assert.strictEqual(Math.round(layout.marker), 33);
assert.strictEqual(Math.round(app.empiricalPercentile({
  p2_5: 1, p10: 2, p25: 3, p50: 4, p75: 5, p90: 8, p97_5: 10,
}, 4)), 50);

assert.strictEqual(app.historyTrendPolicy(2).drawLine, false);
assert.strictEqual(app.historyTrendPolicy(3).drawLine, true);

const stored = app.sanitizeForStorage({
  consent: {storage: true, timestamp: '2026-07-20T00:00:00Z'},
  history: [{id: 'a', labDate: '2026-07-20'}],
  extraction: {raw_text: 'must-not-be-saved'},
});
const storedText = JSON.stringify(stored);
assert(!storedText.includes('must-not-be-saved'));
assert(!storedText.includes('raw_text'));

for (const token of ['--ink:', '--paper:', '--band:', '--inside:', '--outside:', '--muted:']) {
  assert(css.toUpperCase().includes(token.toUpperCase()), `missing token ${token}`);
}
assert(css.includes('@media'));
assert(css.includes('@media print'));
assert(css.includes('max-width: 760px') || css.includes('max-width:760px') || css.includes('max-width: 800px'));
// La UI actual usa SVG en iconos y gráficos; verifica su presencia.
assert(html.includes('<svg'));
assert(js.includes('<svg'));

const productCopy = `${html}\n${js}\n${clockRegistry}`.toLocaleLowerCase('es');
for (const phrase of [
  'clínicamente validado',
  'edad biológica exacta',
  'edad de tus órganos',
  'reemplaza al médico',
  'detecta enfermedades',
  'combined_age',
  'blended_age',
  'final_biological_age',
  // Auditoría C1: percentil poblacional ≠ óptimo.
  'dentro del óptimo',
  'fuera del óptimo',
  'óptimo · p25',
  // Auditoría M-3 (ESPEC Fase 4.5).
  'edad real',
  'edad de órgano',
  'edad de los órganos',
]) {
  assert(!productCopy.includes(phrase), `forbidden product phrase: ${phrase}`);
}

// "validado" solo con calificador: negado ("no", "sin") o acotado (OOF, interna o externamente).
function unqualifiedValidated(text) {
  return [...text.matchAll(/validad[oa]s?\b/g)].filter(match => {
    const before = text.slice(Math.max(0, match.index - 40), match.index);
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 16);
    return !/\b(no|sin)\b/.test(before) && !/^\s+(oof|internamente|externamente)\b/.test(after);
  }).map(match => text.slice(Math.max(0, match.index - 40), match.index + 30));
}
assert.deepStrictEqual(unqualifiedValidated(productCopy), [], 'validado sin calificador');
assert.strictEqual(unqualifiedValidated('modelo validado para uso clínico').length, 1);
assert.strictEqual(unqualifiedValidated('aceleración validada oof por sexo').length, 0);
assert.strictEqual(unqualifiedValidated('no está validado clínicamente').length, 0);

console.log('v5_platform_frontend_tests_ok');
