// Varios informes PDF de una misma toma se suman en una revisión; nada se elige en silencio.
const assert = require('assert');
const path = require('path');

const app = require(path.join(__dirname, '..', 'app', 'app.js'));

const field = (key, value, extra) => Object.assign({key, grupo: 'core', status: 'ok', value, unit: 'mg/dL',
  original_value: String(value), original_number: value, original_unit: 'mg/dL', lab_reference: null, lab_flag: null,
  page: 1}, extra || {});
// Como la API: `biomarkers` y `supplementary_biomarkers` traen los valores ok de `fields`.
const valuesOf = (fields, group) => Object.fromEntries(fields.filter(item => item.grupo === group && item.status === 'ok')
  .map(item => [item.key, item.value]));
const response = (fields, document, extra) => Object.assign({schema_version: 2, fields, additional_fields: [],
  biomarkers: valuesOf(fields, 'core'), supplementary_biomarkers: valuesOf(fields, 'supplementary'),
  recognized_count: Object.keys(valuesOf(fields, 'core')).length,
  questions: [], unit_errors: {}, conflicted_fields: [],
  document: Object.assign({text_layer: true, fecha_toma: '2026-02-01', fecha_nacimiento: null, sex: 'female',
    edad_impresa: 61}, document || {})}, extra || {});

const hemograma = {id: 'a', name: 'Hemograma.pdf', data: response(
  [field('hematocrit', 36.9, {unit: '%', original_unit: '%', lab_flag: '↓'}), field('rbc', 3.94, {unit: '10^6 cells/uL'})])};
const perfil = {id: 'b', name: 'Perfil.pdf', data: response(
  [field('glucose', 120, {lab_reference: {texto: '70 - 100', min: 70, max: 100, tipo: 'intervalo'}}),
   field('hematocrit', 36.9, {unit: '%', original_unit: '%', lab_reference: {texto: '37 - 45', min: 37, max: 45, tipo: 'intervalo'}}),
   field('tsh', 5.25, {grupo: 'supplementary', unit: 'uUI/mL'})],
  {sex: null, edad_impresa: null},
  {additional_fields: [{key: 'ldh', grupo: 'adicional', original_value: '153', original_number: 153, original_unit: 'U/L'}],
   questions: [{tipo: 'etiqueta_ambigua', candidatas: ['calcium'], original_value: '5.9', page: 1}]})};

// Un solo informe: la respuesta pasa tal cual.
assert.strictEqual(app.mergePdfExtractions([hemograma]), hemograma.data);

// OCR has usable recognized text even though the original PDF had no text layer.
const scan={id:'scan',name:'Escaneo.pdf',data:response([field('glucose',91)],
  {text_layer:false,extraction_method:'indra_ocr',ocr_rows_omitted:2})};
const scanMerge=app.mergePdfExtractions([hemograma,scan]);
assert.strictEqual(scanMerge.biomarkers.glucose,91);
assert.strictEqual(scanMerge.document.extraction_method,'indra_ocr');
assert.strictEqual(scanMerge.document.ocr_rows_omitted,2);

// Dos informes del mismo día: se suman; el repetido con el mismo valor cuenta una vez y junta rango y marca.
const merged = app.mergePdfExtractions([hemograma, perfil]);
assert.deepStrictEqual(Object.keys(merged.biomarkers).sort(), ['glucose', 'hematocrit', 'rbc']);
assert.deepStrictEqual(merged.supplementary_biomarkers, {tsh: 5.25});
assert.strictEqual(merged.recognized_count, 3);
const hematocrit = merged.fields.find(item => item.key === 'hematocrit');
assert.strictEqual(hematocrit.lab_flag, '↓');
assert.strictEqual(hematocrit.lab_reference.texto, '37 - 45');
assert.deepStrictEqual(merged.conflicted_fields, []);
assert.strictEqual(merged.document.fecha_toma, '2026-02-01');
assert.strictEqual(merged.document.fecha_toma_reason, null);
assert.strictEqual(merged.document.sex, 'female', 'un informe sin sexo no contradice al otro');
assert.strictEqual(merged.document.edad_impresa, 61);
assert.strictEqual(merged.questions[0].source, 'Perfil.pdf');
assert.deepStrictEqual(merged.unsupported_detected, ['ldh']);

// Otro día y otro valor: el valor es una pregunta con el nombre de cada informe y la fecha queda por confirmar.
const otroDia = {id: 'c', name: 'Marzo.pdf', data: response([field('glucose', 96)], {fecha_toma: '2024-03-20', sex: 'male'})};
const mixed = app.mergePdfExtractions([hemograma, perfil, otroDia]);
const glucose = mixed.fields.find(item => item.key === 'glucose');
assert.strictEqual(glucose.reason, 'conflicto_valores');
assert.deepStrictEqual(glucose.candidatas_valores.map(option => [option.value, option.source]),
  [[120, 'Perfil.pdf'], [96, 'Marzo.pdf']]);
assert(!('glucose' in mixed.biomarkers));
assert.deepStrictEqual(mixed.conflicted_fields, ['glucose']);
assert.strictEqual(mixed.document.fecha_toma, null);
assert.strictEqual(mixed.document.fecha_toma_reason, 'fechas_toma_distintas_entre_informes');
assert.deepStrictEqual(mixed.document.fecha_toma_candidatas, ['2024-03-20', '2026-02-01']);
assert.strictEqual(mixed.document.sex_reason, 'sexo_distinto_entre_informes');

// Una fecha que traen solo algunos informes se propone, pero queda marcada para confirmar; una edad impresa que no
// calza con las fechas de otro informe también.
const sinFecha = {id: 'e', name: 'SinFecha.pdf', data: response([field('albumin', 4.6, {unit: 'g/dL'})],
  {fecha_toma: null, edad_impresa: 89})};
const conNacimiento = {id: 'f', name: 'ConNacimiento.pdf', data: response([field('glucose', 96)],
  {fecha_nacimiento: '1992-01-27', edad_impresa: null})};
const partial = app.mergePdfExtractions([sinFecha, conNacimiento]);
assert.strictEqual(partial.document.fecha_toma, '2026-02-01');
assert.strictEqual(partial.document.fecha_toma_reason, 'fecha_toma_solo_en_algunos_informes');
assert.strictEqual(partial.document.fecha_nacimiento_reason, 'fecha_nacimiento_solo_en_algunos_informes');
assert.strictEqual(partial.document.age_reason, 'edad_distinta_entre_informes');
assert.strictEqual(merged.document.age_reason, null);

// Un PDF sin texto (foto) no aporta datos ni borra los de los demás.
const foto = {id: 'd', name: 'Foto.pdf', data: response([], {text_layer: false, message: 'Este PDF no tiene texto.'})};
assert.strictEqual(app.mergePdfExtractions([hemograma, foto]).recognized_count, 2);

// En la app: la pregunta nombra el informe; lo confirmado se mantiene al sumar otro informe; quitar uno lo saca.
const state = app._state();
state.pdfSources = [hemograma];
app.applyPdfSources([]);
assert.strictEqual(state.biomarkers.hematocrit.value, 36.9);
state.biomarkers.hematocrit.confirmed = true;
state.pdfReview.birthDate = '1965-01-10';
state.pdfSources.push(perfil);
app.applyPdfSources([]);
assert.strictEqual(state.biomarkers.glucose.value, 120);
assert.strictEqual(state.biomarkers.hematocrit.confirmed, true, 'lo confirmado no se pierde');
assert.strictEqual(state.biomarkers.glucose.confirmed, false);
assert.strictEqual(state.pdfReview.birthDate, '1965-01-10', 'lo escrito en la revisión no se pierde');
state.pdfSources.push(otroDia);
app.applyPdfSources([]);
assert.strictEqual(state.biomarkers.glucose.pending.kind, 'conflicto');
assert(state.biomarkers.glucose.pending.options[0].label.includes('Perfil.pdf'));
assert.strictEqual(state.pdfReview.labDate, '', 'con fechas distintas la toma no se rellena sola');
state.pdfSources.splice(2, 1);
app.applyPdfSources([]);
assert.strictEqual(state.biomarkers.glucose.value, 120);
state.pdfSources.splice(0, 2);
app.applyPdfSources([]);
assert.strictEqual(state.pdfReview.active, false);
assert.strictEqual(state.biomarkers.glucose.value, null);

// A clean addition/removal keeps both confirmed and unfinished manual corrections.
state.pdfSources=[hemograma];app.applyPdfSources([]);
state.biomarkers.hematocrit.value=37.2;state.biomarkers.hematocrit.confirmed=true;
state.biomarkers.rbc.value=4;state.biomarkers.rbc.confirmed=false;
state.pdfSources.push(perfil);app.applyPdfSources([]);
assert.equal(state.biomarkers.hematocrit.value,37.2,'A second report discarded the confirmed correction');
assert.equal(state.biomarkers.hematocrit.confirmed,true);
assert.equal(state.biomarkers.rbc.value,4,'A second report discarded an unfinished correction');
assert.equal(state.biomarkers.rbc.confirmed,false);
const changed={id:'changed',name:'Otro.pdf',data:response([field('hematocrit',40,{unit:'%',original_unit:'%'})])};
state.pdfSources.push(changed);app.applyPdfSources([]);
assert(state.biomarkers.hematocrit.pending,'A correction must not resolve a new conflicting extraction');
assert.equal(state.biomarkers.hematocrit.confirmed,false);
assert.notEqual(state.biomarkers.hematocrit.value,37.2);
console.log('pdf_sources_ok');
