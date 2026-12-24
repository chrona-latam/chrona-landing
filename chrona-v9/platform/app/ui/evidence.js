/* Shared presentation helpers. Calculations remain on the research backend. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChronaEvidence = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const number = new Intl.NumberFormat("es-CL", {maximumFractionDigits: 8, useGrouping: false});
  const escape = value => String(value == null ? "" : value).replace(/[&<>"']/g,
    c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  function formatValue(value) {
    if (value == null || (typeof value === "string" && !value.trim()) || !Number.isFinite(Number(value))) return "—";
    return number.format(Number(value));
  }
  function table(caption, headings, rows) {
    return `<div class="accessible-table-wrap" tabindex="0" role="region" aria-label="${escape(caption)}"><table><caption>${escape(caption)}</caption>` +
      `<thead><tr>${headings.map(h => `<th scope="col">${escape(h)}</th>`).join("")}</tr></thead>` +
      `<tbody>${rows.length ? rows.map(row => `<tr>${row.map((cell, index) => index === 0
        ? `<th scope="row">${escape(cell)}</th>` : `<td>${escape(cell)}</td>`).join("")}</tr>`).join("")
        : `<tr><td colspan="${headings.length}">Sin datos disponibles.</td></tr>`}</tbody></table></div>`;
  }
  function alternative(caption, headings, rows) {
    return `<details class="data-alternative"><summary>Ver datos de ${escape(caption.toLocaleLowerCase("es"))}</summary>` +
      table(caption, headings, rows) + `</details>`;
  }
  return {formatValue, table, alternative};
}));
