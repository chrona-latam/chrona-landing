(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChronaIcons = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  function icon(name) {
    const safe = /^[a-z0-9_-]+$/.test(name) ? name : "circle-help";
    return `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><use href="ui/icons.svg?v=6af35d762a31#${safe}"></use></svg>`;
  }
  function mount() {
    document.querySelectorAll("[data-icon]").forEach(el => { el.innerHTML = icon(el.dataset.icon); });
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
    else mount();
  }
  return {icon, mount};
}));
