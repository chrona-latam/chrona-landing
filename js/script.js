(() => {
  "use strict";
  var motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  var mobileQuery = window.matchMedia("(max-width: 1180px)");
  var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-panel-tab]"));

  function activateTab(nextTab, moveFocus) {
    tabs.forEach(function (tab) {
      var selected = tab === nextTab;
      var panel = document.getElementById(tab.getAttribute("aria-controls"));

      tab.setAttribute("aria-selected", String(selected));
      tab.setAttribute("tabindex", selected ? "0" : "-1");
      if (panel) panel.hidden = !selected;
    });
    document.querySelectorAll(".session-steps [data-step]").forEach(function (step) {
      var on = step.getAttribute("data-step") === nextTab.id;
      step.classList.toggle("is-active", on);
      if (on) step.setAttribute("aria-current", "step"); else step.removeAttribute("aria-current");
    });

    document.querySelectorAll(".session-guide [data-guide]").forEach(function (step) {
      var on = step.getAttribute("data-guide") === nextTab.id;
      if (on && step.hidden) {
        step.hidden = false;
        step.classList.remove("is-in");
        void step.offsetWidth;
        step.classList.add("is-in");
      } else if (!on) step.hidden = true;
    });

    if (moveFocus) nextTab.focus({ preventScroll: true });
  }

  // Los pasos de la sesión también abren su vista.
  document.querySelectorAll(".session-steps [data-step]").forEach(function (step) {
    step.addEventListener("click", function () {
      var tab = document.getElementById(step.getAttribute("data-step"));
      if (tab) activateTab(tab, false);
    });
  });
  var firstTab = tabs.filter(function (t) { return t.getAttribute("aria-selected") === "true"; })[0];
  if (firstTab) activateTab(firstTab, false);

  tabs.forEach(function (tab, index) {
    tab.addEventListener("click", function () {
      activateTab(tab, false);
    });

    tab.addEventListener("keydown", function (event) {
      var nextIndex = index;

      if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = tabs.length - 1;
      else return;

      event.preventDefault();
      activateTab(tabs[nextIndex], true);
    });
  });


  // La barra de vistas aparece solo al presionar «Ver mis resultados» (o al avanzar con la guía).
  function unlockDemo() {
    document.querySelectorAll(".demo.is-locked, .session-layout.is-locked").forEach(function (el) { el.classList.remove("is-locked"); });
  }

  // Botón de la pantalla de inicio del ejemplo: abre la vista indicada.
  document.querySelectorAll("[data-go-tab]").forEach(function (button) {
    button.addEventListener("click", function () {
      if (button.getAttribute("data-go-tab") !== "tabInicio") unlockDemo();
      var tab = document.getElementById(button.getAttribute("data-go-tab"));
      if (tab) activateTab(tab, true);
    });
  });

  // Inicio del ejemplo: "subir" el PDF simula la lectura y luego habilita los resultados.
  document.querySelectorAll(".upload").forEach(function (box) {
    var go = box.querySelector("[data-upload]");
    var bar = box.querySelector(".upload-bar");
    var steps = box.querySelectorAll(".upload-steps li");
    if (!go) return;
    go.addEventListener("click", function () {
      box.setAttribute("data-state", "loading");
      var quick = motionQuery.matches;
      var total = quick ? 300 : 2600;
      var start = performance.now();
      function tick(now) {
        var t = Math.min(1, (now - start) / total);
        bar.style.setProperty("--p", (t * 100).toFixed(1) + "%");
        bar.setAttribute("aria-valuenow", String(Math.round(t * 100)));
        steps.forEach(function (li, i) {
          li.classList.toggle("is-done", t >= (i + 1) / steps.length);
          li.classList.toggle("is-active", t < (i + 1) / steps.length && t >= i / steps.length);
        });
        if (t < 1) requestAnimationFrame(tick);
        else window.setTimeout(function () {
          box.setAttribute("data-state", "done");
          var next = box.querySelector(".welcome-go");
          if (next) next.focus({ preventScroll: true });
        }, quick ? 0 : 250);
      }
      requestAnimationFrame(tick);
    });
  });

  // Biomarcadores: la tarjeta derecha es un explorador. Eliges sistema, luego biomarcador, y se muestra su ficha.
  var bioDataEl = document.getElementById("bioData");
  var bioDetail = document.getElementById("bioDetail");
  var bxList = document.getElementById("bxList");
  var bxDesc = document.getElementById("bxSysDesc");
  if (bioDataEl && bioDetail) {
    var bioData = JSON.parse(bioDataEl.textContent);
    var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
    var currentBio = null;
    function showBio(key) {
      var b = bioData.bm[key];
      if (!b) return;
      currentBio = key;
      if (bxList) bxList.querySelectorAll("[data-bm]").forEach(function (el) {
        el.setAttribute("aria-pressed", String(el.getAttribute("data-bm") === key));
      });
      var chips = b.p
        ? '<li class="is-prov">Complementario</li>'
        : b.s.map(function (id) { return "<li>" + esc(bioData.sys[id] || id) + "</li>"; }).join("");
      var body = b.p
        ? '<p class="bio-detail-pending">Se muestra con su referencia poblacional por edad y sexo.</p>'
        : "<dl>" +
          "<div><dt>Qué es</dt><dd>" + esc(b.w) + "</dd></div>" +
          "<div><dt>Por qué importa</dt><dd>" + esc(b.y) + "</dd></div>" +
          "<div><dt>Se lee junto a</dt><dd>" + esc(b.c) + "</dd></div>" +
          "</dl>";
      document.getElementById("bioDetailHead").innerHTML =
        '<header><div class="bio-detail-title"><h4>' + esc(b.l) + '</h4><span class="bio-detail-unit">' + esc(b.u) + "</span></div>" +
        '<ul class="bio-detail-chips">' + chips +
        (b.x ? '<li class="is-sex">Distribución diferenciada por sexo</li>' : "") + "</ul></header>";
      document.getElementById("bioDetailBody").innerHTML = body;
      drawChart();
      bioDetail.classList.remove("is-in");
      void bioDetail.offsetWidth;
      bioDetail.classList.add("is-in");
    }
    // Curva de referencia: se arma con los percentiles reales (P2,5…P97,5) del grupo de sexo y edad elegido.
    var bioRef = JSON.parse(document.getElementById("bioRef").textContent);
    var lowAge = function (a) { return parseInt(a, 10); };
    var midAge = function (a) { var m = a.match(/(\d+)\D+(\d+)/); return m ? (+m[1] + +m[2]) / 2 : parseInt(a, 10) + 5; };
    var chartSex = "f", chartAge = "50–59";
    var svg = document.getElementById("bxSvg");
    var ageSel = document.getElementById("bxAge");
    var meta = document.getElementById("bxMeta");
    var sexBtns = document.querySelectorAll(".bx-seg [data-sex]");
    var NS = "http://www.w3.org/2000/svg";
    var num = function (v) { return Number(v).toLocaleString("es-CL", { maximumFractionDigits: 2 }); };
    function el(tag, attrs, text) {
      var n = document.createElementNS(NS, tag);
      for (var k in attrs) n.setAttribute(k, attrs[k]);
      if (text != null) n.textContent = text;
      svg.appendChild(n);
      return n;
    }
    function drawChart() {
      var ref = bioRef[currentBio] || {};
      var b = bioData.bm[currentBio];
      var bandsOf = function (sx) {
        return Object.keys(ref).filter(function (k) { return k.indexOf(sx + "|") === 0; })
          .map(function (k) { return k.slice(2); }).sort(function (x, y) { return lowAge(x) - lowAge(y); });
      };
      var has = function (sx) { return bandsOf(sx).length > 0; };
      sexBtns.forEach(function (btn) { btn.disabled = !has(btn.getAttribute("data-sex")); });
      if (!has(chartSex) && has(chartSex === "f" ? "m" : "f")) chartSex = chartSex === "f" ? "m" : "f";
      sexBtns.forEach(function (btn) { btn.setAttribute("aria-pressed", String(btn.getAttribute("data-sex") === chartSex)); });
      var avail = bandsOf(chartSex);
      var age = chartAge;
      if (avail.indexOf(age) === -1 && avail.length) {
        var want = midAge(chartAge);
        age = avail.slice().sort(function (x, y) { return Math.abs(midAge(x) - want) - Math.abs(midAge(y) - want); })[0];
      }
      ageSel.innerHTML = avail.map(function (a) { return '<option value="' + a + '"' + (a === age ? " selected" : "") + ">" + a + " años</option>"; }).join("");
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      var band = ref[chartSex + "|" + age];
      if (!band) { meta.textContent = "Sin referencia poblacional disponible."; return; }
      var W = Math.round(Math.max(300, Math.min(640, svg.getBoundingClientRect().width || 600)));
      svg.setAttribute("viewBox", "0 0 " + W + " 214");
      var q = band[0], L = 18, Rr = W - 18, top = 40, base = 164;
      var span = (q[6] - q[0]) || Math.abs(q[3]) || 1;
      var xmin = q[0] - span * 0.14, xmax = q[6] + span * 0.14;
      var X = function (v) { return L + (v - xmin) / (xmax - xmin) * (Rr - L); };
      var minw = span * 0.02, mass = [7.5, 15, 25, 25, 15, 7.5];
      var dens = mass.map(function (m, i) { return m / Math.max(q[i + 1] - q[i], minw); });
      var tail = 2.5 / Math.max(span * 0.14, minw);
      var pts = [[xmin, 0]];
      for (var i = 0; i < 7; i++) {
        var left = i === 0 ? tail : dens[i - 1], right = i === 6 ? tail : dens[i];
        pts.push([q[i], (left + right) / 2]);
      }
      pts.push([xmax, 0]);
      pts = pts.reduce(function (acc, p) {
        var last = acc[acc.length - 1];
        if (last && Math.abs(X(p[0]) - X(last[0])) < 0.5) last[1] = Math.max(last[1], p[1]); else acc.push(p.slice());
        return acc;
      }, []);
      var ymax = Math.max.apply(null, pts.map(function (p) { return p[1]; })) || 1;
      var P = pts.map(function (p) { return [X(p[0]), base - p[1] / ymax * (base - top)]; });
      var d = "M" + P[0][0].toFixed(1) + " " + P[0][1].toFixed(1);
      for (var j = 0; j < P.length - 1; j++) {
        var p0 = P[j - 1] || P[j], p1 = P[j], p2 = P[j + 1], p3 = P[j + 2] || p2;
        var c1x = Math.min(Math.max(p1[0] + (p2[0] - p0[0]) / 6, p1[0]), p2[0]);
        var c2x = Math.max(Math.min(p2[0] - (p3[0] - p1[0]) / 6, p2[0]), p1[0]);
        var c1y = Math.min(p1[1] + (p2[1] - p0[1]) / 6, base), c2y = Math.min(p2[1] - (p3[1] - p1[1]) / 6, base);
        d += " C" + c1x.toFixed(1) + " " + c1y.toFixed(1) + " " + c2x.toFixed(1) + " " + c2y.toFixed(1) + " " + p2[0].toFixed(1) + " " + p2[1].toFixed(1);
      }
      var area = d + " L" + P[P.length - 1][0].toFixed(1) + " " + base + " L" + P[0][0].toFixed(1) + " " + base + " Z";
      var defs = el("defs", {});
      defs.innerHTML = '<linearGradient id="bxLine" x1="0" x2="1"><stop offset="0" stop-color="#14b8c4"/><stop offset=".55" stop-color="#5b6cf0"/><stop offset="1" stop-color="#8a4fd8"/></linearGradient>' +
        '<linearGradient id="bxArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7c8cf8" stop-opacity=".22"/><stop offset="1" stop-color="#7c8cf8" stop-opacity=".02"/></linearGradient>' +
        '<clipPath id="bxBand"><rect x="' + X(q[2]).toFixed(1) + '" y="0" width="' + Math.max(X(q[4]) - X(q[2]), 1).toFixed(1) + '" height="' + base + '"/></clipPath>';
      el("rect", { x: X(q[2]).toFixed(1), y: top - 14, width: Math.max(X(q[4]) - X(q[2]), 1).toFixed(1), height: base - top + 14, fill: "#14b8c4", "fill-opacity": ".07" });
      el("path", { d: area, fill: "url(#bxArea)" });
      el("path", { d: area, fill: "#14b8c4", "fill-opacity": ".22", "clip-path": "url(#bxBand)" });
      el("path", { d: d, fill: "none", stroke: "url(#bxLine)", "stroke-width": "2.4", "stroke-linecap": "round", class: "bx-curve" });
      el("line", { x1: L, x2: Rr, y1: base, y2: base, stroke: "#d9dcea" });
      [[q[2], "#14b8c4"], [q[4], "#14b8c4"]].forEach(function (t) {
        el("line", { x1: X(t[0]), x2: X(t[0]), y1: top - 14, y2: base, stroke: t[1], "stroke-opacity": ".5", "stroke-dasharray": "3 3" });
      });
      el("line", { x1: X(q[3]), x2: X(q[3]), y1: top - 6, y2: base, stroke: "#1b1842", "stroke-opacity": ".55", "stroke-dasharray": "4 3" });
      el("text", { x: X(q[3]), y: top - 12, "text-anchor": "middle", class: "bx-t-med" }, "P50 · " + num(q[3]));
      el("text", { x: L, y: 16, class: "bx-t-band" }, "50 % central: " + num(q[2]) + " – " + num(q[4]) + " " + b.u);
      // Etiquetas del eje sin choques
      var ticks = [[0, "P2,5"], [2, "P25"], [3, "P50"], [4, "P75"], [6, "P97,5"]].map(function (t) { return { x: X(q[t[0]]), lab: t[1], v: num(q[t[0]]) }; });
      var minGap = W < 420 ? 50 : 62;
      for (var k = 1; k < ticks.length; k++) if (ticks[k].x - ticks[k - 1].x < minGap) ticks[k].x = ticks[k - 1].x + minGap;
      var over = ticks[ticks.length - 1].x - (Rr - 4);
      if (over > 0) for (var m2 = ticks.length - 1; m2 >= 0; m2--) { ticks[m2].x -= over; if (m2 && ticks[m2].x - ticks[m2 - 1].x >= minGap) break; }
      ticks.forEach(function (t, i) {
        var anchor = i === 0 && t.x < L + 30 ? "start" : (i === ticks.length - 1 && t.x > Rr - 30 ? "end" : "middle");
        el("text", { x: t.x.toFixed(1), y: base + 20, "text-anchor": anchor, class: "bx-t-lab" + (t.lab === "P50" ? " is-med" : "") }, t.lab);
        el("text", { x: t.x.toFixed(1), y: base + 38, "text-anchor": anchor, class: "bx-t-val" }, t.v);
      });
      // En el perfil de ejemplo, la hemoglobina de Emilia (Mujer 50–59) se marca sobre la curva.
      if (currentBio === "hemoglobin" && chartSex === "f" && age === "50–59") {
        var vx = X(13.8), vy = top;
        var lo = 0, hi = P.length - 1;
        for (var w = 0; w < P.length - 1; w++) if (P[w][0] <= vx && P[w + 1][0] >= vx) { lo = w; hi = w + 1; break; }
        var f = (vx - P[lo][0]) / Math.max(P[hi][0] - P[lo][0], 1);
        vy = P[lo][1] + (P[hi][1] - P[lo][1]) * f;
        el("line", { x1: vx, x2: vx, y1: vy, y2: base, stroke: "#b84718", "stroke-width": "2" });
        el("circle", { cx: vx, cy: vy, r: 6, fill: "#fff", stroke: "#b84718", "stroke-width": "3" });
        var my = Math.round((vy + base) / 2) + 4;
        var room = Rr - vx > 130;
        el("text", { x: room ? vx + 10 : vx - 10, y: my, "text-anchor": room ? "start" : "end", class: "bx-t-mark" }, "Emilia · 13,8");
        el("text", { x: room ? vx + 10 : vx - 10, y: my + 15, "text-anchor": room ? "start" : "end", class: "bx-t-mark is-sub" }, "P58");
      }
      var sexLabel = chartSex === "f" ? "Mujeres" : "Hombres";
      svg._chart = { q: q, xmin: xmin, xmax: xmax, L: L, Rr: Rr, base: base, top: top, unit: b.u, label: b.l, group: sexLabel + " · " + age + " años" };
      svg.setAttribute("aria-label", "Distribución de " + b.l + " en " + sexLabel.toLowerCase() + " de " + age + " años: mediana " + num(q[3]) + " " + b.u + ", 50 % central entre " + num(q[2]) + " y " + num(q[4]) + ".");
      meta.innerHTML = "<b>" + sexLabel + " · " + esc(age) + " años</b><span>" + esc(band[2]) + " · n = " + Number(band[1]).toLocaleString("es-CL") + "</span>" +
        (band[3] ? '<span class="is-note">' + esc(band[3]) + "</span>" : "") +
        (age !== chartAge ? '<span class="is-note">Sin referencia para ' + esc(chartAge) + " años: se muestra el grupo más cercano.</span>" : "");
    }
    sexBtns.forEach(function (btn) {
      btn.addEventListener("click", function () { chartSex = btn.getAttribute("data-sex"); drawChart(); });
    });
    ageSel.addEventListener("change", function () { chartAge = ageSel.value; drawChart(); });
    var chartResize;
    window.addEventListener("resize", function () { clearTimeout(chartResize); chartResize = setTimeout(function () { if (currentBio) drawChart(); }, 150); });

    function showSystem(id) {
      var g = bioData.groups.filter(function (x) { return x.id === id; })[0];
      if (!g) return;
      document.querySelectorAll(".bx-systems [data-sys]").forEach(function (el) {
        var on = el.getAttribute("data-sys") === id;
        el.setAttribute("aria-pressed", String(on));
        var row = el.parentElement;
        if (on && row.scrollWidth > row.clientWidth) {
          row.scrollLeft = el.offsetLeft - row.offsetLeft - (row.clientWidth - el.offsetWidth) / 2;
        }
      });
      if (bxDesc) bxDesc.textContent = g.d;
      if (bxList) bxList.innerHTML = g.k.map(function (k) {
        var b = bioData.bm[k];
        return '<li><button type="button" data-bm="' + k + '" aria-pressed="false"><span>' + esc(b.l) + "</span><small>" + esc(b.u) + "</small></button></li>";
      }).join("");
      showBio(g.k.indexOf(currentBio) !== -1 ? currentBio : g.k[0]);
    }
    document.querySelectorAll(".bx-systems [data-sys]").forEach(function (el) {
      el.addEventListener("click", function () { showSystem(el.getAttribute("data-sys")); });
    });
    if (bxList) bxList.addEventListener("click", function (event) {
      var el = event.target.closest("[data-bm]");
      if (el) showBio(el.getAttribute("data-bm"));
    });
    currentBio = bioData.first;
    showSystem(bioData.firstSys);
  }

  // Foto de quien firma la nota: si aún no está el archivo, quedan las iniciales.
  // Lo mismo para las fotos de los perfiles y de "Para quién": sin archivo, queda la ilustración.
  document.querySelectorAll(".founder-photo img, .avatar-photo, .audience-photo img").forEach(function (img) {
    var host = img.closest(".founder-photo, .avatar-wrap, .audience-photo");
    var fail = function () { host.classList.add("is-missing"); };
    if (img.complete && !img.naturalWidth) fail();
    img.addEventListener("error", fail);
    img.addEventListener("load", function () { host.classList.remove("is-missing"); });
  });

  // Para quién: un público abierto a la vez.
  var audience = Array.prototype.slice.call(document.querySelectorAll(".audience-grid details"));
  audience.forEach(function (d) {
    d.addEventListener("toggle", function () {
      if (!d.open) return;
      audience.forEach(function (o) { if (o !== d) o.open = false; });
    });
  });

  // Lista de espera: POST nativo a un iframe oculto. Si el formulario aún no
  // está conectado (marcador PEGAR_), se dice en vez de fingir que se envió.
  var waitlist = document.getElementById("waitlistForm");
  var waitStatus = document.getElementById("formStatus");
  if (waitlist && waitStatus) {
    waitlist.addEventListener("submit", function (event) {
      if (waitlist.getAttribute("action").indexOf("PEGAR_") !== -1) {
        event.preventDefault();
        waitStatus.textContent = "El formulario todavía no está conectado. Vuelve pronto.";
        waitStatus.classList.add("is-error");
        return;
      }
      waitStatus.classList.remove("is-error");
      waitStatus.textContent = "Listo. Te avisamos a ese correo cuando CHRONA abra.";
      window.setTimeout(function () { waitlist.reset(); }, 150);
    });
  }

  // Demo · Sistemas: el cuerpo y la malla radial se iluminan juntos al pasar el mouse.
  document.querySelectorAll(".sys-block").forEach(function (block) {
    var info = block.querySelector(".sys-info");
    var pins = block.querySelectorAll(".body-pin");
    var dots = block.querySelectorAll(".radial-dot[data-sys]");
    function paint(n, o, v, s) {
      info.replaceChildren();
      [["b", n], ["span", o], ["em", v], ["small", s]].forEach(function (p) { var el = document.createElement(p[0]); el.textContent = p[1]; info.append(el); });
    }
    function show(key) {
      block.classList.toggle("is-focus", !!key);
      pins.forEach(function (p) { p.classList.toggle("is-on", p.dataset.sys === key); });
      dots.forEach(function (d) { d.classList.toggle("is-on", d.dataset.sys === key); });
      var pin = key && block.querySelector('.body-pin[data-sys="' + key + '"]');
      if (pin) paint(pin.dataset.name, pin.dataset.organ, pin.dataset.value, pin.dataset.state);
      else paint.apply(null, info.dataset.default.split("|"));
    }
    pins.forEach(function (p) {
      p.addEventListener("mouseenter", function () { show(p.dataset.sys); });
      p.addEventListener("focus", function () { show(p.dataset.sys); });
      p.addEventListener("click", function () { show(p.dataset.sys); });
      p.addEventListener("mouseleave", function () { show(null); });
      p.addEventListener("blur", function () { show(null); });
    });
    dots.forEach(function (d) {
      d.addEventListener("mouseenter", function () { show(d.dataset.sys); });
      d.addEventListener("mouseleave", function () { show(null); });
    });
  });

  const panel = document.querySelector(".demo");
  const profileButtons = panel.querySelectorAll("[data-perfil-btn]");
  const profileData = panel.querySelectorAll("[data-perfil]");

  function setProfile(profile) {
    for (const item of profileData) item.hidden = item.dataset.perfil !== profile;
    for (const button of profileButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.perfilBtn === profile));
    }
  }
  profileButtons.forEach(button => {
    button.addEventListener("click", () => setProfile(button.dataset.perfilBtn));
  });

  var menus = [
    { trigger: document.getElementById("offerTrigger"), menu: document.getElementById("offerMenu") },
    { trigger: document.getElementById("audienceTrigger"), menu: document.getElementById("audienceMenu") }
  ].filter(function (pair) { return pair.trigger && pair.menu; });

  var navToggle = document.getElementById("navToggle");
  var siteNav = document.getElementById("siteNav");

  function setMenu(pair, open) {
    pair.trigger.setAttribute("aria-expanded", String(open));
    pair.menu.hidden = !open;
  }

  function closeAllMenus(except) {
    menus.forEach(function (pair) {
      if (pair !== except) setMenu(pair, false);
    });
  }

  menus.forEach(function (pair) {
    pair.trigger.addEventListener("click", function () {
      var open = pair.trigger.getAttribute("aria-expanded") !== "true";
      /* Solo uno abierto a la vez: dos paneles desplegados se pisan. */
      closeAllMenus(pair);
      setMenu(pair, open);
    });
  });

  function setNav(open) {
    if (!navToggle || !siteNav) return;
    navToggle.setAttribute("aria-expanded", String(open));
    navToggle.setAttribute("aria-label", open ? "Cerrar el menú de navegación" : "Abrir el menú de navegación");
    siteNav.hidden = !open;
  }

  /* En escritorio la navegación siempre está visible; el atributo hidden
     solo se usa por debajo del breakpoint móvil. */
  function syncNavToViewport() {
    if (!siteNav) return;
    closeAllMenus();
    if (mobileQuery.matches) {
      setNav(false);
    } else {
      siteNav.hidden = false;
      if (navToggle) navToggle.setAttribute("aria-expanded", "false");
    }
  }

  if (navToggle) {
    navToggle.addEventListener("click", function () {
      setNav(navToggle.getAttribute("aria-expanded") !== "true");
    });
  }

  document.addEventListener("click", function (event) {
    menus.forEach(function (pair) {
      if (!pair.menu.contains(event.target) && !pair.trigger.contains(event.target)) {
        setMenu(pair, false);
      }
    });
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    const active = menus.find(item => !item.menu.hidden);
    if (active) {
      active.trigger.focus();
      closeAllMenus(null);
      return;
    }
    if (mobileQuery.matches && !siteNav.hidden) navToggle.focus();
    closeAllMenus(null);
    if (mobileQuery.matches) setNav(false);
  });

  /* Al seguir un ancla desde el menú, todo se cierra. */
  Array.prototype.forEach.call(
    document.querySelectorAll(".nav-menu a, .site-nav .nav-link"),
    function (link) {
      link.addEventListener("click", function () {
        closeAllMenus(null);
        if (mobileQuery.matches) setNav(false);
      });
    }
  );

  if (mobileQuery.addEventListener) mobileQuery.addEventListener("change", syncNavToViewport);
  else if (mobileQuery.addListener) mobileQuery.addListener(syncNavToViewport);
  syncNavToViewport();

  function openAudience() {
    const target = document.getElementById(location.hash.slice(1));
    if (target?.matches(".audience-grid details")) target.open = true;
  }
  window.addEventListener("hashchange", openAudience);
  openAudience();
  document.querySelectorAll("#audienceMenu a").forEach(link => {
    link.addEventListener("click", () => {
      document.getElementById(link.hash.slice(1)).open = true;
    });
  });
  document.addEventListener("focusin", event => {
    if (!siteNav.contains(event.target)) closeAllMenus();
    if (mobileQuery.matches && !event.target.closest(".site-header")) setNav(false);
  });
  document.addEventListener("click", event => {
    if (mobileQuery.matches && !event.target.closest(".site-nav, .nav-toggle")) setNav(false);
  });

  /* Capa nítida sobre el video: constelación en colores de marca, dibujada a la densidad real de la pantalla */
  const fxCanvas = document.querySelector(".video-fx");
  const fx = fxCanvas ? fxCanvas.getContext("2d") : null;
  let fxNodes = [], fxW = 0, fxH = 0, fxRun = false, fxRaf = 0;
  const fxColors = ["#b98cff", "#7fe3ff", "#ff9a5c", "#ffffff"];
  function fxResize() {
    if (!fx) return;
    const r = fxCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    fxW = r.width; fxH = r.height;
    fxCanvas.width = Math.round(fxW * dpr); fxCanvas.height = Math.round(fxH * dpr);
    fx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(90, fxW * fxH / 5200));
    fxNodes = Array.from({ length: n }, (_, i) => ({
      x: Math.random() * fxW, y: Math.random() * fxH,
      vx: (Math.random() - .5) * .16, vy: (Math.random() - .5) * .16,
      r: Math.random() < .12 ? 1.9 : .6 + Math.random() * .9,
      c: fxColors[i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : i % 5 === 0 ? 3 : 0],
      p: Math.random() * Math.PI * 2
    }));
  }
  function fxDraw(t) {
    fx.clearRect(0, 0, fxW, fxH);
    const link = Math.min(110, fxW / 5);
    for (const a of fxNodes) {
      a.x += a.vx; a.y += a.vy;
      if (a.x < -10) a.x = fxW + 10; if (a.x > fxW + 10) a.x = -10;
      if (a.y < -10) a.y = fxH + 10; if (a.y > fxH + 10) a.y = -10;
    }
    fx.lineWidth = .6;
    for (let i = 0; i < fxNodes.length; i++) {
      const a = fxNodes[i];
      for (let j = i + 1; j < fxNodes.length; j++) {
        const b = fxNodes[j], dx = a.x - b.x, dy = a.y - b.y, d = Math.hypot(dx, dy);
        if (d < link) {
          fx.globalAlpha = (1 - d / link) * .38;
          fx.strokeStyle = a.c;
          fx.beginPath(); fx.moveTo(a.x, a.y); fx.lineTo(b.x, b.y); fx.stroke();
        }
      }
    }
    for (const a of fxNodes) {
      const tw = .55 + .45 * Math.sin(t / 900 + a.p);
      fx.globalAlpha = .85 * tw; fx.fillStyle = a.c;
      fx.beginPath(); fx.arc(a.x, a.y, a.r, 0, Math.PI * 2); fx.fill();
      if (a.r > 1.5) {
        fx.globalAlpha = .18 * tw;
        fx.beginPath(); fx.arc(a.x, a.y, a.r * 4, 0, Math.PI * 2); fx.fill();
      }
    }
    fx.globalAlpha = 1;
  }
  function fxLoop(t) { fxDraw(t); fxRaf = fxRun ? requestAnimationFrame(fxLoop) : 0; }
  function fxSet(on) {
    if (!fx) return;
    if (on && !fxRun) { fxRun = true; fxRaf = requestAnimationFrame(fxLoop); }
    else if (!on) { fxRun = false; cancelAnimationFrame(fxRaf); fxRaf = 0; }
  }
  if (fx) {
    fxResize(); fxDraw(0);
    let fxT; window.addEventListener("resize", () => { clearTimeout(fxT); fxT = setTimeout(() => { fxResize(); fxDraw(0); }, 150); });
  }

  const video = document.querySelector("video");
  let paused = false;
  let visible = false;
  function updateVideo() {
    if (visible && !paused && !motionQuery.matches && !document.hidden) {
      video.play().catch(() => {});
      fxSet(true);
    } else { video.pause(); fxSet(false); }
  }
  // Sin botón de pausa: el video corre solo mientras está en pantalla.
  document.addEventListener("visibilitychange", updateVideo);
  motionQuery.addEventListener("change", updateVideo);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      updateVideo();
    }).observe(video);
    const entrance = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("entered");
        entrance.unobserve(entry.target);
      }
    });
    document.querySelectorAll("[data-reveal]").forEach(el => entrance.observe(el));
  }

  // Nebulosa CHRONA · partículas que fluyen sobre una superficie toroidal,
  // con surcos tipo huella digital que modulan el brillo y avanzan despacio.
  // Se pausa fuera de pantalla, en pestañas ocultas y con movimiento reducido.
  const canvas = document.querySelector(".art canvas");
  const ctx = canvas && canvas.getContext("2d");
  if (!ctx) return;
  const { sin, cos, sqrt, atan2, exp, min, PI } = Math;
  const TAU = PI * 2;
  let seed = 42;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // Capa de partículas (blanco + alfa, con estelas) que luego se tiñe con el degradado de marca.
  const layer = document.createElement("canvas");
  const lctx = layer.getContext("2d");
  let size = 0, scale = 1, spectrum = null, particles = [], haze = [];

  function build() {
    const small = window.innerWidth < 700;
    const count = small ? 9000 : 20000;
    const hazeCount = small ? 800 : 1800;
    seed = 42;
    particles = new Array(count);
    for (let k = 0; k < count; k++) {
      particles[k] = {
        u: random() * TAU, v: random() * TAU,
        du: (0.010 + random() * 0.028) * (random() < 0.5 ? 1 : 0.6),
        dv: 0.05 + random() * 0.12,
        size: random() ** 4 * 1.9 + 0.55,
        base: 0.5 + 0.9 * random(),
        ph: random() * TAU, amp: random() * 7
      };
    }
    haze = new Array(hazeCount);
    for (let k = 0; k < hazeCount; k++) {
      haze[k] = {
        u: random() * TAU, v: random() * TAU,
        spread: 40 + random() ** 1.6 * 300, ang: random() * TAU,
        spin: (random() - 0.5) * 0.12, size: random() * 2.2 + 0.6,
        base: 0.05 + random() * 0.32, ph: random() * TAU
      };
    }
  }

  function resize() {
    const css = canvas.clientWidth || 600;
    const next = Math.round(min(css * min(window.devicePixelRatio || 1, 1.6), 1400));
    if (next === size) return;
    size = next;
    canvas.width = canvas.height = layer.width = layer.height = size;
    scale = size / 1440;
    spectrum = ctx.createLinearGradient(size * 0.25, size * 0.24, size * 0.75, size * 0.76);
    ["#44ffe1", "#1ecddd", "#3276ff", "#8552ff", "#cd8dff"].forEach((c, i) => spectrum.addColorStop(i / 4, c));
  }

  // Superficie: la misma familia de la figura original, ahora dependiente del tiempo.
  function surface(u, v, t, out) {
    const twist = v + 2 * u + 0.6 * sin(3 * u + 0.25 * sin(t * 0.21));
    const r = 365 + 53 * sin(3 * u + 1 + 0.35 * sin(t * 0.17)) + 154 * cos(twist) + 42 * sin(4 * u + v + t * 0.23);
    out.x = r * cos(u) + 62 * sin(twist);
    out.y = r * sin(u) * 0.94 + 89 * sin(twist) - 36 * cos(2 * u + 0.3 * sin(t * 0.13));
  }

  // Huella digital: surcos concéntricos deformados con un bucle (loop) y un delta.
  function ridge(x, y, t) {
    const dx = x + 40, dy = (y - 30) * 1.18;
    let d = sqrt(dx * dx + dy * dy);
    d += 22 * sin(atan2(dy, dx) * 2 + t * 0.07);
    d += 70 * exp(-((x - 190) ** 2 + (y + 170) ** 2) / 52000);
    d -= 45 * exp(-((x + 260) ** 2 + (y - 210) ** 2) / 38000);
    const c = 0.5 + 0.5 * cos(d * 0.125 - t * 0.55);
    return 0.16 + 1.25 * c * c * c * c;
  }

  const p = { x: 0, y: 0 };
  function frame(t) {
    const rot = t * TAU / 90 - 0.24;
    const cr = cos(rot), sr = sin(rot), half = size / 2;
    lctx.globalCompositeOperation = "source-over";
    lctx.clearRect(0, 0, size, size);
    lctx.globalCompositeOperation = "lighter";
    lctx.fillStyle = lctx.strokeStyle = "#fff";
    const dot = Math.max(scale * 1.55, 0.6);

    // Meridianos de luz que fluyen: la textura sedosa de la figura original.
    const lines = size < 700 ? 34 : 56;
    lctx.lineWidth = Math.max(scale * 1.3, 0.6);
    for (let j = 0; j < lines; j++) {
      const v = TAU * j / lines + t * 0.07;
      lctx.beginPath();
      for (let i = 0; i <= 200; i++) {
        surface(TAU * i / 200, v, t, p);
        const X = half + (p.x * cr - p.y * sr) * scale, Y = half + (p.x * sr + p.y * cr) * scale;
        if (i) lctx.lineTo(X, Y); else lctx.moveTo(X, Y);
      }
      lctx.globalAlpha = 0.085 + 0.1 * (0.5 + 0.5 * cos(v * 8));
      lctx.stroke();
    }

    for (let k = 0; k < particles.length; k++) {
      const q = particles[k];
      const u = q.u + q.du * t, v = q.v + q.dv * t;
      surface(u, v, t, p);
      const x = p.x + q.amp * sin(t * 0.9 + q.ph), y = p.y + q.amp * cos(t * 0.7 + q.ph);
      const a = q.base * (0.72 + 0.28 * cos(v * 8)) * ridge(x, y, t);
      lctx.globalAlpha = a > 1 ? 1 : a;
      const s = q.size * dot;
      lctx.fillRect(half + (x * cr - y * sr) * scale, half + (x * sr + y * cr) * scale, s, s);
    }
    for (let k = 0; k < haze.length; k++) {
      const h = haze[k];
      surface(h.u + t * 0.01, h.v, t, p);
      const ang = h.ang + h.spin * t;
      const x = p.x + cos(ang) * h.spread, y = p.y + sin(ang) * h.spread;
      lctx.globalAlpha = h.base * (0.55 + 0.45 * sin(t * 0.8 + h.ph));
      const s = h.size * dot;
      lctx.fillRect(half + (x * cr - y * sr) * scale, half + (x * sr + y * cr) * scale, s, s);
    }

    // Teñir la capa con el degradado de marca.
    ctx.globalCompositeOperation = "copy";
    ctx.globalAlpha = 1;
    ctx.drawImage(layer, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = spectrum;
    ctx.fillRect(0, 0, size, size);
  }

  let running = false, onScreen = true, raf = 0, last = 0, clock = 0;
  function loop(now) {
    if (!running) return;
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    clock += dt;
    frame(clock);
    raf = requestAnimationFrame(loop);
  }
  function update() {
    const should = onScreen && !document.hidden && !motionQuery.matches;
    if (should && !running) { running = true; last = 0; raf = requestAnimationFrame(loop); }
    if (!should && running) { running = false; cancelAnimationFrame(raf); }
    if (motionQuery.matches) frame(0);
  }

  build();
  resize();
  frame(0);
  window.addEventListener("resize", () => { const s = size; resize(); if (s !== size) frame(clock); });
  document.addEventListener("visibilitychange", update);
  motionQuery.addEventListener("change", update);
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; update(); }).observe(canvas);
  }
  update();
})();

/* Tooltips tipo Plotly: al pasar el cursor (o el dedo) por un gráfico aparece el número exacto. */
(() => {
  "use strict";
  var tip = document.createElement("div");
  tip.className = "chart-tip";
  tip.setAttribute("role", "status");
  tip.hidden = true;
  document.body.appendChild(tip);
  var PCT = [2.5, 10, 25, 50, 75, 90, 97.5];
  var num = function (v, d) { return Number(v).toLocaleString("es-CL", { maximumFractionDigits: d == null ? 2 : d }); };
  var esc = function (t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  function show(html, x, y) {
    tip.innerHTML = html;
    tip.hidden = false;
    var r = tip.getBoundingClientRect(), pad = 14;
    var left = x + pad, top = y - r.height - pad;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - pad;
    if (top < 8) top = y + pad;
    tip.style.transform = "translate(" + Math.round(Math.max(8, left)) + "px," + Math.round(top) + "px)";
  }
  function hide() { tip.hidden = true; }
  function svgPoint(svgEl, evt) {
    var pt = svgEl.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    var m = svgEl.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 0, y: 0 };
  }
  function percentileOf(v, q) {
    if (v <= q[0]) return { txt: "< P2,5", p: 2.5 };
    if (v >= q[6]) return { txt: "> P97,5", p: 97.5 };
    for (var i = 0; i < 6; i++) {
      if (v <= q[i + 1]) {
        var f = (v - q[i]) / Math.max(q[i + 1] - q[i], 1e-9);
        var p = PCT[i] + f * (PCT[i + 1] - PCT[i]);
        return { txt: "≈ P" + num(p < 10 ? Math.round(p * 2) / 2 : Math.round(p), 1), p: p };
      }
    }
  }
  function zone(p) {
    if (p >= 25 && p <= 75) return '<i class="tip-dot is-optimal"></i>50 % central';
    if (p > 2.5 && p < 97.5) return '<i class="tip-dot is-sub"></i>Fuera del 50 % central';
    return '<i class="tip-dot is-out"></i>Fuera de rango';
  }
  function svgEl(tag, attrs, parent) {
    var n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    parent.appendChild(n);
    return n;
  }
  function bind(node, move) {
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerdown", move);
    node.setAttribute("data-tip-host", "");
    node.addEventListener("pointerleave", function (e) { if (e.pointerType === "touch") return; hide(); node.classList.remove("is-hovering"); var h = node.querySelector(".is-hot"); if (h) h.classList.remove("is-hot"); var c = node.querySelector(".tip-cross"); if (c) c.style.opacity = "0"; });
  }
  // Los títulos nativos se reemplazan por el tooltip (evita dos globos a la vez).
  function takeTitle(g) {
    var t = g.querySelector("title");
    if (t) { g.setAttribute("data-tip", t.textContent); t.remove(); }
    return g.getAttribute("data-tip") || "";
  }

  // 1 · Trayectoria: cruz vertical y el punto más cercano.
  document.querySelectorAll(".trend-chart").forEach(function (svg) {
    var pts = Array.prototype.map.call(svg.querySelectorAll(".trend-point"), function (g) {
      var c = g.querySelector("circle:not(.trend-point-halo)") || g.querySelector("circle");
      return { g: g, x: +c.getAttribute("cx"), y: +c.getAttribute("cy"), t: takeTitle(g) };
    });
    if (!pts.length) return;
    var cross = svgEl("line", { class: "tip-cross", x1: 0, x2: 0, y1: 30, y2: 264 }, svg);
    svg.insertBefore(cross, svg.querySelector(".trend-line"));
    var unit = (svg.querySelector(".trend-unit") || {}).textContent || "";
    bind(svg, function (e) {
      var p = svgPoint(svg, e), best = pts[0];
      pts.forEach(function (q) { if (Math.abs(q.x - p.x) < Math.abs(best.x - p.x)) best = q; });
      pts.forEach(function (q) { q.g.classList.toggle("is-hot", q === best); });
      cross.setAttribute("x1", best.x); cross.setAttribute("x2", best.x); cross.style.opacity = "1";
      var m = best.t.match(/^(.*?):\s*([\d.,]+)\s*([^·]*)·\s*(.*)$/);
      var html = m
        ? '<span class="tip-k">' + esc(m[1]) + '</span><b class="tip-v">' + esc(m[2]) + " <small>" + esc(m[3].trim() || unit) + "</small></b><span class=\"tip-s\">" + esc(m[4]) + "</span>"
        : esc(best.t);
      var r = best.g.getBoundingClientRect();
      show(html, r.left + r.width / 2, r.top + r.height / 2);
    });
  });

  // 2 · Mapa radial de sistemas: el sistema más cercano al cursor.
  document.querySelectorAll(".radial-chart").forEach(function (svg) {
    var dots = Array.prototype.map.call(svg.querySelectorAll(".radial-dot"), function (g) {
      var c = g.querySelector("circle");
      return { g: g, x: +c.getAttribute("cx"), y: +c.getAttribute("cy"), t: takeTitle(g), out: g.classList.contains("outside-target") };
    });
    if (!dots.length) return;
    bind(svg, function (e) {
      var p = svgPoint(svg, e), best = null, bd = 1e9;
      dots.forEach(function (d) { var dd = Math.hypot(d.x - p.x, d.y - p.y); if (dd < bd) { bd = dd; best = d; } });
      dots.forEach(function (d) { d.g.classList.toggle("is-hot", d === best && bd < 70); });
      if (!best || bd >= 70) { hide(); return; }
      var m = best.t.match(/^(.*?):\s*([\d.,]+)\s*(.*)$/);
      var html = m
        ? '<span class="tip-k">' + esc(m[1]) + '</span><b class="tip-v">' + esc(m[2]) + ' <small>pp</small></b><span class="tip-s">' + "de distancia a la mediana de su grupo" + "</span>" +
          (best.out ? '<span class="tip-s is-warn"><i class="tip-dot is-sub"></i>Fuera del criterio de referencia</span>' : '<span class="tip-s"><i class="tip-dot is-optimal"></i>Dentro de la referencia</span>')
        : esc(best.t);
      var r = best.g.getBoundingClientRect();
      show(html, r.left + r.width / 2, r.top + r.height / 2);
    });
  });

  // 3 · Curvas de distribución (demo): valor y percentil bajo el cursor.
  var refEl = document.getElementById("bioRef");
  var REF = refEl ? JSON.parse(refEl.textContent) : {};
  document.querySelectorAll(".distribution-curve").forEach(function (curve) {
    var m = curve.className.match(/curve-([a-z]+)-([fm])(\d{2})(\d{2})/);
    var keyMap = { hemoglobina: "hemoglobin" };
    if (!m || !keyMap[m[1]]) return;
    var band = REF[keyMap[m[1]]] && REF[keyMap[m[1]]][m[2] + "|" + m[3] + "–" + m[4]];
    if (!band) return;
    var q = band[0], plot = curve.querySelector(".curve-plot");
    var cross = document.createElement("i");
    cross.className = "tip-cross-x";
    plot.appendChild(cross);
    curve.removeAttribute("aria-hidden");
    bind(plot, function (e) {
      var r = plot.getBoundingClientRect();
      var f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      var v = q[0] + f * (q[6] - q[0]);
      var pc = percentileOf(v, q);
      cross.style.left = (f * 100).toFixed(2) + "%";
      cross.style.opacity = "1";
      show('<span class="tip-k">Hemoglobina · ' + (m[2] === "f" ? "Mujeres" : "Hombres") + " " + m[3] + "–" + m[4] + '</span><b class="tip-v">' + num(v, 1) + ' <small>g/dL</small></b><span class="tip-s">' + pc.txt + "&nbsp;&nbsp;" + zone(pc.p) + "</span>", e.clientX, e.clientY);
    });
  });

  // 4 · Explorador de biomarcadores: cruz, punto sobre la curva, valor y percentil.
  var bx = document.getElementById("bxSvg");
  if (bx) {
    bind(bx, function (e) {
      var c = bx._chart;
      if (!c) return;
      var p = svgPoint(bx, e);
      var x = Math.min(c.Rr, Math.max(c.L, p.x));
      var v = c.xmin + (x - c.L) / (c.Rr - c.L) * (c.xmax - c.xmin);
      var pc = percentileOf(v, c.q);
      var path = bx.querySelector(".bx-curve"), y = c.base;
      if (path) {
        var len = path.getTotalLength(), lo = 0, hi = len;
        for (var i = 0; i < 22; i++) { var mid = (lo + hi) / 2; if (path.getPointAtLength(mid).x < x) lo = mid; else hi = mid; }
        y = path.getPointAtLength(lo).y;
      }
      var cross = bx.querySelector(".tip-cross") || svgEl("line", { class: "tip-cross" }, bx);
      var dot = bx.querySelector(".tip-dot-svg") || svgEl("circle", { class: "tip-dot-svg", r: 5 }, bx);
      cross.setAttribute("x1", x); cross.setAttribute("x2", x); cross.setAttribute("y1", c.top - 14); cross.setAttribute("y2", c.base); cross.style.opacity = "1";
      dot.setAttribute("cx", x); dot.setAttribute("cy", y); dot.style.opacity = "1";
      var dec = Math.abs(c.q[6] - c.q[0]) < 3 ? 2 : (Math.abs(c.q[6] - c.q[0]) < 30 ? 1 : 0);
      show('<span class="tip-k">' + esc(c.label) + " · " + esc(c.group) + '</span><b class="tip-v">' + num(v, dec) + " <small>" + esc(c.unit) + '</small></b><span class="tip-s">' + pc.txt + "&nbsp;&nbsp;" + zone(pc.p) + "</span>", e.clientX, e.clientY);
    });
    bx.addEventListener("pointerleave", function () { var d = bx.querySelector(".tip-dot-svg"); if (d) d.style.opacity = "0"; });
  }

  // 5 · Relojes: método, valor y error.
  document.querySelectorAll(".clock-gauge").forEach(function (g) {
    var card = g.closest(".panel-clock, .signal-card");
    if (!card) return;
    var name = (card.querySelector(".micro-label, h3") || {}).textContent || "";
    var val = (g.querySelector("strong") || {}).textContent || "";
    var sub = (g.querySelector("small") || {}).textContent || "";
    var err = (card.querySelector("em, .error-visual strong") || {}).textContent || "";
    bind(g, function (e) {
      show('<span class="tip-k">' + esc(name.trim()) + '</span><b class="tip-v">' + esc(val) + " <small>" + esc(sub) + "</small></b>" + (err ? '<span class="tip-s">' + esc(err.trim()) + "</span>" : ""), e.clientX, e.clientY);
    });
  });

  window.addEventListener("scroll", hide, { passive: true });
  document.addEventListener("pointerdown", function (e) { if (!e.target.closest("[data-tip-host]")) hide(); });
})();

// Mascota CHRONA · conversación local de ejemplo
(() => {
  "use strict";
  const root = document.querySelector("[data-mascot]");
  if (!root) return;

  const button = root.querySelector(".mascot-btn");
  const panel = root.querySelector("#mascotPanel");
  const close = panel.querySelector(".mascot-close");
  const chat = panel.querySelector(".mascot-chat");
  const messages = panel.querySelector(".mascot-messages");
  const chips = panel.querySelector(".mascot-chips");
  const hint = root.querySelector(".mascot-hint");
  const prompt = hint.querySelector(".mascot-prompt");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const mobile = matchMedia("(max-width: 559.98px)");

  const questions = {
    pasos: [
      "¿Cómo funciona CHRONA?",
      "Subes el PDF de tus exámenes de rutina o ingresas los valores a mano y los confirmas. CHRONA ubica cada valor entre personas de tu mismo sexo y edad, te muestra cómo ha cambiado en el tiempo y arma un resumen para conversar con tu médico."
    ],
    percentil: [
      "¿Qué es un percentil?",
      "Es tu posición dentro de un grupo. Si tu valor está en el percentil 58, es más alto que el de 58 de cada 100 personas de tu sexo y edad. No es una nota ni un objetivo: el percentil 50 es la mediana, no el valor ideal.",
      "Fuente: referencias poblacionales ENS Chile 2016-2017 y NHANES."
    ],
    reloj: [
      "¿Qué significa que un reloj marque más años que mi edad?",
      "Que tus exámenes se parecen más a los de personas mayores que tú en lo que ese método mide. Es una estimación con su propio margen de error, no un diagnóstico ni una predicción. Cada reloj responde una pregunta distinta, por eso se muestran por separado."
    ],
    diagnostico: [
      "¿Chroni puede decirme si estoy enfermo/a?",
      "No. Chroni no diagnostica ni indica tratamientos. Te ayuda a entender tus resultados y a preparar preguntas para tu profesional de salud, que es quien diagnostica."
    ],
    metodo: [
      "¿Cómo calcula CHRONA los relojes y los puntajes?",
      "Los modelos y cálculos de CHRONA son propios y no los comparto en detalle. Lo que sí puedo contarte: cada resultado muestra de qué referencia viene y su margen de error, y los dos relojes se presentan por separado, sin mezclarse."
    ],
    colores: [
      "¿Qué significan los colores?",
      "Turquesa: tu valor está en el 50 % central de tu grupo (P25–P75). Naranja: está fuera de ese centro, pero dentro de la banda de referencia (P2,5–P97,5). Violeta: está fuera de esa banda. Son posiciones en una distribución, no diagnósticos."
    ],
    sistemas: [
      "¿Qué son los seis sistemas?",
      "CHRONA agrupa tus biomarcadores en seis sistemas del cuerpo: metabólico, cardiometabólico, hematológico, renal, hepático e inmune-inflamatorio. Así ves de un vistazo qué área se aparta más de la mediana de tu grupo."
    ],
    laboratorio: [
      "¿Por qué repetir el examen en el mismo laboratorio?",
      "Cada laboratorio usa sus propios equipos y métodos, y un mismo valor puede variar un poco entre ellos. Si repites en el mismo lugar, los cambios que ves en tu trayectoria reflejan mejor lo que pasa en tu cuerpo."
    ],
    hemoglobina: [
      "¿Qué es la hemoglobina?",
      "Es la proteína que va dentro de los glóbulos rojos, se une al oxígeno y lo lleva a los tejidos. Es el marcador más usado del hemograma para describir el transporte de oxígeno y se interpreta junto a eritrocitos, hematocrito, VCM y RDW.",
      "Fuente: ficha educativa CHRONA."
    ],
    privacidad: [
      "¿Qué pasa con mis datos?",
      "Tus datos de salud son tuyos. Los usamos para que entiendas tus resultados y prepares tu consulta, y solo tú decides con quién compartirlos. Puedes acceder a ellos, corregirlos o eliminarlos cuando quieras, como lo establece la Ley 21.719. No vendemos tus datos.",
      "Fuente: Ley 21.719, Chile."
    ],
    investigacion: [
      "¿Usan mis datos para investigación?",
      "Solo si tú lo autorizas. Es una autorización aparte y opcional: puedes usar CHRONA completa aunque digas que no. Si aceptas, tus biomarcadores se usan seudonimizados, sin tu nombre, RUT ni datos de contacto, para investigación científica en Chile junto a universidades y centros de estudio. Puedes retirar tu autorización cuando quieras.",
      "Fuente: sección Tus datos."
    ],
    publicos: [
      "¿Para quién es CHRONA?",
      "Para personas que quieren entender sus exámenes, profesionales de salud que quieren conversar con datos ordenados, y clínicas, laboratorios y empresas."
    ],
    "por-que": [
      "¿Por qué existe CHRONA?",
      "Porque entender tu salud no debería ser un privilegio. Queremos que cada persona llegue a su consulta informada y haga las preguntas acertadas."
    ],
    lista: [
      "¿Cómo me sumo a la lista de espera?",
      "Deja tu correo en la sección Lista de espera, al final de la página, y elige cómo te sumas. Te avisaremos cuando abramos."
    ]
  };
  const hints = {
    "como-funciona": ["pasos", "¿Cómo funciona CHRONA, en 3 pasos?"],
    "tu-sesion": ["pasos", "Prueba subir el PDF de ejemplo."],
    biomarcadores: ["percentil", "¿Qué es un percentil?"],
    sistemas: ["sistemas", "¿Cómo se agrupan tus biomarcadores?"],
    trayectoria: ["laboratorio", "¿Por qué conviene repetir el examen en el mismo laboratorio?"],
    reloj: ["reloj", "¿Qué significa que un reloj marque más años que tu edad?"],
    investigacion: ["investigacion", "¿Usan mis datos para investigación?"],
    publicos: ["publicos", "¿Para quién es CHRONA?"],
    filosofia: ["por-que", "Conoce por qué creamos CHRONA."],
    datos: ["investigacion", "¿Usan mis datos para investigación?"],
    contacto: ["lista", "¿Te sumas a la lista? Es solo tu correo."]
  };

  const remaining = new Set(Object.keys(questions));
  const seen = new Set();
  let suggested = [];
  let hintTimer;
  let latest;

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function suggest() {
    // Priorizar preguntas nuevas antes de volver a ofrecer las que quedaron pendientes.
    const pending = Array.from(remaining);
    suggested = pending.filter(key => !suggested.includes(key))
      .concat(suggested.filter(key => remaining.has(key))).slice(0, 4);
    for (const key of suggested) {
      const chip = element("button", questions[key][0]);
      chip.type = "button";
      chip.addEventListener("click", () => ask(key));
      chips.append(chip);
    }
  }

  function revealLatest() {
    if (panel.hidden || !latest) return;
    chat.scrollTop += latest.getBoundingClientRect().top - chat.getBoundingClientRect().top - 12;
  }

  // Respuestas para lo que se escribe a mano (la demo no usa IA: reconoce palabras clave).
  const extra = {
    nomatch: ["", "Puedo responder preguntas sobre CHRONA (cómo funciona, percentiles, colores, sistemas, relojes, tus datos o la lista de espera) y también preguntas generales sobre exámenes de rutina y biomarcadores, por ejemplo «¿qué es el LDL?» o «¿hay que ir en ayunas?». Prueba con otras palabras o elige una de estas preguntas:"],
    personal: ["", "No puedo interpretar resultados personales ni dar indicaciones médicas. Esa pregunta es para tu profesional de salud: CHRONA te ayuda a preparar la conversación, pero quien diagnostica es tu médico."],
    saludo: ["", "¡Hola! Cuéntame qué quieres saber sobre CHRONA: cómo funciona, qué es un percentil, qué indican los relojes o cómo sumarte a la lista de espera. También puedo explicarte en términos generales qué mide un examen de rutina o un biomarcador, como el LDL o la ferritina."],
    bio: ["", "En la plataforma, cada biomarcador tiene su ficha educativa: qué es, para qué se mide y con qué otros valores se interpreta, con su fuente citada. Aquí puedes ver la de hemoglobina, en la sección Biomarcadores."]
  };
  /* CHRONI-MATCH:START · lógica pura (sin DOM); el arnés de prueba la extrae por estos marcadores */
  // Reglas de seguridad: se evalúan antes que nada y ganan siempre.
  const safetyRules = [
    ["metodo", /(calcul|formula|algoritm|modelo|codigo|metodo|entrena|coeficient|pondera|como se obtiene|como lo hacen)/],
    ["diagnostico", /(diagnost|enferm|estoy (bien|mal|sano)|reemplaza)/],
    ["personal", new RegExp([
      "cancer", "diabet", "tratamiento", "remedio", "medicament", "dosis", "suplement",
      "que (debo|tengo que) tomar", "grave", "peligr", "sintoma", "me duele",
      "\\bmi resultado", "\\bmis resultados", "\\bmi valor",
      // Interpretación en primera persona: "mi glucosa salió alta", "me salió bajo"…
      "\\bmis? (\\w+ ){1,3}(salio|salieron|sale|salen|dio|dieron|marca|marco)\\b",
      "\\bmis? (\\w+ ){1,2}(esta|estan) (muy |un poco |algo )?(alt|baj|elevad|alterad|fuera|mal\\b)",
      "\\bme (salio|salieron|sale|salen|dio|dieron)\\b",
      "\\btengo (el |la |los |las |mi |mis |un |una )?(\\w+ ){0,2}(muy |un poco |algo )?(alto|bajo|alta|baja|altos|bajos|altas|bajas|elevad\\w*|alterad\\w*)\\b",
      "\\btengo (el|la|los|las) (?!duda|pregunta|consulta|opcion|posibilidad)\\w+",
      "\\bes (malo|bueno|normal|preocupante) tener\\b", "\\bque hago\\b", "\\bque (debo|deberia|tengo que) hacer\\b",
      "\\b(debo|deberia|tengo que) preocupar", "\\bme preocupa", "\\bes grave\\b"
    ].join("|"))]
  ];
  // Reglas temáticas de respaldo, si ninguna ficha de la base coincide.
  const topicRules = [
    ["reloj", /(reloj|edad biolog|blood age|chrona age|envejec|mas anos|cuantos anos)/],
    ["percentil", /(percentil|mediana|p50|p25|p75)/],
    ["colores", /(color|turquesa|naranja|violeta|verde|rojo|amarillo)/],
    ["sistemas", /(sistema|organo)/],
    ["publicos", /(para quien|clinica|empresa|profesional|medico|doctor|laboratorios)/],
    ["laboratorio", /(laboratorio|repetir|trayectoria|evolucion|cambio en el tiempo)/],
    ["hemoglobina", /(hemoglobina|anemia)/],
    ["investigacion", /(investiga|estudio|universidad|ciencia|cientific|anonim|seudonim|pseudo)/],
    ["privacidad", /(dato|privacidad|ley|segur|compart|vend|elimin|borrar)/],
    ["por-que", /(por que existe|mision|vision|filosofia|fundador|quien(es)? (cre|hiz|est)|sinay|equipo)/],
    ["lista", /(lista|espera|sumar|suscrib|registr|precio|cuesta|cuando (lanz|abr|esta|sale)|lanz|abren|disponible)/],
    ["pasos", /(como funciona|que es chrona|que hace|pdf|subir|subo|cargar|cargo|empez|como se usa|como uso)/],
    ["saludo", /(quien eres|que eres|chroni|^ *hola|^ *buenas|buenos dias|buenas tardes|buenas noches|hey|holi|gracias)/],
    ["bio", /(biomarcador|examen|glucosa|colesterol|ldl|hdl|triglic|creatin|hemograma|ggt| alt |tsh|vitamina)/]
  ];
  // Siglas cortas: solo cuentan como palabra exacta, nunca como prefijo.
  const exactOnly = new Set(["ldl", "hdl", "tsh", "pcr", "vcm", "alt", "ast", "ggt", "bun", "vhs", "hba1c"]);
  const stopwords = new Set(("a al con cual cuales de del el en es esta este esto hay la las lo los me mi mis o para " +
    "por que se sirve sirven mide miden son su sus tu tus un una uno y como donde cuando significa significan " +
    "puedo debo tengo hago hace sobre entre").split(" "));
  function normalize(text) {
    return String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9ñ]+/g, " ").trim();
  }
  function scoreFicha(ficha, norm, tokens) {
    let score = 0;
    for (const raw of ficha.kw || []) {
      const kw = normalize(raw);
      if (!kw) continue;
      const words = kw.split(" ");
      if (words.length > 1) {
        if ((" " + norm + " ").includes(" " + kw + " ")) score += 3 * words.length;
      } else if (tokens.includes(kw)) {
        score += 2;
      } else if (!exactOnly.has(kw) && tokens.some(tok => {
        const shorter = Math.min(tok.length, kw.length);
        return shorter >= 5 && (tok.startsWith(kw) || kw.startsWith(tok));
      })) {
        score += 1;
      }
    }
    const own = new Set(tokens.filter(tok => !stopwords.has(tok)));
    const shared = new Set(normalize(ficha.q).split(" ").filter(tok => own.has(tok)));
    if (shared.size >= 2) score += 1;
    return score;
  }
  // Devuelve una clave de `questions`/`extra` (texto) o una ficha de la base (objeto).
  function chroniMatch(text, base) {
    const norm = normalize(text);
    const t = " " + norm + " ";
    for (const [key, re] of safetyRules) if (re.test(t)) return key;
    if (Array.isArray(base) && norm) {
      const tokens = norm.split(" ");
      let best = null, bestScore = 0;
      for (const ficha of base) {
        if (!ficha || !ficha.q || !ficha.a) continue;
        const score = scoreFicha(ficha, norm, tokens);
        if (score > bestScore) { best = ficha; bestScore = score; }
      }
      if (best && bestScore >= 2) return best;
    }
    for (const [key, re] of topicRules) if (re.test(t)) return key;
    return "nomatch";
  }
  /* CHRONI-MATCH:END */
  function match(text) {
    return chroniMatch(text, window.CHRONI_BASE);
  }

  function ask(key, typed) {
    // `key` puede ser una clave local o una ficha de window.CHRONI_BASE.
    const ficha = key && typeof key === "object" ? key : null;
    const entry = ficha ? [ficha.q, ficha.a, ficha.src] : questions[key] || extra[key] || extra.nomatch;
    const question = typed || entry[0], answer = entry[1], source = entry[2];
    if (!ficha) remaining.delete(key);
    if (chips.contains(document.activeElement)) close.focus({ preventScroll: true });
    chips.replaceChildren();
    latest = element("li", question);
    latest.className = "mascot-user";
    messages.append(latest);
    const typing = element("li", "");
    typing.className = "mascot-typing";
    typing.setAttribute("aria-label", "escribiendo…");
    typing.append(element("span", ""), element("span", ""), element("span", ""));
    messages.append(typing);
    revealLatest();

    function reply() {
      const bubble = element("li", answer);
      if (source) bubble.append(element("small", source));
      if (key === "lista") {
        const link = element("a", "Ir a la lista de espera");
        link.href = "#contacto";
        link.addEventListener("click", () => {
          seen.add("contacto");
          closePanel();
        });
        bubble.append(link);
      }
      typing.replaceWith(bubble);
      suggest();
      revealLatest();
    }
    if (motion.matches) reply();
    else setTimeout(reply, 700);
  }

  function hideHint() {
    clearTimeout(hintTimer);
    if (hint.contains(document.activeElement)) button.focus({ preventScroll: true });
    hint.hidden = true;
  }

  function openPanel() {
    hideHint();
    panel.hidden = false;
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-label", "Cerrar a Chroni");
    document.body.classList.add("mascot-open");
    if (!messages.childElementCount) {
      messages.append(element("li", "¡Hola! Soy Chroni, el asistente virtual de CHRONA. Te ayudo a entender la plataforma y tus exámenes. Elige una pregunta:"));
      suggest();
    }
    close.focus({ preventScroll: true });
    revealLatest();
  }

  function closePanel() {
    panel.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", "Abrir a Chroni, el asistente virtual de CHRONA");
    document.body.classList.remove("mascot-open");
    button.focus({ preventScroll: true });
  }

  button.addEventListener("click", () => panel.hidden ? openPanel() : closePanel());
  close.addEventListener("click", closePanel);
  const form = panel.querySelector(".mascot-form");
  if (form) {
    const input = form.querySelector("input");
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = "";
      ask(match(text), text);
    });
  }
  document.addEventListener("keydown", event => {
    if (panel.hidden) return;
    if (event.key === "Escape") {
      event.stopPropagation();
      closePanel();
    } else if (event.key === "Tab" && mobile.matches) {
      const controls = panel.querySelectorAll("button, a");
      const last = controls[controls.length - 1];
      if (event.shiftKey ? document.activeElement === close : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : close).focus();
      }
    }
  }, true);

  hint.querySelector(".mascot-close").addEventListener("click", hideHint);
  const waitlist = document.querySelector("#waitlistForm");
  waitlist?.addEventListener("focusin", hideHint);
  prompt.addEventListener("click", () => {
    openPanel();
    ask(prompt.dataset.question);
  });

  // Una franja central evita depender de la altura de cada sección.
  const sections = document.querySelectorAll("section[id]");
  let observer;
  let activeSection;
  function observeSections() {
    if (observer) observer.disconnect();
    const middle = Math.floor(window.innerHeight / 2);
    observer = new IntersectionObserver(() => {
      const section = Array.from(sections).find(node => {
        const rect = node.getBoundingClientRect();
        return rect.top <= middle && rect.bottom > middle;
      });
      const id = section?.id;
      if (id === activeSection) return;
      activeSection = id;
      hideHint();
      if (!hints[id] || seen.has(id) || !panel.hidden || waitlist?.contains(document.activeElement) ||
          messages.querySelector(".mascot-typing")) return;
      const [key, text] = hints[id];
      prompt.dataset.question = key;
      prompt.textContent = text;
      seen.add(id);
      hint.hidden = false;
      hintTimer = setTimeout(hideHint, 6000);
    }, { rootMargin: '-' + middle + 'px 0px -' + (window.innerHeight - middle - 1) + 'px 0px' });
    sections.forEach(section => observer.observe(section));
  }
  window.addEventListener("load", () => {
    setTimeout(() => {
      observeSections();
      window.addEventListener("resize", observeSections);
    }, 4000);
  }, { once: true });

  const pupils = root.querySelector(".mascot-pupils");
  function follow(event) {
    if (event.pointerType === "touch") return;
    const box = button.getBoundingClientRect();
    const dx = event.clientX - box.left - box.width / 2;
    const dy = event.clientY - box.top - box.height * 0.43;
    const scale = 2 / Math.max(85, Math.hypot(dx, dy));
    pupils.setAttribute("transform", "translate(" + dx * scale + " " + dy * scale + ")");
  }
  function updateMotion() {
    if (motion.matches) {
      window.removeEventListener("pointermove", follow);
      pupils.removeAttribute("transform");
    } else {
      window.addEventListener("pointermove", follow, { passive: true });
    }
  }
  motion.addEventListener("change", updateMotion);
  updateMotion();
})();


// Mascota · nebulosa animada (versión mini de la nebulosa del inicio) y arrastre con el mouse o el dedo
(() => {
  "use strict";
  const root = document.querySelector("[data-mascot]");
  if (!root) return;
  const button = root.querySelector(".mascot-btn");
  const main = root.querySelector(".mascot-btn .neb-canvas");
  const mini = root.querySelector(".neb-mini");
  const panel = root.querySelector("#mascotPanel");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");

  // --- Nebulosa: partículas sobre un toro inclinado, con surcos tipo huella que avanzan ---
  const ctx = main && main.getContext("2d");
  const mctx = mini && mini.getContext("2d");
  const N = 2600, TAU = Math.PI * 2;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pts = [];
  for (let k = 0; k < N; k++) pts.push({ u: rnd() * TAU, v: rnd() * TAU, du: 0.12 + rnd() * 0.22, s: 0.6 + rnd() ** 3 * 1.6, b: 0.45 + rnd() * 0.55 });
  const stops = [[63, 224, 208], [77, 124, 255], [155, 92, 255], [63, 224, 208]];
  function tint(x) {
    const f = (x % 1 + 1) % 1 * 3, i = Math.floor(f), t = f - i, a = stops[i], b = stops[i + 1];
    return [a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t | 0, a[2] + (b[2] - a[2]) * t | 0];
  }
  function draw(time) {
    if (!ctx) return;
    const W = main.width, c = W / 2, R = W * 0.3, r = W * 0.12, t = time / 1000;
    ctx.clearRect(0, 0, W, W);
    ctx.globalCompositeOperation = "lighter";
    const tilt = 0.62 + Math.sin(t * 0.35) * 0.1, spin = t * 0.25;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    for (let k = 0; k < N; k++) {
      const p = pts[k];
      const u = p.u + t * p.du * 0.4, v = p.v + t * 0.35;
      const wob = 1 + 0.08 * Math.sin(3 * u + t * 0.8);
      const ring = R * wob + r * Math.cos(v);
      let x = ring * Math.cos(u + spin), y = ring * Math.sin(u + spin), z = r * Math.sin(v);
      const y2 = y * ct - z * st, z2 = y * st + z * ct;
      const ridge = 0.5 + 0.5 * Math.sin(16 * v + 4 * u - t * 1.6);
      const depth = 0.55 + 0.45 * (z2 / (R + r));
      const a = Math.min(1, Math.max(0, p.b * (0.35 + 0.9 * ridge) * depth * 1.25));
      const col = tint(Math.min(0.999, Math.max(0, (x / (R + r) + 1) / 2 * 0.66 + 0.02)));
      ctx.fillStyle = "rgba(" + col[0] + "," + col[1] + "," + col[2] + "," + a.toFixed(3) + ")";
      const sz = p.s * (W / 120);
      ctx.fillRect(c + x - sz / 2, c + y2 - sz / 2 - W * 0.01, sz, sz);
    }
    ctx.globalCompositeOperation = "source-over";
    if (mctx && !panel.hidden) { mctx.clearRect(0, 0, mini.width, mini.height); mctx.drawImage(main, 0, 0, mini.width, mini.height); }
  }
  let raf = 0, onScreen = true;
  function loop(now) { draw(now); raf = requestAnimationFrame(loop); }
  function sync() {
    cancelAnimationFrame(raf); raf = 0;
    if (motion.matches || document.hidden || !onScreen) { draw(4000); return; }
    raf = requestAnimationFrame(loop);
  }
  document.addEventListener("visibilitychange", sync);
  motion.addEventListener("change", sync);
  new MutationObserver(() => draw(performance.now())).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  sync();

  // --- Arrastre ---
  const KEY = "chrona-mascota-pos";
  let drag = null, justDragged = false;
  function place(x, y) {
    const w = button.offsetWidth, h = button.offsetHeight, m = 8;
    x = Math.min(Math.max(m, x), window.innerWidth - w - m);
    y = Math.min(Math.max(m, y), window.innerHeight - h - m);
    root.style.left = x + "px"; root.style.top = y + "px";
    root.style.right = "auto"; root.style.bottom = "auto";
    const left = x + w / 2 < window.innerWidth / 2, top = y + h / 2 < window.innerHeight / 2;
    root.classList.toggle("is-left", left);
    root.classList.toggle("is-top", top);
    const room = top ? window.innerHeight - y - 86 - 12 : y + h - 86 - 12;
    root.style.setProperty("--mascot-room", Math.max(260, Math.min(520, room)) + "px");
    return { x: x, y: y };
  }
  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (saved) place(saved.rx * window.innerWidth, saved.ry * window.innerHeight);
    } catch (e) { /* sin almacenamiento: queda en la esquina */ }
  }
  button.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const box = root.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: e.clientX - box.left, oy: e.clientY - box.top, moved: false };
  });
  window.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
    if (!drag.moved) { drag.moved = true; root.classList.add("is-dragging"); const h = root.querySelector(".mascot-hint"); if (h) h.hidden = true; }
    e.preventDefault();
    place(e.clientX - drag.ox, e.clientY - drag.oy);
  });
  function end(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) {
      justDragged = true;
      root.classList.remove("is-dragging");
      const box = root.getBoundingClientRect();
      try { localStorage.setItem(KEY, JSON.stringify({ rx: box.left / window.innerWidth, ry: box.top / window.innerHeight })); } catch (err) { /* nada */ }
      setTimeout(() => { justDragged = false; }, 0);
    }
    drag = null;
  }
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
  // Si fue un arrastre, el clic no abre el chat.
  root.addEventListener("click", (e) => {
    if (justDragged && button.contains(e.target)) { e.stopImmediatePropagation(); e.preventDefault(); justDragged = false; }
  }, true);
  // Teclado: con el foco en la mascota, Shift + flechas la mueven.
  button.addEventListener("keydown", (e) => {
    const map = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] };
    if (!e.shiftKey || !map[e.key]) return;
    e.preventDefault();
    const box = root.getBoundingClientRect();
    place(box.left + map[e.key][0], box.top + map[e.key][1]);
  });
  window.addEventListener("resize", () => {
    if (root.style.left) { const box = root.getBoundingClientRect(); place(box.left, box.top); }
  });
  restore();
})();

// Árbol de la vida · raíces (biomarcadores), tronco, seis ramas (sistemas) y anillos (tiempo).
// Partículas con la paleta de la nebulosa del inicio; pulsos de luz suben de las raíces a las ramas.
(() => {
  "use strict";
  const canvas = document.getElementById("arbolCanvas");
  const ctx = canvas && canvas.getContext("2d");
  if (!ctx) return;
  const labelsBox = document.querySelector(".arbol-labels");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const VW = 1000, VH = 780, BASE = { x: 500, y: 540 }, TOP = { x: 500, y: 365 };
  const SYS = ["Inmune e inflamatorio", "Metabólico", "Cardiometabólico", "Hematológico", "Renal", "Hepático"];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // --- Geometría ---
  const segs = [];      // {x1,y1,x2,y2,w,kind,group,parent}
  const tips = [];      // índices de segmentos terminales de ramas
  const rootTips = [];
  function grow(x, y, ang, len, depth, max, kind, group, parent, spread) {
    const bend = (rnd() - 0.5) * 0.22;
    const a = ang + bend;
    const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
    const i = segs.push({ x1: x, y1: y, x2: x2, y2: y2, w: Math.max(0.6, (max - depth + 1) * (kind === "raiz" ? 1.3 : 1.7)), kind: kind, group: group, parent: parent }) - 1;
    if (depth >= max) { (kind === "raiz" ? rootTips : tips).push(i); return; }
    const n = depth === 0 && kind === "rama" ? 2 : (rnd() < 0.22 ? 3 : 2);
    for (let k = 0; k < n; k++) {
      const off = n === 2 ? (k ? 1 : -1) : (k - 1);
      grow(x2, y2, a + off * spread * (0.55 + rnd() * 0.5), len * (0.7 + rnd() * 0.12), depth + 1, max, kind, group, i, spread * 0.92);
    }
  }
  // tronco (varias hebras, como fibras)
  const trunk = [];
  for (let k = 0; k < 7; k++) {
    const t0 = (k - 3) * 5;
    trunk.push([[BASE.x + t0 * 1.6, BASE.y + 6], [BASE.x + t0 * 0.9 + Math.sin(k) * 3, (BASE.y + TOP.y) / 2], [TOP.x + t0 * 0.6, TOP.y]]);
  }
  // seis ramas principales
  const starts = [];
  for (let g = 0; g < 6; g++) {
    const f = g / 5;                       // 0..1 de izquierda a derecha
    const ang = -Math.PI / 2 + (f - 0.5) * 2.45;
    const sy = TOP.y + Math.abs(f - 0.5) * 70;
    const sx = TOP.x + (f - 0.5) * 18;
    starts.push(segs.length);
    grow(sx, sy, ang, 118 + rnd() * 26 - Math.abs(f - 0.5) * 30, 0, 4, "rama", g, -1, 0.46);
  }
  // raíces
  for (let g = 0; g < 6; g++) {
    const f = g / 5;
    const ang = Math.PI / 2 + (f - 0.5) * 2.6;
    grow(BASE.x + (f - 0.5) * 24, BASE.y + 4, ang, 66 + rnd() * 18, 0, 3, "raiz", g, -1, 0.5);
  }

  function chain(i) { const pts = []; while (i >= 0) { const s = segs[i]; pts.unshift([s.x2, s.y2]); if (s.parent < 0) pts.unshift([s.x1, s.y1]); i = s.parent; } return pts; }
  const branchPaths = tips.map((i) => ({ group: segs[i].group, pts: chain(i) }));
  const rootPaths = rootTips.map((i) => chain(i).reverse());
  function measure(pts) { const c = [0]; for (let k = 1; k < pts.length; k++) c.push(c[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1])); return c; }

  // posición de las etiquetas: centroide de las puntas de cada sistema
  if (labelsBox) {
    SYS.forEach((name, g) => {
      const t = tips.filter((i) => segs[i].group === g);
      let x = 0, y = 0; t.forEach((i) => { x += segs[i].x2; y += segs[i].y2; });
      x /= t.length; y /= t.length;
      const el = document.createElement("span");
      el.className = "arbol-label";
      el.textContent = name;
      el.style.left = (x / VW * 100).toFixed(2) + "%";
      el.style.top = ((y - 26) / VH * 100).toFixed(2) + "%";
      labelsBox.append(el);
    });
  }

  // --- Color ---
  const C = { teal: [63, 224, 208], blue: [77, 124, 255], violet: [155, 92, 255], orange: [240, 122, 58] };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t | 0, a[2] + (b[2] - a[2]) * t | 0];
  function colorAt(x, y) {
    if (y > BASE.y) return mix(C.teal, C.blue, Math.min(1, (y - BASE.y) / 260) * 0.35);
    if (y > TOP.y) return mix(C.blue, C.teal, (y - TOP.y) / (BASE.y - TOP.y) * 0.6);
    const f = Math.min(1, Math.max(0, x / VW));
    return f < 0.5 ? mix(C.teal, C.blue, f * 2) : mix(C.blue, C.violet, (f - 0.5) * 2);
  }
  const rgba = (c, a) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a.toFixed(3) + ")";

  // --- Capa estática (partículas a lo largo de cada segmento) ---
  const stat = document.createElement("canvas");
  const sctx = stat.getContext("2d");
  let S = 1, W = 0, H = 0;
  const dust = [];
  function bake() {
    seed = 99;
    dust.length = 0;
    const add = (x1, y1, x2, y2, w, kind, group) => {
      const len = Math.hypot(x2 - x1, y2 - y1), n = Math.max(2, Math.round(len / 1.6 * (0.6 + w * 0.25)));
      const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
      for (let k = 0; k < n; k++) {
        const t = rnd(), j = (rnd() - 0.5) * (w * 2.4 + 1.5);
        dust.push({ x: x1 + (x2 - x1) * t + nx * j, y: y1 + (y2 - y1) * t + ny * j, a: 0.18 + rnd() * 0.55, s: 0.5 + rnd() ** 3 * 1.8, kind: kind, group: group });
      }
    };
    segs.forEach((s) => add(s.x1, s.y1, s.x2, s.y2, s.w, s.kind, s.group));
    trunk.forEach((fib) => { for (let k = 1; k < fib.length; k++) add(fib[k - 1][0], fib[k - 1][1], fib[k][0], fib[k][1], 3.2, "tronco", -1); });
    // suelo: una línea de partículas
    for (let k = 0; k < 520; k++) { const x = 140 + rnd() * 720, fall = 1 - Math.abs(x - 500) / 360; dust.push({ x: x, y: BASE.y + 8 + (rnd() - 0.5) * 3, a: 0.05 + rnd() * 0.25 * fall, s: 0.5 + rnd() * 0.8, kind: "suelo", group: -1 }); }
    // halo de la copa
    for (let k = 0; k < 900; k++) { const ang = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 300; dust.push({ x: 500 + Math.cos(ang) * r * 1.15, y: 255 + Math.sin(ang) * r * 0.62, a: 0.03 + rnd() * 0.12, s: 0.4 + rnd() * 0.9, kind: "halo", group: -1 }); }
  }
  bake();
  function paintStatic(focus) {
    sctx.clearRect(0, 0, W, H);
    sctx.globalCompositeOperation = "lighter";
    for (const d of dust) {
      let a = d.a;
      if (focus) {
        const on = (focus === "raices" && d.kind === "raiz") || (focus === "ramas" && d.kind === "rama") || (typeof focus === "number" && d.kind === "rama" && d.group === focus) || (focus === "anillos" && d.kind === "tronco");
        a = on ? Math.min(1, a * 1.8) : a * 0.32;
      }
      sctx.fillStyle = rgba(colorAt(d.x, d.y), a);
      const sz = d.s * S;
      sctx.fillRect(d.x * S - sz / 2, d.y * S - sz / 2, sz, sz);
    }
  }

  // --- Pulsos ---
  const pulses = [];
  function spawn() {
    const b = branchPaths[Math.floor(rnd() * branchPaths.length)];
    const r = rootPaths[Math.floor(rnd() * rootPaths.length)];
    const fib = trunk[Math.floor(rnd() * trunk.length)];
    const pts = r.concat(fib.slice(1), b.pts.slice(1));
    pulses.push({ pts: pts, cum: measure(pts), d: 0, v: 90 + rnd() * 70, group: b.group });
  }
  function at(p, d) {
    const c = p.cum; let k = 1; while (k < c.length - 1 && c[k] < d) k++;
    const t = Math.min(1, Math.max(0, (d - c[k - 1]) / ((c[k] - c[k - 1]) || 1)));
    return [p.pts[k - 1][0] + (p.pts[k][0] - p.pts[k - 1][0]) * t, p.pts[k - 1][1] + (p.pts[k][1] - p.pts[k - 1][1]) * t];
  }

  let focus = null, last = 0, raf = 0, visible = false, ringT = 0;
  function resize() {
    const css = canvas.clientWidth || 600;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = canvas.width = Math.round(css * dpr);
    H = canvas.height = Math.round(css * dpr * VH / VW);
    stat.width = W; stat.height = H; S = W / VW;
    paintStatic(focus);
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(stat, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    // anillos del tiempo en la base del tronco
    ringT += dt;
    const ringBoost = focus === "anillos" ? 1.9 : focus ? 0.4 : 1;
    for (let k = 0; k < 4; k++) {
      const ph = ((ringT / 4.2) + k / 4) % 1;
      const rx = (26 + ph * 210) * S, ry = rx * 0.17;
      ctx.strokeStyle = rgba(C.teal, (1 - ph) * 0.42 * ringBoost);
      ctx.lineWidth = Math.max(1, 1.3 * S);
      ctx.beginPath(); ctx.ellipse(BASE.x * S, (BASE.y + 8) * S, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // pulsos
    if (pulses.length < 46 && Math.random() < dt * 14) spawn();
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i];
      p.d += p.v * dt;
      const total = p.cum[p.cum.length - 1];
      if (p.d > total) { pulses.splice(i, 1); continue; }
      const dim = focus && !(focus === "ramas" || focus === "raices" || focus === p.group) ? 0.25 : 1;
      for (let k = 0; k < 7; k++) {
        const pos = at(p, Math.max(0, p.d - k * 5));
        const col = colorAt(pos[0], pos[1]);
        ctx.fillStyle = rgba(k ? col : [235, 250, 255], (k ? (0.5 - k * 0.06) : 0.95) * dim);
        const r = (k ? 1.6 - k * 0.15 : 2.1) * S;
        ctx.beginPath(); ctx.arc(pos[0] * S, pos[1] * S, r, 0, Math.PI * 2); ctx.fill();
      }
    }
    // puntas que titilan (hojas / nodos)
    for (let k = 0; k < tips.length; k++) {
      const s = segs[tips[k]];
      const tw = 0.45 + 0.55 * Math.sin(now / 700 + k * 1.7);
      const on = !focus || focus === "ramas" || focus === s.group;
      const col = k % 7 === 0 ? C.orange : colorAt(s.x2, s.y2);
      ctx.fillStyle = rgba(col, (on ? 0.85 : 0.2) * tw);
      ctx.beginPath(); ctx.arc(s.x2 * S, s.y2 * S, (k % 7 === 0 ? 2.4 : 1.8) * S, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
  }
  function loop(now) { frame(now); raf = requestAnimationFrame(loop); }
  function sync() {
    cancelAnimationFrame(raf); raf = 0; last = 0;
    if (motion.matches || document.hidden || !visible) {
      if (!pulses.length) for (let k = 0; k < 30; k++) { spawn(); pulses[pulses.length - 1].d = rnd() * pulses[pulses.length - 1].cum.slice(-1)[0]; }
      frame(performance.now()); return;
    }
    raf = requestAnimationFrame(loop);
  }
  function setFocus(f) {
    focus = f; paintStatic(focus);
    document.querySelectorAll("[data-arbol]").forEach((b) => b.classList.toggle("is-on", b.getAttribute("data-arbol") === f));
    if (!raf) frame(performance.now());
  }
  document.querySelectorAll("[data-arbol]").forEach((b) => {
    const f = b.getAttribute("data-arbol");
    b.addEventListener("mouseenter", () => setFocus(f));
    b.addEventListener("focus", () => setFocus(f));
    b.addEventListener("click", () => setFocus(focus === f ? null : f));
    b.addEventListener("mouseleave", () => setFocus(null));
    b.addEventListener("blur", () => setFocus(null));
  });
  // El árbol es una figura abstracta: no reacciona al paso del mouse.

  let rt; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { resize(); sync(); }, 150); });
  document.addEventListener("visibilitychange", sync);
  motion.addEventListener("change", sync);
  if ("IntersectionObserver" in window) new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }).observe(canvas);
  else visible = true;
  resize(); sync();
})();
