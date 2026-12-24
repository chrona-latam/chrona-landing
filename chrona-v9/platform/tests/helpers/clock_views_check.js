"use strict";

// Vistas de relojes con respuestas reales del backend. La invoca test_clock_views.py:
//   node clock_views_check.js <casos.json>
// Para cada caso renderiza Confirmación, Reloj, Método y Consulta, y genera el
// export .txt y .json; comprueba que los tres relojes aparezcan, en el orden del
// registro (PhenoAge primero), y que el aviso de winsorización salga cuando debe.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const app = require(path.join(__dirname, "..", "..", "app", "app.js"));

const payload = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const registry = payload.reference_data.clocks;
const names = registry.clocks.map(clock => clock.name);
assert.deepStrictEqual(registry.clocks.map(clock => clock.id), ["phenoage", "chrona", "chrona_age"]);
const outOfRange = registry.clocks.find(clock => clock.id === "chrona_age").out_of_range_warning;

const decode = text => text
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&amp;/g, "&");

function assertOrder(text, label) {
  const positions = names.map(name => text.indexOf(name));
  positions.forEach((position, index) => assert(position >= 0, `${label}: falta ${names[index]}`));
  for (let index = 1; index < positions.length; index += 1) {
    assert(positions[index - 1] < positions[index], `${label}: ${names[index - 1]} debe ir antes de ${names[index]}`);
  }
}

function assertClockOrder(html, label) {
  const ids = [...html.matchAll(/data-clock="([^"]+)"/g)].map(match => match[1]);
  assert.deepStrictEqual(ids, ["phenoage", "chrona", "chrona_age"], `${label}: orden de data-clock`);
  assertOrder(decode(html), label);
}

function cardOf(html, id) {
  const match = html.match(new RegExp(`<article[^>]*data-clock="${id}"[\\s\\S]*?</article>`));
  assert(match, `falta la tarjeta ${id}`);
  return decode(match[0]);
}

const state = app._state();
state.referenceData = payload.reference_data;

// Antes de un análisis las vistas ya muestran los tres relojes desde el registro.
state.derived = null;
assertClockOrder(app.clockCardsHtml(null), "Reloj sin análisis");
assertClockOrder(app.methodTableHtml(null), "Método sin análisis");

let warned = 0;
for (const item of payload.cases) {
  const result = item.result;
  state.derived = result;
  state.profile = {label: item.label, sex: item.sex, ageYears: item.age, labDate: "2026-10-06", contextFlags: []};
  Object.keys(state.biomarkers).forEach(field => {
    const value = item.biomarkers[field];
    state.biomarkers[field].value = value == null ? null : value;
    state.biomarkers[field].confirmed = value != null;
  });
  const label = item.label;

  // Confirmación (Cobertura en vivo)
  const readiness = app.clockReadinessHtml(app.coverageSnapshot(state.biomarkers));
  assertClockOrder(readiness, `${label} Confirmación`);
  const chronaAgeRow = decode(readiness.match(/<li[^>]*data-clock="chrona_age"[\s\S]*?<\/li>/)[0]);
  const requiredLabels = {
    creatinine: "Creatinina", glucose: "Glucosa", total_cholesterol: "Colesterol total", hdl: "HDL",
    triglycerides: "Triglicéridos", ggt: "GGT", alt: "ALT",
  };
  const missingRequired = Object.keys(requiredLabels).filter(field => item.biomarkers[field] == null);
  if (missingRequired.length) {
    assert(chronaAgeRow.includes(`Faltan: ${missingRequired.map(field => requiredLabels[field]).join(", ")}`), chronaAgeRow);
  } else {
    assert(chronaAgeRow.includes("7 de 7 resultados necesarios confirmados"), chronaAgeRow);
  }

  // Reloj Biológico: comparación de arriba y tarjetas
  assertClockOrder(app.clockExplainerHtml(), `${label} comparación`);
  const cards = app.clockCardsHtml(result);
  assertClockOrder(cards, `${label} Reloj`);
  for (const clock of registry.clocks) {
    const card = cardOf(cards, clock.id);
    for (const term of ["Qué pregunta responde", "De dónde sale", "Qué necesita", "Su límite principal"]) {
      assert(card.includes(term), `${label} ${clock.id}: falta «${term}»`);
    }
    assert(card.includes('data-needs-clinical-review="true"'), `${label} ${clock.id}: palabras simples sin revisión clínica`);
    assert(card.includes(`Fuente: ${clock.metric.source.path}`), `${label} ${clock.id}: falta la fuente de la métrica`);
    const summary = result.method_comparison.find(entry => entry.id === clock.id);
    if (summary.status === "disponible") assert(card.includes("Delta "), `${label} ${clock.id}: falta delta`);
  }
  const chronaAgeCard = cardOf(cards, "chrona_age");
  assert(!/\bMAE\b/.test(chronaAgeCard.replace("por eso no lleva MAE", "")), `${label}: Chrona Age no debe llevar MAE`);
  assert(chronaAgeCard.includes("C de Harrell") || chronaAgeCard.includes("pendiente"));
  assert(chronaAgeCard.includes("se abrió varias veces"), `${label}: falta la advertencia de la partición`);
  const shouldWarn = (result.chrona_age.out_of_model_range || []).length > 0;
  assert.strictEqual(chronaAgeCard.includes(outOfRange), shouldWarn, `${label}: aviso de winsorización`);
  if (shouldWarn) warned += 1;

  // Método
  assertClockOrder(app.methodMetricTilesHtml(), `${label} Método métricas`);
  assertClockOrder(app.methodTableHtml(result), `${label} Método tabla`);

  // Consulta y export
  const data = app.consultationData();
  assert.deepStrictEqual(data.clocks.map(clock => clock.id), ["phenoage", "chrona", "chrona_age"]);
  assertClockOrder(app.consultationSignalsHtml(data), `${label} Consulta`);
  const text = app.consultationText();
  assertOrder(text.slice(text.indexOf("SEÑALES SECUNDARIAS")), `${label} export .txt`);
  assert.strictEqual(text.includes(outOfRange), shouldWarn, `${label}: aviso en export .txt`);
  const json = JSON.stringify(data);
  assertOrder(json, `${label} export .json`);
  assert(!/"(risk_5y|score)"/.test(JSON.stringify(data.clocks)) && !/"(risk_5y|score)"/.test(JSON.stringify(data.chrona_age)));
}
assert(warned >= 1, "ningún caso ejercitó el aviso de winsorización");

console.log("clock_views_ok");
