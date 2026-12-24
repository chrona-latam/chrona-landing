/* Appearance preference contains no clinical data. Header controls stay icon-only. */
(function (root) {
  "use strict";
  const key = "chrona.appearance";
  const modes = ["system", "light", "dark"];
  const media = root.matchMedia("(prefers-color-scheme: dark)");
  const inputs = new Set();
  const buttons = new Map();
  const meta = document.querySelector('meta[name="theme-color"]');
  let mode = "system";
  try { const saved = root.localStorage.getItem(key); if (modes.includes(saved)) mode = saved; } catch (_) {}

  function syncControls() {
    const dark = document.documentElement.dataset.theme === "dark";
    inputs.forEach(input => { input.value = mode; });
    buttons.forEach((icons, button) => {
      const label = dark ? "Activar modo claro" : "Activar modo oscuro";
      button.setAttribute("aria-label", label);
      button.title = label;
      icons.forEach(icon => icon.classList.toggle("is-current", icon.dataset.themeIcon === (dark ? "dark" : "light")));
    });
  }
  function registerControls(container) {
    container.querySelectorAll("select[data-appearance]").forEach(input => {
      if (inputs.has(input)) return;
      inputs.add(input);
      input.addEventListener("change", () => apply(input.value, true));
    });
    container.querySelectorAll("[data-theme-toggle]").forEach(button => {
      if (buttons.has(button)) return;
      buttons.set(button, [...button.querySelectorAll("[data-theme-icon]")]);
      button.addEventListener("click", () => apply(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true));
    });
    syncControls();
  }
  function render() {
    const dark = document.documentElement.dataset.a11yContrast === "inverse"
      || mode === "dark" || (mode === "system" && media.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dataset.appearance = mode;
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    meta?.setAttribute("content", dark ? "#18171e" : "#f7f7fa");
    syncControls();
  }
  function apply(next, persist) {
    mode = modes.includes(next) ? next : "system";
    if (persist && document.documentElement.dataset.a11yContrast === "inverse") {
      root.dispatchEvent(new CustomEvent("chrona:appearance-request"));
    }
    render();
    if (persist) { try { root.localStorage.setItem(key, mode); } catch (_) {} }
  }
  apply(mode, false);
  media.addEventListener("change", () => apply(mode, false));
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => registerControls(document), {once:true});
  else registerControls(document);
  root.ChronaTheme = {apply, getMode: () => mode, registerControls, refresh:render};
}(window));
