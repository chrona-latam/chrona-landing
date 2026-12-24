"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const modulePath = path.join(__dirname, "..", "app", "platform-data.js");
const referencePath = path.join(__dirname, "..", "backend", "reference_ranges.json");
const modelReferencePath = path.join(__dirname, "..", "models", "demo_reference.json");
const platform = require(modulePath);
const reference = JSON.parse(fs.readFileSync(referencePath, "utf8"));
const modelReference = JSON.parse(fs.readFileSync(modelReferencePath, "utf8"));

const expectedFields = [
  "albumin", "creatinine", "bun", "uric_acid", "calcium", "phosphorus", "sodium",
  "potassium", "chloride", "alt", "ast", "ggt", "alkaline_phosphatase", "bilirubin",
  "wbc", "lymphocyte_pct", "monocyte_pct", "neutrophil_pct", "rbc", "hemoglobin",
  "hematocrit", "mcv", "rdw", "platelets", "hba1c", "glucose", "hdl",
  "total_cholesterol", "ldl", "triglycerides", "crp"
];

assert.strictEqual(platform.coreBiomarkerCount, 31);
assert.deepStrictEqual(platform.biomarkerKeys, expectedFields);
assert.deepStrictEqual(Object.keys(platform.biomarkers), expectedFields);
assert.deepStrictEqual(Object.keys(reference.biomarkers), expectedFields);

for (const field of expectedFields) {
  const spec = platform.biomarkers[field];
  assert(spec.label && typeof spec.label === "string", `${field} necesita etiqueta`);
  assert.strictEqual(spec.unit, reference.biomarkers[field].unit, `${field} debe conservar la unidad canónica`);
  assert(spec.description && typeof spec.description === "string", `${field} necesita descripción`);
  assert(platform.systems[spec.primarySystem], `${field} necesita un sistema principal válido`);
  assert(spec.systems.includes(spec.primarySystem), `${field} debe incluir su sistema principal`);
  assert(spec.systems.every(systemId => platform.systems[systemId]), `${field} contiene un sistema desconocido`);
}

assert.deepStrictEqual(
  Object.keys(platform.systems),
  ["metabolic", "immune_inflammatory", "hematological", "renal", "hepatic", "cardiometabolic"]
);
for (const [systemId, system] of Object.entries(platform.systems)) {
  assert(system.label && system.description);
  assert(system.biomarkerKeys.length > 0, `${systemId} no puede quedar vacío`);
  assert.deepStrictEqual(system.biomarkerKeys, modelReference.systems[systemId], `${systemId} debe conservar el mapeo auditado`);
  for (const field of system.biomarkerKeys) {
    assert(platform.biomarkers[field].systems.includes(systemId));
  }
}

assert(!Object.prototype.hasOwnProperty.call(platform.biomarkers, "ferritin"));
assert.strictEqual(platform.contextualExtras.ferritin.core, false);
assert.strictEqual(platform.contextualExtras.ferritin.system, "hematological");

const expectedMarked = ["creatinine", "uric_acid", "alt", "ggt", "hemoglobin", "hdl"].sort();
const marked = expectedFields.filter(field => platform.biomarkers[field].markedSexDifference).sort();
assert.deepStrictEqual(marked, expectedMarked);
for (const field of marked) {
  const evidence = platform.biomarkers[field].sexDifference;
  assert.strictEqual(evidence.badge, "Distribución diferenciada por sexo");
  assert(evidence.sourceIds.includes("local_age_sex_quantiles"));
  assert(evidence.sourceIds.every(sourceId => platform.sources[sourceId]));
}

assert.strictEqual(platform.biomarkers.chloride.referenceAvailability.female, true);
assert.strictEqual(platform.biomarkers.chloride.referenceAvailability.male, false);
assert(platform.biomarkers.chloride.referenceAvailability.note);

assert.deepStrictEqual(
  Object.keys(platform.physiologicalContexts),
  ["menstrual_cycle", "hormonal_contraception", "pregnancy_postpartum", "perimenopause", "menopause", "hormone_therapy"]
);
for (const context of Object.values(platform.physiologicalContexts)) {
  assert.strictEqual(context.annotationOnly, true);
  assert.strictEqual(context.calculationEffect, "none");
  assert(context.affectedBiomarkers.length > 0);
  assert(context.affectedBiomarkers.every(field => expectedFields.includes(field)));
  assert(context.contextualExtras.every(field => platform.contextualExtras[field]));
}

const observedValues = {
  glucose: { value: 91, unit: "mg/dL", confirmed: true },
  hemoglobin: { value: 13.2, unit: "g/dL", confirmed: true }
};
const valuesBeforeAnnotations = JSON.stringify(observedValues);
const annotations = platform.helpers.contextAnnotations([
  "perimenopause", "unknown_context", "perimenopause", "menstrual_cycle"
]);
assert.deepStrictEqual(annotations.map(item => item.id), ["perimenopause", "menstrual_cycle"]);
assert.strictEqual(JSON.stringify(observedValues), valuesBeforeAnnotations);
assert(annotations.every(item => item.annotationOnly && item.calculationEffect === "none"));

assert.strictEqual(platform.trajectoryScenarios.length, 5);
assert(platform.trajectoryNotice.includes("no predictivos"));
for (const scenario of platform.trajectoryScenarios) {
  assert.strictEqual(scenario.magnitude, null);
  assert(scenario.direction && scenario.evidenceFrame);
  assert(scenario.biomarkerKeys.every(field => expectedFields.includes(field)));
}

assert(platform.consultationQuestions.length >= 5);
assert(platform.consultationQuestions.every(question => question.startsWith("¿") && question.endsWith("?")));

const exportedCopy = JSON.stringify({
  biomarkers: platform.biomarkers,
  systems: platform.systems,
  contextualExtras: platform.contextualExtras,
  contexts: platform.physiologicalContexts,
  trajectoryNotice: platform.trajectoryNotice,
  trajectoryScenarios: platform.trajectoryScenarios,
  consultationQuestions: platform.consultationQuestions,
  importTemplates: platform.importTemplates
}).toLocaleLowerCase("es");
const disallowedPhrases = [
  ["clínicamente", " validado"].join(""),
  ["edad biológica", " exacta"].join(""),
  ["organ", " age"].join(""),
  ["edad de tus", " órganos"].join(""),
  ["reemplaza al", " médico"].join(""),
  ["diagnós", "tico"].join(""),
  ["detecta", " enfermedades"].join(""),
  ["pre", "dice"].join("")
];
for (const phrase of disallowedPhrases) {
  assert(!exportedCopy.includes(phrase), `El copy contiene una expresión no permitida: ${phrase}`);
}

const csv = platform.helpers.buildCsvTemplate();
const csvLines = csv.trimEnd().split(/\r?\n/);
assert.strictEqual(csvLines.length, 2);
assert.deepStrictEqual(csvLines[0].split(","), ["age_years", "sex", "lab_date", "context_flags"].concat(expectedFields));
assert.strictEqual(csvLines[1].split(",").length, 35);

const jsonTemplate = platform.helpers.buildJsonTemplateObject();
assert.strictEqual(jsonTemplate.schemaVersion, "chrona-import-v1");
assert.deepStrictEqual(Object.keys(jsonTemplate.biomarkers), expectedFields);
for (const field of expectedFields) {
  assert.deepStrictEqual(jsonTemplate.biomarkers[field], {
    value: null,
    unit: platform.biomarkers[field].unit,
    source: "json",
    confirmed: false
  });
}
assert.deepStrictEqual(JSON.parse(platform.helpers.buildJsonTemplate()), jsonTemplate);

assert(Object.isFrozen(platform));
assert(Object.isFrozen(platform.biomarkers));
assert(Object.isFrozen(platform.biomarkers.glucose));
const originalLabel = platform.biomarkers.glucose.label;
try {
  platform.biomarkers.glucose.label = "Cambio";
} catch (_) {
  // El modo estricto puede lanzar; en ambos casos la estructura debe permanecer intacta.
}
assert.strictEqual(platform.biomarkers.glucose.label, originalLabel);

const browserSource = fs.readFileSync(modulePath, "utf8");
const browserContext = {};
vm.createContext(browserContext);
vm.runInContext(browserSource, browserContext, { filename: "platform-data.js" });
assert(browserContext.ChronaPlatformData);
assert.strictEqual(browserContext.ChronaPlatformData.coreBiomarkerCount, 31);
assert.strictEqual(browserContext.ChronaPlatformData.biomarkers.glucose.unit, "mg/dL");

console.log("platform-data v5: esquema, copy, contextos y plantillas verificados");
