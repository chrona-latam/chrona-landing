"use strict";

// Verificación de UI de procedencia (Fase 3). La invoca test_provenance_ui.py con
// respuestas reales del backend: node provenance_ui_check.js <casos.json>
// Para cada biomarcador mostrado (31 + 5) renderiza la tarjeta y el detalle y
// comprueba que la procedencia sea visible y coincida con el JSON del backend.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const app = require(path.join(__dirname, "..", "..", "app", "app.js"));
const data = require(path.join(__dirname, "..", "..", "app", "platform-data.js"));

const payload = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const SEX_PLURAL = {female: "mujeres", male: "hombres"};
const SHORT = {"ENS 2016-2017": "ENS", "NHANES 2005-2018": "NHANES"};
const expectedFields = data.biomarkerKeys.concat(data.supplementaryBiomarkerKeys);

const decode = text => text
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'").replace(/&amp;/g, "&");

function provenanceBlock(html) {
  const match = html.match(/<p class="reference-provenance[^"]*" data-provenance="([^"]+)"[^>]*>([\s\S]*?)<\/p>/);
  assert(match, "falta el bloque de procedencia");
  return {state: match[1], text: decode(match[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()};
}

// Percentil poblacional ≠ óptimo (auditoría C1): ninguna etiqueta visible de una
// posición en la distribución puede hablar de "óptimo". Se mira solo el texto
// visible; las clases CSS internas (optimal/suboptimal) no cuentan.
function assertNoOptimalWording(html, label) {
  const visible = decode(html.replace(/<[^>]+>/g, " "));
  assert(!/[óo]ptim/i.test(visible), `${label}: la posición poblacional no puede rotularse como óptimo`);
}

function expectedText(provenance) {
  const head = `Referencia: ${provenance.country} · ${provenance.source}`;
  if (provenance.state === "ens") {
    return `${head} · ${SEX_PLURAL[provenance.sex]} ${provenance.age_band} · n = ${provenance.n}`;
  }
  if (provenance.state === "ens_no_nhanes_equivalent") return `${head} · sin equivalente NHANES`;
  return `${head} — aún sin referencia chilena`;
}

let checks = 0;
const seenStates = new Set();
for (const item of payload.cases) {
  const state = app._state();
  state.referenceData = payload.reference_data;
  state.derived = item.result;
  state.profile.sex = item.sex;
  state.profile.ageYears = item.age;

  const rows = app.panelRows();
  assert.deepStrictEqual(rows.map(row => row.field), expectedFields, "el panel muestra 31 + 5 biomarcadores");
  for (const row of rows) {
    const label = `${item.label} · ${row.field}`;
    assertNoOptimalWording(app.biomarkerCardHtml(row), `${label} (tarjeta)`);
    assertNoOptimalWording(app.biomarkerDetailHtml(row.field), `${label} (detalle)`);
    assert(!/[óo]ptim/i.test(app.biomarkerLevel(row).label), `${label}: nivel rotulado como óptimo`);
    const card = provenanceBlock(app.biomarkerCardHtml(row));
    const detail = provenanceBlock(app.biomarkerDetailHtml(row.field));
    assert(card.text.startsWith("Referencia:"), `${label}: tarjeta sin procedencia visible`);
    assert(detail.text.startsWith("Referencia:"), `${label}: detalle sin procedencia visible`);

    const backend = row.reference_provenance;
    if (backend) {
      // Banda realmente usada por el backend: texto exacto, armado desde el JSON.
      assert.strictEqual(card.state, backend.state, label);
      assert.strictEqual(card.text, expectedText(backend), label);
      assert(detail.text.startsWith(expectedText(backend)), label);
      if (backend.state !== "ens") {
        assert(detail.text.includes(`${SEX_PLURAL[backend.sex]} ${backend.age_band} · n = ${backend.n}`), label);
      }
      const shortLabel = `· referencia ${SHORT[backend.source]}`;
      assert(app.percentileLabel(row).endsWith(shortLabel), `${label}: percentil sin su referencia`);
      assert(app.biomarkerDetailHtml(row.field).includes(shortLabel), `${label}: detalle sin "P.. ${shortLabel}"`);
      assert.strictEqual(backend.n, row.reference_group.n, label);
      seenStates.add(backend.state);
    } else if (row.value == null) {
      // Sin valor: la procedencia es la de la banda que se usaría (misma regla del backend).
      const expected = item.expected[row.field];
      if (expected) {
        assert.strictEqual(card.state, expected.state, label);
        assert.strictEqual(card.text, expectedText(expected), label);
      } else {
        assert.strictEqual(card.state, "unavailable", label);
      }
    } else {
      // Valor evaluado sin banda (edad/sexo no medidos o unidad no confirmada).
      assert.strictEqual(row.range_available, false, label);
      assert.strictEqual(card.state, "unavailable", label);
    }
    checks += 1;
  }
}

assert.deepStrictEqual(
  [...seenStates].sort(),
  ["ens", "ens_no_nhanes_equivalent", "nhanes_no_chilean_reference"],
  "deben aparecer los tres estados de procedencia"
);
console.log(`provenance_ui_ok ${checks} filas verificadas`);
