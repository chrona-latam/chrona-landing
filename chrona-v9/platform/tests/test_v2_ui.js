// plataforma-v2: revisión del PDF, banda «según tu laboratorio» y edad biológica en el tiempo.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const app = require(path.join(ROOT, 'app', 'app.js'));
const html = fs.readFileSync(path.join(ROOT, 'app', 'index.html'), 'utf8');
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend', 'clock_registry.json'), 'utf8'));

// Contenedores nuevos.
for (const id of ['pdfDemographics', 'pdfQuestions', 'clockTrendPanel', 'clockTrendGrid']) {
  assert(html.includes(`id="${id}"`), `falta #${id}`);
}

// Edad = fecha de toma − fecha de nacimiento (aniversario incluido).
assert.strictEqual(app.ageBetween('1985-06-14', '2025-03-03'), 39);
assert.strictEqual(app.ageBetween('1985-03-03', '2025-03-03'), 40);
assert.strictEqual(app.ageBetween('2025-03-04', '2025-03-03'), null);
assert.strictEqual(app.ageBetween('', '2025-03-03'), null);

// Revisión del PDF: salida «contrato B» de ejemplo (sintética).
const state = app._state();
state.referenceData = {clocks: registry};
app.applyPdfExtraction({
  schema_version: 2,
  biomarkers: {glucose: 91},
  supplementary_biomarkers: {},
  unit_errors: {},
  conflicted_fields: ['hdl'],
  unsupported_detected: [],
  fields: [
    {key: 'glucose', status: 'ok', value: 91, unit: 'mg/dL', original_value: '91', original_number: 91,
     original_unit: 'mg/dL', lab_reference: {texto: '70 - 99', min: 70, max: 99, tipo: 'intervalo'}, lab_flag: null},
    {key: 'crp', status: 'method_unconfirmed', value: 0.14, unit: 'mg/dL', original_value: '1,4', original_number: 1.4,
     original_unit: 'mg/L', conversion_applied: {factor: 0.1, source: 'BIPM, SI Brochure: x'},
     lab_reference: {texto: '< 5.0', min: null, max: 0.5, tipo: 'menor_a'}, lab_flag: null},
    {key: 'hdl', status: 'en_revision', reason: 'conflicto_valores', value: null, original_number: null,
     candidatas_valores: [{value: 52, page: 2}, {value: 58, page: 4}]},
    {key: 'ldl', status: 'en_revision', reason: 'fuera_de_percentiles_referencia', value: null, original_number: 400,
     valor_por_confirmar: 400, lab_flag: 'H'},
  ],
  questions: [{tipo: 'etiqueta_ambigua', candidatas: ['hba1c', 'hemoglobin'], original_value: '5.4', original_unit: '%', page: 1}],
  document: {text_layer: true, fecha_toma: '2025-03-03', fecha_nacimiento: '1985-06-14', sex: 'male',
             age: 39, age_reason: null, edad_impresa: null},
});
assert.strictEqual(state.biomarkers.glucose.value, 91);
assert.strictEqual(state.biomarkers.crp.pending.kind, 'metodo_pcr');
assert.strictEqual(state.biomarkers.crp.confirmed, false);
assert.strictEqual(state.biomarkers.hdl.pending.kind, 'conflicto');
assert.deepStrictEqual(state.biomarkers.hdl.pending.options.map(o => o.value).slice(0, 2), [52, 58]);
assert.strictEqual(state.biomarkers.ldl.pending.kind, 'plausibilidad');
assert.deepStrictEqual(state.labReferences.glucose, {texto: '70 - 99', min: 70, max: 99, tipo: 'intervalo', flag: null,
  unit: 'mg/dL', originalUnit: 'mg/dL', converted: false});
assert.strictEqual(state.labReferences.ldl.flag, 'H');
assert.strictEqual(state.extraction.questions.length, 1);
// Datos del informe: siempre por confirmar; la fecha de nacimiento no entra al perfil ni al historial.
assert.strictEqual(state.pdfReview.active, true);
assert.strictEqual(state.pdfReview.confirmed, false);
assert.strictEqual(state.pdfReview.birthDate, '1985-06-14');
assert(!JSON.stringify(state.profile).includes('1985-06-14'));

// Banda del laboratorio sobre el mismo eje de la curva (P2,5 → 0 %, P97,5 → 100 %).
const anchors = {p2_5: 60, p10: 70, p25: 80, p50: 90, p75: 100, p90: 110, p97_5: 120, unit: 'mg/dL'};
const band = app.labBandGeometry('glucose', anchors);
assert.strictEqual(band.drawn, true);
assert(Math.abs(band.left - (70 - 60) / 60 * 100) < 1e-9);
assert(Math.abs(band.width - (99 - 70) / 60 * 100) < 1e-9);
const crpBand = app.labBandGeometry('crp', {p2_5: 0.02, p10: 0.05, p25: 0.1, p50: 0.2, p75: 0.4, p90: 0.7, p97_5: 1.2});
assert.strictEqual(crpBand.openLeft, true);
const curve = app.distributionCurve({field: 'glucose', percentile_anchors: anchors, age_sex_percentile: 60,
  value: 91, reference_status: 'inside'}, false);
assert(curve.includes('class="curve-band"'), 'la banda poblacional sigue presente');
assert(curve.includes('class="lab-band'), 'la banda del laboratorio se dibuja');
assert(curve.includes('Según tu laboratorio: 70 - 99'));
assert(curve.includes('no se combinan'));
// Sin rango del laboratorio, la curva no cambia.
state.labReferences = {};
assert(!app.distributionCurve({field: 'glucose', percentile_anchors: anchors, age_sex_percentile: 60, value: 91}, false)
  .includes('lab-band'));

// Edad biológica en el tiempo: un gráfico por reloj, PhenoAge primero, Chrona Age investigacional.
const entry = (date, pheno, chrona, chronaAge, display) => ({
  id: date, labDate: date, profile: {ageYears: 45, label: 'x'},
  derived: {
    age: 45,
    chrona_age: {display_age: display || String(chronaAge)},
    method_comparison: [
      {id: 'phenoage', status: 'disponible', result: pheno},
      {id: 'chrona', status: 'disponible', result: chrona},
      {id: 'chrona_age', status: 'disponible', result: chronaAge},
    ],
  },
});
state.history = [entry('2025-08-12', 44.1, 47.0, 46), entry('2025-12-09', 43.5, 46.2, 45),
  entry('2026-03-17', 42.9, 45.8, 44), entry('2026-07-14', 42.0, 45.1, 18, '<20')];
const clocks = app.clockList();
assert.deepStrictEqual(clocks.map(c => c.id), ['phenoage', 'chrona', 'chrona_age']);
const pheno = app.clockTrendPoints(clocks[0]);
assert.deepStrictEqual(pheno.map(p => p.value), [44.1, 43.5, 42.9, 42.0]);
assert.deepStrictEqual(pheno.map(p => p.date), ['2025-08-12', '2025-12-09', '2026-03-17', '2026-07-14']);
const chronaAge = app.clockTrendPoints(clocks[2]);
assert.deepStrictEqual(chronaAge.map(p => p.value), [46, 45, 44, null], 'fuera de límites no se dibuja');
assert.strictEqual(chronaAge[3].display, '<20');
const cardAge = app.clockTrendCardHtml(clocks[2]);
assert(cardAge.includes('is-investigational') && cardAge.includes('Investigacional'));
assert(cardAge.includes('fuera de los límites del modelo (&lt;20)'));
const cardPheno = app.clockTrendCardHtml(clocks[0]);
assert(!cardPheno.includes('class="clock-line"'), 'sin versiones y métodos conocidos los puntos permanecen separados');
assert(!cardPheno.includes('is-investigational'));
for (const saved of state.history) {
  saved.biomarkers = {glucose: {value: 90, unit: 'mg/dL', confirmed: true}};
  saved.inputEvidence = {glucose: {laboratory: 'Laboratorio ficticio', method: 'Método ficticio'}};
  saved.derived.analysis_versions = {references: 'refs-v1', clocks: {phenoage: 'pheno-v1'}, registry: 'registry-v1'};
}
assert(app.clockTrendCardHtml(clocks[0]).includes('class="clock-line"'), 'las mediciones verificadas sí pueden conectarse');
state.history[1].derived.analysis_versions.clocks.phenoage = 'pheno-v2';
assert.strictEqual((app.clockTrendCardHtml(clocks[0]).match(/class="clock-line"/g) || []).length, 1, 'no se conecta a través de un cambio de versión');
// Nunca se combinan: cada tarjeta tiene su propio gráfico y ningún valor de riesgo (regla 11). La pregunta de cada
// reloj viene del registro tal cual (texto descriptivo ya presente en la vista Reloj).
for (const card of [cardPheno, cardAge]) {
  assert.strictEqual((card.match(/<svg/g) || []).length, 1);
  for (const forbidden of ['risk_5y', 'probab', '%</']) assert(!card.toLowerCase().includes(forbidden), forbidden);
}

console.log('test_v2_ui.js OK');
