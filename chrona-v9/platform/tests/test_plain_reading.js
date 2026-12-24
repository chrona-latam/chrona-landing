"use strict";

// Lectura para público general: un solo vocabulario de posición, unidades legibles,
// búsqueda con el nombre del informe y preguntas con los propios resultados.
const assert = require("assert");
const path = require("path");
const fs = require("fs");

const app = require(path.join(__dirname, "..", "app", "app.js"));
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "backend", "catalogo_marcadores.json"), "utf8"));

const row = (field, percentile, status = "within", value = 10) => ({
  field, value, unit: "mg/dL", range_available: true, reference_status: status, age_sex_percentile: percentile
});

// Mismo rótulo en Resultados, Sistemas y Consulta; nunca «óptimo» ni «Dentro del rango».
const cases = [
  [row("glucose", 50), "optimal", "inside", "En la mitad central del grupo"],
  [row("glucose", 90), "suboptimal", "inside", "Por encima de la mitad central"],
  [row("glucose", 10), "suboptimal", "inside", "Por debajo de la mitad central"],
  [row("glucose", 99, "above"), "outrange", "outside", "Por encima de los límites del grupo"],
  [row("glucose", 1, "below"), "outrange", "outside", "Por debajo de los límites del grupo"]
];
for (const [input, level, presentation, label] of cases) {
  assert.strictEqual(app.biomarkerLevel(input).key, level);
  assert.strictEqual(app.biomarkerLevel(input).label, label);
  assert.strictEqual(app.statePresentation(input).key, presentation);
  assert.strictEqual(app.statePresentation(input).label, label);
}
assert(app.biomarkerCardHtml(row("glucose", 90)).includes('<span aria-hidden="true">↑</span>'), "la dirección no depende solo del color");

// Unidades legibles solo en pantalla.
assert.strictEqual(app.displayUnit("10^3 cells/uL"), "×10³/µL");
assert.strictEqual(app.displayUnit("uUI/mL"), "µUI/mL");
assert.strictEqual(app.displayUnit("mg/dL"), "mg/dL");

// Búsqueda con los alias del catálogo del lector de PDF, sin tildes.
const names = Object.fromEntries(catalog.marcadores.map(marker => [marker.key, {display_es: marker.display_es, aliases: marker.aliases}]));
app._setMarkerNames(names);
assert(app.matchesMarkerSearch("ast", "TGO"));
assert(app.matchesMarkerSearch("alt", "transaminasa pirúvica"));
assert(app.matchesMarkerSearch("glucose", "Glicemia"));
assert(app.matchesMarkerSearch("uric_acid", "acido urico"));
assert(!app.matchesMarkerSearch("glucose", "TGO"));
assert.strictEqual(app.markerFullName("mcv"), "Volumen corpuscular medio");
assert.strictEqual(app.markerFullName("glucose"), "");

// Resumen y preguntas con los propios resultados.
const state = app._state();
state.derived = {biomarkers: [row("glucose", 99, "above", 130), row("hdl", 80, "within", 70), row("ldl", 50, "within", 100)], systems: []};
state.biomarkers.glucose.value = 130; state.biomarkers.hdl.value = 70; state.biomarkers.ldl.value = 100;
state.labReferences = {ldl: {texto: "Menor a 100", flag: "H"}};
const overview = app.resultsOverviewData();
assert.deepStrictEqual([overview.counts.optimal, overview.counts.suboptimal, overview.counts.outrange], [1, 1, 1]);
assert.strictEqual(overview.labFlagged, 1);
const highlights = app.consultationHighlights().map(item => item.field);
assert.deepStrictEqual(highlights, ["ldl", "glucose", "hdl"], "primero lo marcado por el laboratorio, luego por nivel");
const questions = app.personalQuestions();
assert(questions[0].includes("Colesterol LDL") && questions[0].includes("alto según el laboratorio"));
assert(questions.every(question => question.trim().endsWith("?")));

// Un PDF sin análisis de sangre (radiografía, resonancia) no dice «0 de 31»: explica qué lee CHRONA.
const empty = {recognized_count: 0, fields: [], questions: [], additional_fields: []};
assert(app.pdfStatusMessage(empty).startsWith("No encontramos resultados de exámenes de sangre"));
assert.strictEqual(app.pdfStatusClass(empty), "pdf-status review");
const onlyAdditional = {recognized_count: 0, fields: [], questions: [], additional_fields: [{key: "vitamin_b12", original_value: "2000.0"}]};
assert(app.pdfStatusMessage(onlyAdditional).startsWith("Encontramos 0 de los 31"));

console.log("plain_reading_ok");
