const assert = require('assert');
const app = require('../app/app.js');
const flow = require('../app/ui/workflow.js');

const source = (date, sex = 'female', birth = '1970-01-01') => ({data: {document: {fecha_toma: date, sex, fecha_nacimiento: birth}}});
assert.deepStrictEqual(flow.pdfSourceIssues([source('2026-01-01'), source('2026-01-01')]), []);
assert(flow.pdfSourceIssues([source('2026-01-01'), source('2026-02-01')]).length);
const ocrSource=source('2026-02-01');
Object.assign(ocrSource.data.document,{text_layer:false,extraction_method:'indra_ocr'});
assert(flow.pdfSourceIssues([source('2026-01-01'),ocrSource]).length,'OCR must not bypass incompatible collection dates');
assert(flow.pdfSourceIssues([source('2026-01-01'), source('2026-01-01', 'male')]).length);
assert(flow.pdfSourceIssues([source('2026-01-01'), source('2026-01-01', 'female', '1980-01-01')]).length);
const state = app._state();
state.pdfSources = [source('2026-01-01'), source('2026-02-01')];
state.profile.labDate = '2026-02-01';
state.pdfReview.confirmed = true;
assert(flow.pdfSourceIssues(state.pdfSources).length, 'cambiar la fecha global no permite mezclar tomas');

const anchors = {p2_5: 60, p25: 75, p50: 90, p75: 105, p97_5: 120};
function entry(id, value, band = anchors) {
  return {id, labDate: id, profile: {ageYears: 56, sex: 'female'},
    biomarkers: {glucose: {value, unit: 'mg/dL', confirmed: true}},
    inputEvidence: {glucose: {laboratory: 'Laboratorio ficticio', method: 'Método ficticio'}},
    derived: {analysis_versions: {references: 'refs-v1', clocks: {phenoage: 'pheno-v1'}, registry: 'registry-v1'},
      biomarkers: [{field: 'glucose', value, unit: 'mg/dL', range_available: true, percentile_anchors: band}]}};
}
const first = entry('2025-01-01', 100);
const second = entry('2026-01-01', 100, {...anchors, p75: 95});
const before = flow.measurement(first, 'glucose'), after = flow.measurement(second, 'glucose');
assert.strictEqual(app.historyPointState(before.anchors, 100), 'optimal');
assert.strictEqual(app.historyPointState(after.anchors, 100), 'suboptimal', 'cada punto conserva su referencia');
assert.strictEqual(flow.commonAnchors([before, after]), null, 'no hay banda única para referencias diferentes');
assert.deepStrictEqual(flow.commonAnchors([before, flow.measurement(entry('2026-02-01', 90), 'glucose')]), anchors);
assert.strictEqual(flow.comparisonReason(before, after), '');
assert(flow.comparisonReason(before, {...after, method: null}).includes('no informado'));
assert(flow.comparisonReason(before, {...after, method: 'Otro método'}).includes('Cambió'));
assert(flow.comparisonReason(before, {...after, unit: 'mmol/L'}).includes('Unidades'));
assert(flow.comparisonReason(before, {...after, referenceVersion: null}).includes('No se pudo comprobar'));
assert(flow.comparisonReason(before, {...after, referenceVersion: 'refs-v2'}).includes('Cambió la referencia'));
assert.strictEqual(flow.measurement({...first, biomarkers: {glucose: {value: 0, unit: 'mg/dL', confirmed: true}}}, 'glucose').value, 0);
assert.strictEqual(flow.measurement({...first, biomarkers: {glucose: {value: null, confirmed: true}}}, 'glucose'), null);
const legacy = {...first, derived: {biomarkers: first.derived.biomarkers}};
assert.strictEqual(flow.measurement(legacy, 'glucose').referenceVersion, null);

assert.strictEqual(app.normalizeRoute('#resumen'), 'inicio');
assert.strictEqual(app.normalizeRoute('#evolucion'), 'trayectoria');
assert.strictEqual(app.normalizeRoute('#examenes'), 'examenes');
assert.strictEqual(app.normalizeRoute('#mas'), 'mas');

state.derived = first.derived;
state.profile = first.profile;
state.biomarkers.glucose = first.biomarkers.glucose;
state.ui.analysisId = 'saved-1';
state.pdfReview.birthDate = '1970-01-01';
state.pdfSources = [{id: 'sensitive-hash', name: 'private-patient-name.pdf', data: {document: {content_sha256: 'sensitive-hash'}}}];
state.consent.storage = true;
const saved = app.historyEntryFromState();
state.history = [saved];
const serialized = JSON.stringify(app.sanitizeForStorage(state));
for (const forbidden of ['private-patient-name', 'sensitive-hash', 'birthDate', 'pdfSources', 'blob:']) assert(!serialized.includes(forbidden), forbidden);
assert.deepStrictEqual(saved.derived.analysis_versions, first.derived.analysis_versions);
assert.strictEqual(app.loadPersistentState({getItem: () => serialized}).history[0].id, saved.id);
const key = flow.clockComparisonKey(first, {id: 'phenoage'});
assert(key);
assert.strictEqual(key, flow.clockComparisonKey(second, {id: 'phenoage'}));
assert.strictEqual(flow.clockComparisonKey(legacy, {id: 'phenoage'}), null);
console.log('workflow_dates_provenance_comparability_versions_and_privacy_ok');

const birthday = {sex:'female', age:45, date:'2026-02-18'};
assert.strictEqual(flow.historyIssue([birthday, {...birthday, age:44, date:'2026-02-17'}]), '');
assert.strictEqual(flow.historyIssue([birthday, {...birthday, age:46, date:'2027-03-20'}]), '');
assert.strictEqual(flow.historyIssue([birthday, {date:'2025-02-17'}]), '');
assert.match(flow.historyIssue([birthday, {...birthday, age:32}]), /edades/);
assert.match(flow.historyIssue([birthday, {...birthday, sex:'male'}]), /sexo/);
assert.match(flow.comparisonReason(before,{...after,sex:'male'}), /sexo/);
assert.match(flow.comparisonReason(before,{...after,age:42}), /edades/);
