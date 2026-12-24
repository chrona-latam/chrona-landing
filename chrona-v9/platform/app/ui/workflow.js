/* Pure flow rules. Saved results never need access to an original PDF. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ChronaWorkflow = factory();
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function pdfSourceIssues(sources) {
    const docs = (sources || []).map(source => source.data?.document || {}).filter(doc => doc.text_layer !== false || doc.extraction_method === 'indra_ocr');
    const issues = [];
    const checks = [
      ["fecha_toma", "fechas_toma_distintas_entre_informes", "Los informes tienen fechas de toma distintas."],
      ["fecha_nacimiento", "fechas_nacimiento_distintas_entre_informes", "Las fechas de nacimiento no coinciden."],
      ["sex", "sexo_distinto_entre_informes", "Los datos de sexo no coinciden."],
      ["edad_impresa", "edad_distinta_entre_informes", "Las edades impresas no coinciden."],
    ];
    checks.forEach(([field, reason, message]) => {
      const values = new Set(docs.map(doc => doc[field]).filter(value => value != null && value !== ""));
      if (values.size > 1 || docs.some(doc => doc[`${field}_reason`] === reason
        || (doc[`${field}_candidatas`] || []).length > 1)) issues.push(message);
    });
    return issues;
  }
  // Only compare what is present. A year of age can change at the birthday.
  // This is a conflict check for a series, never an identity check.
  function historyIssue(entries) {
    let earliest = -Infinity, latest = Infinity, group = "";
    for (const {date, sex, age} of entries) {
      if (group && sex && group !== sex) return "Cambió el sexo usado en la comparación.";
      if (sex) group = sex;
      if (!Number.isFinite(age) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const year = Number(date.slice(0, 4)) - Math.floor(age);
      earliest = Math.max(earliest, year - 1);
      latest = Math.min(latest, year);
      if (earliest > latest) return "Las edades no concuerdan con las fechas de las tomas.";
    }
    return "";
  }
  function measurement(entry, field) {
    const item = entry.biomarkers?.[field] || entry.supplementary?.[field];
    if (!item?.confirmed || item.value == null || String(item.value).trim()==='' || !Number.isFinite(Number(item.value))) return null;
    const row = (entry.derived?.biomarkers || []).find(row => row.field === field);
    const evidence = entry.inputEvidence?.[field] || {};
    return {
      id: entry.id, date: entry.labDate, sex: entry.profile?.sex, age: entry.profile?.ageYears, value: Number(item.value), unit: item.unit || row?.unit || "",
      anchors: row?.range_available ? row.percentile_anchors || null : null,
      provenance: row?.reference_provenance || null,
      referenceVersion: entry.derived?.analysis_versions?.references || null,
      laboratory: evidence.laboratory || null, method: evidence.method || null,
      unitError: Boolean(item.unitError),
      // A bounded population percentile does not make the laboratory value bounded.
      limited: /^\s*[<>≤≥]/.test(evidence.printedValue || ''),
      printedValue: evidence.printedValue || '', printedUnit: evidence.printedUnit || '',
    };
  }
  const normalized = value => String(value || "").trim().toLocaleLowerCase("es");
  function comparisonReason(before, after) {
    if (!before || !after) return "Falta un resultado confirmado.";
    const issue = historyIssue([before, after]);
    if (issue) return issue;
    if (before.limited || after.limited) return "El informe expresa un límite, no un valor exacto para calcular la diferencia.";
    if (!before.unit || before.unit !== after.unit || before.unitError || after.unitError) return "Unidades no comparables.";
    if (!before.referenceVersion || !after.referenceVersion) return "No se pudo comprobar que ambas mediciones usen la misma referencia.";
    if (before.referenceVersion !== after.referenceVersion) return "Cambió la referencia usada para comparar los resultados.";
    if (!before.laboratory || !after.laboratory || !before.method || !after.method) return "Laboratorio o método no informado; comparabilidad no verificada.";
    if (normalized(before.laboratory) !== normalized(after.laboratory) || normalized(before.method) !== normalized(after.method)) return "Cambió el laboratorio o el método.";
    return "";
  }
  function commonAnchors(points) {
    if (!points.length || points.some(point => !point.anchors)) return null;
    const signature = point => JSON.stringify([point.referenceVersion, point.anchors, point.provenance]);
    return points.every(point => signature(point) === signature(points[0])) ? points[0].anchors : null;
  }
  function clockComparisonKey(entry, clock) {
    const version = entry.derived?.analysis_versions?.clocks?.[clock.id];
    if (!version) return null;
    const fields = Object.keys(entry.biomarkers || {}).filter(field => entry.biomarkers[field]?.confirmed).sort();
    const points = fields.map(field => measurement(entry, field));
    if (!points.length || points.some(point => !point || !point.laboratory || !point.method || !point.referenceVersion || point.unitError)) return null;
    return JSON.stringify([version, entry.derived.analysis_versions.registry, points.map(point => [point.unit, point.referenceVersion, normalized(point.laboratory), normalized(point.method)]) , fields]);
  }
  return {pdfSourceIssues, historyIssue, measurement, comparisonReason, commonAnchors, clockComparisonKey};
}));
