"use strict";

// Fase 3: los tres estados de procedencia, con valores tomados de reference_ranges.json.
// La verificación completa sobre respuestas reales del backend está en test_provenance_ui.py.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const app = require(path.join(__dirname, "..", "app", "app.js"));
const reference = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "backend", "reference_ranges.json"), "utf8")
);

function band(registry, field, sex, ageBand) {
  const found = reference[registry][field].bands.find(item => item.sex === sex && item.age_band === ageBand);
  assert(found, `${field} ${sex} ${ageBand} no existe en reference_ranges.json`);
  return found;
}

function provenance(registry, field, sex, ageBand) {
  const spec = reference[registry][field];
  const used = band(registry, field, sex, ageBand);
  const isEns = used.source === "ENS 2016-2017";
  return {
    state: isEns ? (spec.nhanes_equivalent ? "ens" : "ens_no_nhanes_equivalent") : "nhanes_no_chilean_reference",
    source: used.source,
    country: reference.metadata.sources[used.source].country,
    sex: used.sex,
    age_band: used.age_band,
    n: used.n,
    weighted: used.weighted
  };
}

const ens = provenance("biomarkers", "glucose", "female", "40–49");
const nhanes = provenance("biomarkers", "albumin", "female", "40–49");
const noEquivalent = provenance("supplementary_biomarkers", "tsh", "female", "40–49");

assert.strictEqual(
  app.provenanceText(ens),
  `Referencia: Chile · ENS 2016-2017 · mujeres 40–49 · n = ${band("biomarkers", "glucose", "female", "40–49").n}`
);
assert.strictEqual(app.provenanceText(nhanes), "Referencia: EE.UU. · NHANES 2005-2018 — aún sin referencia chilena");
assert.strictEqual(app.provenanceText(noEquivalent), "Referencia: Chile · ENS 2016-2017 · sin equivalente NHANES");

const row = {
  field: "glucose", value: 90, unit: "mg/dL", range_available: true, reference_status: "within",
  age_sex_percentile: 50, percentile_label: "P50", percentile_reference_label: "P50 · referencia ENS",
  reference_provenance: ens, reference_group: {sex: "female", age_band: "40–49", n: ens.n}
};
const card = app.biomarkerCardHtml(row);
assert(card.includes('data-provenance="ens"'));
assert(card.includes("Referencia: Chile"));
app._state().derived = {biomarkers: [row]};
assert(app.biomarkerDetailHtml("glucose").includes("P50 · referencia ENS"));
assert.strictEqual(app.percentileLabel(row), "P50 · referencia ENS");

const missing = app.provenanceHtml({field: "vitamin_d_25oh", value: 20, age_sex_percentile: null, range_note: "Solo se midió en adultos de 65 años o más y en mujeres de 15 a 49 años."});
assert(missing.includes('data-provenance="unavailable"'));
assert(missing.includes("Referencia: sin banda para esta edad y sexo"));

console.log("provenance_ui_states_ok");
