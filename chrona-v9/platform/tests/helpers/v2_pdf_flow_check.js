// plataforma-v2: recorrido con respuestas REALES del backend (fixture 09 sintético).
// Entrada: JSON con {extract, analyze, reference}. Aplica la extracción como lo hace la pantalla, simula las
// respuestas de la persona (PCR, confirmación de datos) y dibuja las curvas con las dos referencias.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const app = require(path.join(__dirname, '..', '..', 'app', 'app.js'));
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const state = app._state();
state.referenceData = data.reference;

app.applyPdfExtraction(data.extract);
// Edad, sexo y nacimiento se confirman; la edad es toma − nacimiento.
assert.strictEqual(state.pdfReview.labDate, '2025-03-03');
assert.strictEqual(state.pdfReview.birthDate, '1985-06-14');
assert.strictEqual(state.pdfReview.sex, 'male');
assert.strictEqual(app.ageBetween(state.pdfReview.birthDate, state.pdfReview.labDate), 39);
assert.strictEqual(state.pdfReview.confirmed, false);

// Ningún número de etiqueta: FT4 = 1.21, vitamina D = 27.3.
assert.strictEqual(state.supplementary.free_t4.value, 1.21);
assert.strictEqual(state.supplementary.vitamin_d_25oh.value, 27.3);
// Rango del laboratorio capturado tal cual y bandera ↑ de triglicéridos.
assert.strictEqual(state.labReferences.glucose.texto, '70 - 99');
assert.strictEqual(state.labReferences.total_cholesterol.tipo, 'menor_a');
assert.strictEqual(state.labReferences.triglycerides.flag, '↑');

// Ficha: la curva de cada marcador del análisis trae la banda ENS/NHANES y, por separado, la del laboratorio.
state.derived = data.analyze;
const rows = app.panelRows().filter(row => row.range_available && state.labReferences[row.field]?.min != null);
assert(rows.length >= 15, `pocas filas con ambas referencias: ${rows.length}`);
for (const row of rows) {
  const curve = app.distributionCurve(row, false);
  assert(curve.includes('class="curve-band"'), row.field);
  assert(curve.includes('Según tu laboratorio'), row.field);
}
// Sistemas y los tres relojes en la respuesta del análisis.
assert.strictEqual(data.analyze.systems.length, 6);
assert.deepStrictEqual(data.analyze.method_comparison.map(item => item.id), ['phenoage', 'chrona', 'chrona_age']);
console.log(`v2_pdf_flow_check OK · ${rows.length} curvas con las dos referencias`);
