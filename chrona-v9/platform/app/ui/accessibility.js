/* Adapted from pagina_fcv/src/components/accessibility-preferences.tsx.
 * Display preferences only. No laboratory data is read or stored here. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else { root.ChronaAccessibility = api; api.start(root); }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const key = "chrona.accessibility.v1";
  const defaults = {contrast:"default", cursor:false, fontFamily:"default", imageDescriptions:false,
    lineHeight:false, links:false, motion:false, textAlign:"default", textScale:"default"};
  const choices = {
    contrast:["default","deuteranopia","protanopia","tritanopia","high","inverse","grayscale"],
    textScale:["default","110","120","130","150","200"],
    textAlign:["default","left","center","right"], fontFamily:["default","arial","georgia","dyslexic"]
  };
  function sanitize(value) {
    const result = {...defaults};
    if (!value || typeof value !== "object" || Array.isArray(value)) return result;
    for (const name of Object.keys(defaults)) {
      if (choices[name]) result[name] = choices[name].includes(value[name]) ? value[name] : defaults[name];
      else result[name] = value[name] === true;
    }
    return result;
  }
  let reduced = false;
  function start(win) {
    const doc = win.document;
    const media = win.matchMedia("(prefers-reduced-motion: reduce)");
    let preferences = {...defaults};
    let observer;
    let descriptionsEnabled = false;
    let panel;
    let returnFocus;
    try { preferences = sanitize(JSON.parse(win.localStorage.getItem(key))); } catch (_) {}
    function describeImage(img) {
      if (img.closest("dialog")) return;
      const alt = (img.getAttribute("alt") || "").trim();
      let note = img.nextElementSibling;
      if (!note?.classList.contains("a11y-image-description")) note = null;
      if (!alt) { note?.remove(); return; }
      if (!note) {
        note = doc.createElement("span");
        note.className = "a11y-image-description";
        note.setAttribute("aria-hidden", "true");
        img.insertAdjacentElement("afterend", note);
      }
      if (note.textContent !== alt) note.textContent = alt;
    }
    function descriptions(scope) {
      if (scope.nodeType === 1 && scope.matches("img[alt]")) describeImage(scope);
      scope.querySelectorAll("img[alt]").forEach(describeImage);
    }
    function syncImages() {
      if (preferences.imageDescriptions === descriptionsEnabled) return;
      descriptionsEnabled = preferences.imageDescriptions;
      if (!descriptionsEnabled) {
        observer?.disconnect(); observer = undefined;
        doc.querySelectorAll(".a11y-image-description").forEach(el => el.remove());
        return;
      }
      descriptions(doc);
      observer = new MutationObserver(records => {
        for (const record of records) {
          if (record.type === "attributes") { describeImage(record.target); continue; }
          record.addedNodes.forEach(node => { if (node.nodeType === 1) descriptions(node); });
          record.removedNodes.forEach(node => {
            if (node.nodeType !== 1) return;
            if (node.matches("img") && record.nextSibling?.classList?.contains("a11y-image-description")) record.nextSibling.remove();
            if (node.matches(".a11y-image-description") && record.previousSibling?.matches?.("img[alt]")) describeImage(record.previousSibling);
          });
        }
      });
      observer.observe(doc.body, {childList:true,subtree:true,attributes:true,attributeFilter:["alt"]});
    }
    function apply(persist) {
      const html = doc.documentElement;
      const wasReduced = reduced;
      reduced = media.matches || preferences.motion;
      const values = {Contrast:preferences.contrast,Text:preferences.textScale,Align:preferences.textAlign,
        Font:preferences.fontFamily,Motion:reduced ? "reduce" : "default",Cursor:preferences.cursor ? "large" : "default",
        Links:preferences.links ? "highlight" : "default",LineHeight:preferences.lineHeight ? "wide" : "default",
        Images:preferences.imageDescriptions ? "show" : "default"};
      Object.entries(values).forEach(([name,value]) => { html.dataset["a11y"+name] = value; });
      win.ChronaTheme?.refresh();
      if (reduced && !wasReduced) doc.getAnimations().forEach(animation => animation.cancel());
      if (doc.body) syncImages();
      if (persist) {
        try { win.localStorage.setItem(key, JSON.stringify(preferences)); }
        catch (_) { if (panel) panel.querySelector("[data-a11y-status]").textContent = "Los cambios funcionan ahora, pero este navegador no permite guardarlos para la próxima visita."; }
      }
    }
    apply(false);
    media.addEventListener("change", () => apply(false));
    win.addEventListener("chrona:appearance-request", () => {
      if (preferences.contrast !== "inverse") return;
      preferences.contrast = "high";
      apply(true);
      const contrastControl = panel?.querySelector('[data-a11y-setting="contrast"]');
      if (contrastControl) contrastControl.value = "high";
    });
    const select = (name,label,options,help="") => `<label class="a11y-select">${label}<select data-a11y-setting="${name}"${help ? ` aria-describedby="a11y-${name}-help"` : ""}>${options.map(([value,text]) => `<option value="${value}">${text}</option>`).join("")}</select></label>${help ? `<p class="a11y-help" id="a11y-${name}-help">${help}</p>` : ""}`;
    const toggle = (name,label) => `<label class="a11y-toggle"><span>${label}</span><input type="checkbox" role="switch" data-a11y-setting="${name}"></label>`;
    const icon = name => `<svg class="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="ui/icons.svg?v=6af35d762a31#${name}"></use></svg>`;
    const disclosure = (title,description,symbol) => `<summary>${icon(symbol)}<span><strong>${title}</strong><small>${description}</small></span></summary>`;
    function mount() {
      panel = doc.createElement("dialog");
      panel.className = "a11y-panel";
      panel.id = "accessibilityPanel";
      panel.setAttribute("aria-labelledby", "accessibilityTitle");
      panel.setAttribute("aria-describedby", "accessibilityIntro");
      panel.innerHTML = `<header class="a11y-header"><div><h2 id="accessibilityTitle" tabindex="-1">Accesibilidad</h2><p id="accessibilityIntro">Ajusta la lectura a tu preferencia.</p></div><button type="button" class="icon-button" data-a11y-close aria-label="Cerrar accesibilidad">${icon("x")}</button></header>` +
        `<div class="a11y-body"><section class="a11y-primary" aria-label="Ajustes rápidos"><label class="a11y-select" for="a11y-text-size">Tamaño de letra</label><div class="a11y-size-controls"><button type="button" data-size-step="-1" aria-label="Reducir tamaño de letra">A−</button><select id="a11y-text-size" data-a11y-setting="textScale"><option value="default">100 %</option><option value="110">110 %</option><option value="120">120 %</option><option value="130">130 %</option><option value="150">150 %</option><option value="200">200 %</option></select><button type="button" data-size-step="1" aria-label="Aumentar tamaño de letra">A+</button></div>` +
        `<div class="a11y-preview"><span>Vista previa</span><p>Este es un ejemplo de cómo se verá el texto.</p></div>` +
        toggle("lineHeight","Más espacio entre líneas") + `</section>` +
        `<div class="a11y-options-label">Más ajustes</div><details>` + disclosure("Tipo de letra y alineación","Fuente y posición del texto","file-text") + `<div class="a11y-group">` +
        select("fontFamily","Tipo de letra",[["default","Inter (predeterminada)"],["arial","Arial"],["georgia","Georgia"],["dyslexic","OpenDyslexic"]],"Elige el tipo de letra que prefieras.") +
        select("textAlign","Alineación del texto",[["default","La original"],["left","A la izquierda"],["center","Al centro"],["right","A la derecha"]]) + `</div></details>` +
        `<details>` + disclosure("Colores y contraste","Apariencia, contraste y enlaces","sun") + `<div class="a11y-group">` +
        `<label class="a11y-select">Apariencia<select data-appearance aria-label="Apariencia"><option value="system">Seguir mi dispositivo</option><option value="light">Clara</option><option value="dark">Oscura</option></select></label>` +
        select("contrast","Colores y contraste",[["default","Colores de CHRONA"],["high","Alto contraste"],["inverse","Contraste inverso"],["grayscale","Blanco y negro"],["deuteranopia","Paleta para deuteranopia"],["protanopia","Paleta para protanopia"],["tritanopia","Paleta para tritanopia"]],"Elige los colores que distingas mejor. El contraste inverso usa fondo oscuro.") +
        toggle("cursor","Cursor más grande") + toggle("links","Resaltar los enlaces") + `</div></details>` +
        `<details>` + disclosure("Movimiento e imágenes","Animaciones y descripciones","sliders-horizontal") + `<div class="a11y-group">` +
        toggle("motion","Reducir el movimiento") + `<p class="a11y-help">También respetamos el ajuste de tu dispositivo.</p>` +
        toggle("imageDescriptions","Mostrar la descripción de las imágenes") + `<p class="a11y-help">Muestra las descripciones disponibles.</p></div></details>` +
        `<p class="a11y-privacy">${icon("lock-keyhole")}<span>Se guarda en este navegador.<br>Tus resultados no cambian.</span></p></div>` +
        `<footer class="a11y-footer"><p class="a11y-help" data-a11y-status role="status"></p><div><button type="button" class="button button-quiet" data-a11y-reset aria-label="Restablecer estos ajustes">Restablecer</button><button type="button" class="button button-primary" data-a11y-close>Listo ${icon("check")}</button></div></footer>`;
      doc.body.appendChild(panel);
      const body = panel.querySelector(".a11y-body");
      const title = panel.querySelector("h2");
      const controls = [...panel.querySelectorAll("[data-a11y-setting]")];
      const sizeButtons = [...panel.querySelectorAll("[data-size-step]")];
      function sync() {
        controls.forEach(input => { const value = preferences[input.dataset.a11ySetting]; if (input.type === "checkbox") input.checked = value; else input.value = value; });
        const index = choices.textScale.indexOf(preferences.textScale);
        sizeButtons.forEach(button => { button.disabled = Number(button.dataset.sizeStep) < 0 ? index === 0 : index === choices.textScale.length - 1; });
      }
      sync();
      controls.forEach(input => input.addEventListener("change", () => {
        preferences = sanitize({...preferences,[input.dataset.a11ySetting]:input.type === "checkbox" ? input.checked : input.value});
        apply(true); sync();
      }));
      sizeButtons.forEach(button => button.addEventListener("click", () => {
        const index = choices.textScale.indexOf(preferences.textScale) + Number(button.dataset.sizeStep);
        preferences.textScale = choices.textScale[Math.max(0, Math.min(choices.textScale.length - 1, index))];
        apply(true); sync();
      }));
      panel.querySelectorAll("[data-a11y-close]").forEach(button => button.addEventListener("click", () => panel.close()));
      panel.addEventListener("keydown", event => {
        if (event.key !== "Tab") return;
        const targets = [...panel.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex]')]
          .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
        const first = targets[0], last = targets[targets.length - 1];
        if (event.shiftKey && (doc.activeElement === first || doc.activeElement === title)) {
          event.preventDefault(); last?.focus();
        } else if (!event.shiftKey && doc.activeElement === last) {
          event.preventDefault(); first?.focus();
        }
      });
      panel.addEventListener("close", () => { doc.querySelectorAll("[data-accessibility-open]").forEach(button => button.setAttribute("aria-expanded","false")); returnFocus?.focus({preventScroll:true}); });
      panel.addEventListener("click", event => { if (event.target === panel) { const r = panel.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) panel.close(); } });
      panel.querySelector("[data-a11y-reset]").addEventListener("click", () => {
        preferences = {...defaults};
        try { win.localStorage.removeItem(key); } catch (_) {}
        apply(false); sync();
        panel.querySelector("[data-a11y-status]").textContent = "Se restablecieron los ajustes de lectura. Tus exámenes y la apariencia elegida se conservan.";
      });
      doc.querySelectorAll("[data-accessibility-open]").forEach(button => {
        button.hidden = false;
        button.setAttribute("aria-controls",panel.id);
        button.setAttribute("aria-haspopup","dialog");
        button.setAttribute("aria-expanded","false");
        button.addEventListener("click", () => { returnFocus = button; panel.showModal(); button.setAttribute("aria-expanded","true"); body.scrollTop = 0; title.focus({preventScroll:true}); });
      });
      win.ChronaTheme?.registerControls(panel);
      syncImages();
    }
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded",mount,{once:true}); else mount();
  }
  return {sanitize,defaults:{...defaults},isMotionReduced:() => reduced,start};
}));
