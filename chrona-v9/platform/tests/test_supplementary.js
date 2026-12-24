"use strict";

// Fase 2: fichas del subgrupo provisional "Tiroides y micronutrientes".
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const data = require(path.join(__dirname, "..", "app", "platform-data.js"));
const app = require(path.join(__dirname, "..", "app", "app.js"));
const reference = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "backend", "reference_ranges.json"), "utf8")
);

const expected = ["vitamin_d_25oh", "tsh", "free_t4", "anti_tpo", "folate_serum"];
const PENDING = "Pendiente de redacción clínica";

assert.deepStrictEqual(data.supplementaryBiomarkerKeys, expected);
assert.deepStrictEqual(Object.keys(reference.supplementary_biomarkers), expected);
assert.strictEqual(data.biomarkerKeys.length, 31, "los 31 del comparador no cambian");
assert.strictEqual(data.clinicalTextPending, PENDING);

const group = data.panelGroups.thyroid_micronutrients;
assert.strictEqual(group.label, "Tiroides y micronutrientes");
assert.strictEqual(group.provisional, true);
assert.strictEqual(group.inSystemScores, false);
assert.deepStrictEqual(group.biomarkerKeys, expected);

for (const field of expected) {
  const spec = data.supplementaryBiomarkers[field];
  assert(!data.biomarkers[field], `${field} no puede entrar al esquema de 31`);
  assert.strictEqual(spec.unit, reference.supplementary_biomarkers[field].unit, `${field}: unidad del JSON`);
  assert.strictEqual(spec.panelGroup, "thyroid_micronutrients");
  assert.deepStrictEqual(spec.systems, []);
  assert.strictEqual(spec.primarySystem, null);
  assert.strictEqual(spec.needs_clinical_review, true);
  assert.strictEqual(spec.description, PENDING, `${field}: sin texto clínico inventado`);
  for (const systemId of Object.keys(data.systems)) {
    assert(!data.systems[systemId].biomarkerKeys.includes(field), `${field} fuera de ${systemId}`);
  }
  const education = data.biomarkerEducation[field];
  assert.strictEqual(education.needs_clinical_review, true);
  assert.strictEqual(education.clinicalTextPending, true);
  for (const key of ["whatIs", "whyMatters", "connects"]) {
    assert.strictEqual(education[key], PENDING, `${field}.${key} debe quedar pendiente`);
  }
  assert.deepStrictEqual(education.related, []);
  assert.strictEqual(education.notMeaning, null);
}

// El estado de los 31 no cambia; los 5 viven aparte y no cuentan para cobertura.
const state = app.createInitialState();
assert.strictEqual(Object.keys(state.biomarkers).length, 31);
assert.deepStrictEqual(Object.keys(state.supplementary), expected);
for (const field of expected) {
  state.supplementary[field].value = 1;
  state.supplementary[field].confirmed = true;
}
assert.strictEqual(app.coverageSnapshot(state.biomarkers).count, 0);

// Importación CSV y JSON aceptan los 5 campos.
const csv = app.parseImportText("age_years,sex,tsh,free_t4,glucose\n45,female,2.1,1.2,90\n");
assert.strictEqual(csv.values.tsh, 2.1);
assert.strictEqual(csv.values.free_t4, 1.2);
const json = app.parseImportText(JSON.stringify({biomarkers: {folate_serum: {value: 12}, glucose: {value: 91}}}));
assert.strictEqual(json.values.folate_serum, 12);

assert(app.pdfStatusMessage({recognized_count: 2, supplementary_biomarkers: {tsh: 2}})
  .includes("1 del subgrupo Tiroides y micronutrientes"));

// Auditoría C1: un marcador nuevo entre P25 y P75 no recibe la etiqueta "óptimo"
// (percentil poblacional ≠ óptimo; los 5 no tienen optimal_target).
for (const field of expected) {
  assert.strictEqual(reference.supplementary_biomarkers[field].optimal_target ?? null, null);
  const row = {field, value: 2, range_available: true, reference_status: "within",
    age_sex_percentile: 50, percentile_label: "P50"};
  const visible = app.biomarkerCardHtml(row).replace(/<[^>]+>/g, " ");
  assert(!/[óo]ptim/i.test(visible), `${field}: P50 no puede rotularse como óptimo`);
  assert(!/[óo]ptim/i.test(app.biomarkerLevel(row).label), `${field}: nivel sin "óptimo"`);
}

console.log("supplementary_markers_ok");
