(function (root, factory) {
  const data = root.ChronaPlatformData || (
    typeof module === "object" && module.exports
      ? require("./platform-data.js")
      : null
  );
  const evidence = root.ChronaEvidence || (typeof module === "object" && module.exports ? require("./ui/evidence.js") : null);
  const icons = root.ChronaIcons || (typeof module === "object" && module.exports ? require("./ui/icons.js") : null);
  const workflow = root.ChronaWorkflow || (typeof module === "object" && module.exports ? require("./ui/workflow.js") : null);
  const plots = root.ChronaPlots || (typeof module === "object" && module.exports ? require("./ui/plots.js") : null);
  const reading = root.ChronaReading || (typeof module === "object" && module.exports ? require("./ui/reading.js") : null);
  const consultation = root.ChronaConsultation || (typeof module === "object" && module.exports ? require("./ui/consultation.js") : null);
  const pdfReview = root.ChronaPdfReview || (typeof module === "object" && module.exports ? require("./ui/pdf-review.js") : null);
  const api = factory(data, evidence, icons, workflow, plots, reading, consultation, pdfReview);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChronaPlatform = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function (PlatformData, Evidence, Icons, Workflow, Plots, Reading, Consultation, PdfReview) {
  "use strict";

  const HAS_DOM = typeof document !== "undefined";
  const LEGACY_STORAGE_KEY = "chrona.platform.v5.local-history";
  let STORAGE_KEY = LEGACY_STORAGE_KEY;
  let account = null;
  let csrfToken = null;
  const PHENO_FIELDS = [
    "albumin", "creatinine", "glucose", "crp", "lymphocyte_pct",
    "mcv", "rdw", "alkaline_phosphatase", "wbc"
  ];
  const PERCENTILE_KEYS = ["p2_5", "p10", "p25", "p50", "p75", "p90", "p97_5"];
  const PERCENTILE_VALUES = [2.5, 10, 25, 50, 75, 90, 97.5];
  const ROUTES = [
    "inicio", "analisis", "biomarcadores", "sistemas", "reloj",
    "trayectoria", "consulta", "metodo", "genero", "alcance", "examenes", "mas"
  ];
  const SYSTEM_ALIASES = {
    metabolism: "metabolic",
    inflammation: "immune_inflammatory",
    hematology: "hematological",
    hepatic: "hepatic",
    renal: "renal",
    lipid: "cardiometabolic"
  };
  const SYNTHETIC_CONTEXTS = [
    ["menstrual_cycle"],
    ["perimenopause"],
    ["hormonal_contraception"],
    ["pregnancy_postpartum"],
    ["menopause"],
    ["hormone_therapy"]
  ];

  const $ = selector => HAS_DOM ? document.querySelector(selector) : null;
  const $$ = selector => HAS_DOM ? Array.from(document.querySelectorAll(selector)) : [];
  const deepClone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const finite = value => {
    if (value == null || (typeof value === "string" && !value.trim())) return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  };
  const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
  // Coma decimal en todo texto visible, igual que Evidence.formatValue.
  const fmt = (value, digits = 1) => value == null || !Number.isFinite(Number(value))
    ? "—" : Number(value).toFixed(digits).replace(".", ",");
  // Unidad legible para la pantalla; los datos y las exportaciones JSON conservan la unidad original.
  const UNIT_DISPLAY = {"10^3 cells/uL": "×10³/µL", "10^6 cells/uL": "×10⁶/µL"};
  const displayUnit = unit => unit == null ? "" :
    (UNIT_DISPLAY[unit] || String(unit).replace(/\bu(L|UI|IU|g|mol)\b/g, "µ$1"));
  // Búsqueda sin tildes ni mayúsculas.
  const normalizeSearch = text => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es").replace(/[^a-z0-9%]+/g, " ").trim();
  const fmtSmart = Evidence.formatValue;
  const icon = Icons.icon;
  const escapeHtml = value => String(value == null ? "" : value).replace(
    /[&<>'"]/g,
    character => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"}[character])
  );
  const today = () => new Date().toISOString().slice(0, 10);
  const timestamp = () => new Date().toISOString();
  const localeDate = value => {
    if (!value) return "Sin fecha";
    const date = new Date(`${value}T12:00:00`);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("es-CL");
  };
  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

  const BIOMARKER_KEYS = PlatformData ? PlatformData.biomarkerKeys.slice() : [];
  const BIOMARKERS = PlatformData ? PlatformData.biomarkers : {};
  const SYSTEMS = PlatformData ? PlatformData.systems : {};
  const EDUCATION = PlatformData ? (PlatformData.biomarkerEducation || {}) : {};
  const CONSTELLATION_SIZE = 6;
  // Subgrupo provisional "Tiroides y micronutrientes": fuera de los 31 del
  // comparador, de la cobertura y de los puntajes de sistemas.
  const SUPPLEMENTARY_KEYS = PlatformData?.supplementaryBiomarkerKeys
    ? PlatformData.supplementaryBiomarkerKeys.slice() : [];
  const SUPPLEMENTARY = PlatformData ? (PlatformData.supplementaryBiomarkers || {}) : {};
  const PANEL_GROUPS = PlatformData ? (PlatformData.panelGroups || {}) : {};
  const INPUT_KEYS = BIOMARKER_KEYS.concat(SUPPLEMENTARY_KEYS);
  const bioSpec = field => BIOMARKERS[field] || SUPPLEMENTARY[field] || null;
  const bioItem = field => state.biomarkers[field] || state.supplementary?.[field] || null;
  const bioTarget = field => (BIOMARKERS[field] ? state.biomarkers : state.supplementary);

  function createBiomarkerState(keys) {
    return (keys || BIOMARKER_KEYS).reduce((result, field) => {
      result[field] = {
        value: null,
        unit: bioSpec(field).unit,
        source: "manual",
        confirmed: false,
        unitError: null,
        conflict: false,
        pending: null
      };
      return result;
    }, {});
  }

  function emptyExtraction() {
    return {unitErrors: {}, conflictedFields: [], unsupportedDetected: [], fields: {}, questions: [], additional: []};
  }

  function emptyPdfReview() {
    return {active: false, confirmed: false, birthDate: "", labDate: "", sex: "", document: null};
  }

  function createInitialState() {
    return {
      consent: {
        investigational: false,
        storage: false,
        timestamp: null
      },
      profile: {
        id: null,
        label: "Sin perfil",
        sex: "",
        ageYears: null,
        labDate: today(),
        contextFlags: []
      },
      biomarkers: createBiomarkerState(),
      supplementary: createBiomarkerState(SUPPLEMENTARY_KEYS),
      derived: null,
      referenceData: null,
      history: [],
      extraction: emptyExtraction(),
      // Rango impreso por el laboratorio, por campo y en la unidad canónica: se muestra «según tu laboratorio»
      // junto a la posición ENS/NHANES, nunca fusionado y nunca en cálculos.
      labReferences: {},
      inputEvidence: {},
      // Revisión de los datos del informe PDF. La fecha de nacimiento vive solo aquí, en memoria: nunca se guarda en
      // el historial ni se exporta.
      pdfReview: emptyPdfReview(),
      // Informes PDF de una misma toma que se suman en la revisión (uno por examen: hemograma, perfil bioquímico…).
      // Cada uno guarda solo la respuesta de la API, que ya no trae el texto del PDF.
      pdfSources: [],
      ui: {
        ingestTab: "pdf",
        selectedBiomarker: null,
        selectedHistoryBiomarker: "glucose",
        analysisId: null,
        consultationDrafts: {}
      }
    };
  }

  let state = createInitialState();
  let profiles = [];
  let exampleCase = null;
  // Original files and object URLs live outside serializable application state.
  const sessionPdfs = new Map();
  let originalReturnTarget = null;

  const viewer = HAS_DOM && window.ChronaOriginal ? window.ChronaOriginal({
    files:sessionPdfs,label:key=>bioSpec(key).label,
    names:key=>[bioSpec(key)?.label,markerNames[key]?.display_es,...(markerNames[key]?.aliases||[])]
  }) : null;
  const intake = HAS_DOM && window.ChronaIntake ? window.ChronaIntake({
    state:()=>state,item:bioItem,esc:escapeHtml,date:Reading.collectionDateLabel,files:sessionPdfs,viewer,apiFetch,
    release:releaseSessionPdfs,refresh:renderCoverageLive,apply:applyPdfSources,invalidate:invalidateAnalysis,spec:bioSpec,
    route:()=>{routeTo("analisis");setIngestTab("pdf")},
    restoreReview:()=>{
      $("#age").value=state.profile.ageYears??"";$("#sex").value=state.profile.sex;$("#labDate").value=state.profile.labDate;
      renderEditors();renderPdfDemographics();renderPdfQuestions();renderCoverageLive();
    },
    resetActive:()=>{
      releaseSessionPdfs();state.pdfSources=[];resetBiomarkers();state.profile=createInitialState().profile;
      $("#age").value="";$("#sex").value="";$("#labDate").value=state.profile.labDate;
    }
  }) : null;
  function releaseSessionPdfs(id) {
    const ids = id ? [id] : [...sessionPdfs.keys()];
    viewer?.dispose(id);
    ids.forEach(key => {
      const source = sessionPdfs.get(key);
      if (source?.url) URL.revokeObjectURL(source.url);
      sessionPdfs.delete(key);
    });
    if (!sessionPdfs.size && $("#pdfOriginalPanel")) {
      $("#pdfOriginalPanel").hidden = true;
      $("#pdfOriginalSelect")?.replaceChildren();
      $("#pdfOriginalOpen")?.removeAttribute("href");
      setText("#pdfOriginalCaption", "");
      originalReturnTarget = null;
      if ($("#pdfOriginalReturn")) $("#pdfOriginalReturn").hidden = true;
      $("#manualOriginalAccess")?.replaceChildren();
    }
  }

  function pdfOrigin(field) {
    const value = bioItem(field)?.value;
    const candidates = state.pdfSources.flatMap(source => (source.data.fields || [])
      .filter(item => item.key === field).map(item => ({source, field: item})));
    return candidates.find(item => item.field.value === value) || candidates[0] || null;
  }

  function originalLinkHtml(field) {
    const origin = pdfOrigin(field);
    if (!origin || !sessionPdfs.has(origin.source.id)) return "";
    return `<button type="button" class="text-action" data-view-pdf="${escapeHtml(origin.source.id)}" ` +
      `data-pdf-field="${field}" data-pdf-page="${Number(origin.field.page) || 1}">Ver en el informe original · pág. ${Number(origin.field.page) || 1}</button>`;
  }

  function viewPdfSource(id, page=1, field=null) {
    const source=state.pdfSources.find(s=>s.id===id);
    if(!source || !sessionPdfs.has(id))return;
    $("#pdfOriginalPanel").hidden=false;
    viewer?.show(id,page,source.data.fields.find(f=>f.key===field));
  }

  function renderPdfOriginal() {
    const select = $("#pdfOriginalSelect");
    if (!select) return;
    const available = state.pdfSources.filter(source => sessionPdfs.has(source.id));
    $("#pdfOriginalPanel").hidden = !available.length;
    $(".analysis-layout")?.classList.toggle("has-pdf-viewer", Boolean(available.length));
    const previous = select.value;
    select.innerHTML = available.map(source => `<option value="${escapeHtml(source.id)}">${escapeHtml(source.name)}</option>`).join("");
    if (available.some(source => source.id === previous)) select.value = previous;
    if (available.length && viewer?.id()!==select.value) viewPdfSource(select.value);
  }
  // Nombre completo y alias del catálogo del lector de PDF (/api/marker-names). Opcional.
  let markerNames = {};

  function markerFullName(field) {
    const label = bioSpec(field)?.label || "";
    const full = markerNames[field]?.display_es || "";
    if (!full) return "";
    const plain = full.replace(/\s*\([^)]*\)\s*$/, "").trim();
    return normalizeSearch(plain) === normalizeSearch(label) || normalizeSearch(full) === normalizeSearch(label) ? "" : plain;
  }

  function matchesMarkerSearch(field, query) {
    const wanted = normalizeSearch(query);
    if (!wanted) return true;
    const names = markerNames[field] || {};
    return [bioSpec(field)?.label, field.replace(/_/g, " "), names.display_es].concat(names.aliases || [])
      .some(term => normalizeSearch(term).includes(wanted));
  }

  function markerFullNameHtml(field) {
    const full = markerFullName(field);
    return full ? `<small class="marker-fullname">${escapeHtml(full)}</small>` : "";
  }

  function sanitizeForStorage(sourceState) {
    return {
      version: "chrona-local-history-v1",
      savedAt: timestamp(),
      consent: {
        storage: Boolean(sourceState.consent.storage),
        timestamp: sourceState.consent.timestamp || null
      },
      history: deepClone(sourceState.history || [])
    };
  }

  function loadPersistentState(storage) {
    if (!storage) return null;
    try {
      const parsed = JSON.parse(storage.getItem(STORAGE_KEY) || "null");
      if (!parsed || parsed.version !== "chrona-local-history-v1" || !parsed.consent?.storage) return null;
      return {
        consent: parsed.consent,
        history: Array.isArray(parsed.history) ? parsed.history : []
      };
    } catch (_error) {
      return null;
    }
  }

  let switching=false,channel;
  // No credentials, identifiers or health data are sent between tabs.
  function watchWorkspace(){
    if(account?.kind!=='personal'||!window.BroadcastChannel)return;
    try{channel=new BroadcastChannel('chrona-v9-workspace')}catch(_){return}
    channel.onmessage=event=>{
      if(switching||!account)return;
      if(event.data==='erased'){reloadEmpty();return}
      if(event.data==='identity'){protection.cover();checkAccount()}
    };
  }
  function resetWorkspace(){
    switching=true;
    channel?.close();
    vault?.release();intake?.clear();session?.reset();desk?.reset();
    document.body.classList.add("is-leaving");
    releaseSessionPdfs();
    state = createInitialState();
    account = null;
    csrfToken = null;
    document.body.replaceChildren();
  }

  function leaveWorkspace(notify=false) {
    if(switching)return;
    if(notify)channel?.postMessage('identity');
    const next=window.location.pathname+window.location.search+window.location.hash;
    resetWorkspace();
    window.location.replace("/login?next=" + encodeURIComponent(next));
  }

  async function apiFetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
    const response = await fetch(url, {...options, headers, credentials: "same-origin"});
    if (response.status === 401) {
      if (HAS_DOM) leaveWorkspace();
      throw new Error("Tu sesión terminó. Inicia sesión para continuar.");
    }
    return response;
  }

  function configureAccount(identity) {
    account = identity.user;
    csrfToken = identity.csrfToken;
    STORAGE_KEY = LEGACY_STORAGE_KEY + "." + account.id;
    document.body.classList.add("has-account");
    const words = account.name.trim().split(/\s+/);
    setText("#accountInitials", (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toLocaleUpperCase("es"));
    if (account.kind === "demo") {
      const portrait = document.createElement("img");
      portrait.src = "/app/assets/people/carolina-munoz.webp";
      portrait.alt = "";
      portrait.width = 38;
      portrait.height = 38;
      portrait.addEventListener("error", () => portrait.remove(), {once: true});
      $("#accountInitials").append(portrait);
    }
    setText("#accountFirstName", words[0]);
    setText("#accountFullName", account.name);
    $("#accountMenuTrigger")?.setAttribute("aria-label", $("#accountInitials").textContent+" "+words[0]+", menú de cuenta");
    $("#accountMenu").hidden = false;
    if (account.kind === "personal" && loadLegacyHistory()?.history?.length) $("#legacyHistoryNotice").hidden = false;
  }

  function loadLegacyHistory() {
    try {
      const previous = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || "null");
      return previous?.version === "chrona-local-history-v1" && Array.isArray(previous.history) ? previous : null;
    } catch (_) { return null; }
  }

  async function checkAccount() {
    try {
      const response = await fetch("/api/auth/me", {credentials: "same-origin", cache: "no-store"});
      if (!response.ok) return false;
      const identity = await response.json();
      if (!identity.authenticated || (account && (identity.user.id !== account.id || identity.csrfToken !== csrfToken))) { leaveWorkspace(); return false; }
      return true;
    } catch (_) { return false; }
  }

  function persistLocalState() {
    if(!HAS_DOM||!account||exampleCase)return;
    return vault?.save();
  }

  function setText(selector, text) {
    const element = $(selector);
    if (element && element.textContent !== String(text == null ? "" : text)) element.textContent = text;
  }

  // Avisos breves: duran según su largo (mínimo 6 s) y se pueden cerrar. Lo importante también queda en la página.
  function showToast(message) {
    if (!HAS_DOM) return;
    const region = $("#toastRegion");
    if (!region) return;
    const toast = document.createElement("div");
    toast.className = "toast";
    const text = document.createElement("p");
    text.textContent = message;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "toast-close";
    close.setAttribute("aria-label", "Cerrar aviso");
    close.innerHTML = icon("x");
    close.addEventListener("click", () => { if (toast.parentNode === region) region.replaceChildren(); });
    toast.append(text, close);
    region.replaceChildren(toast);
    const duration = Math.max(6000, String(message).length * 70);
    window.setTimeout(() => {
      if (toast.parentNode === region && !toast.matches(":hover, :focus-within")) region.replaceChildren();
    }, duration);
  }

  function downloadText(filename, content, type) {
    if (!HAS_DOM) return;
    if(account?.kind==="personal"&&/^chrona[_-].+\.(svg|txt|json)$/.test(filename)&&
        filename!=="chrona_export.json"&&filename!=="chrona-codigos.txt"&&!filename.includes("plantilla")&&
        !confirm("El archivo incluye datos personales sin cifrar. ¿Descargarlo en este dispositivo?"))return;
    const blob = new Blob([content], {type: type || "text/plain;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function normalizeRoute(hash) {
    const value = String(hash || "").replace(/^#/, "").trim().toLowerCase();
    if (value === "resumen") return "inicio";
    if (value === "evolucion") return "trayectoria";
    return ROUTES.includes(value) ? value : "inicio";
  }

  // Only offer the compact chart for a complete, comparable four-visit example.
  // The full history view handles gaps, limits, and incompatible measurements.
  const session = HAS_DOM && window.ChronaSession ? window.ChronaSession({
    state:()=>state, getRows:()=>allBiomarkerRows().concat(supplementaryRows()),
    spec:bioSpec, unit:displayUnit, fmt:fmtSmart, esc:escapeHtml, icon, showToast,
    date:Reading.collectionDateLabel, key:consultationDraftKey, lab:consultationLabText,personName:()=>exampleCase?.personName||account?.name||"",
    questions:consultationQuestionPlan, education:EDUCATION, workflow:Workflow, systemLabel,
    renderBiomarkers, renderReportSummary, clearResultFilters, routeTo, openBiomarkerDetail,
    isDemo:()=>Boolean(exampleCase), guide:f=>desk?.guide(f), remember:()=>desk?.remember(), onFavorite:()=>{desk?.save();renderReportSummary()}
  }) : null;

  const desk = HAS_DOM && window.ChronaReadingDesk ? window.ChronaReadingDesk({
    state:()=>state, user:()=>account, session, keys:INPUT_KEYS, mainFields:BIOMARKER_KEYS, spec:bioSpec, item:bioItem, education:EDUCATION,
    unit:displayUnit, fmt:fmtSmart, esc:escapeHtml, icon, toast:showToast, date:Reading.collectionDateLabel,
    normalize:normalizeSearch, matches:matchesMarkerSearch, workflow:Workflow, systemLabel, apiFetch,
    renderReportSummary, renderBiomarkers, renderHistory, clearResultFilters, routeTo, openBiomarkerDetail,
    load:loadHistoryEntry, rows:()=>allBiomarkerRows().concat(supplementaryRows()), lab:consultationLabText,
    isDemo:()=>Boolean(exampleCase), evidence:Evidence, plots:Plots, reading:Reading,
    persist:persistLocalState, prepareVault:()=>vault?.createKey(), clear:clearLocalData, renderAll:renderAllResults, clocks:clockList, referenceBand, referenceSpec, download:downloadText, drawHistoryChart
  }) : null;

  function restoreComplete(id){
    const target=id||(!state.derived&&state.history.at(-1)?.id);
    if(target)loadHistoryEntry(target,{silent:true});
    renderHome();renderHistory();renderExamLibrary();updatePrivacyIndicator();
  }
  const vault=HAS_DOM && window.ChronaVault ? window.ChronaVault({
    state:()=>state,user:()=>account,esc:escapeHtml,toast:showToast,
    settings:()=>desk.settings(),apply:values=>desk.apply(values),legacyKey:()=>STORAGE_KEY,current:historyEntryFromState,
    update:()=>{renderHistory();renderHome();renderExamLibrary();updatePrivacyIndicator()},
    afterRestore:restoreComplete
  }):null;
  const protection=HAS_DOM && window.ChronaSecurity ? window.ChronaSecurity({
    session,esc:escapeHtml,toast:showToast,user:()=>account,apiFetch,vault,leave:leaveWorkspace,
    check:checkAccount,demo:()=>account?.kind==="demo",download:downloadText
  }):null;
  const recovery=HAS_DOM && window.ChronaRecovery ? window.ChronaRecovery({
    session,state:()=>state,user:()=>account,esc:escapeHtml,spec:bioSpec,toast:showToast,date:Reading.collectionDateLabel,
    apiFetch,vault,historyIssue:Workflow.historyIssue,keys:INPUT_KEYS,extra:SUPPLEMENTARY_KEYS,blank:createBiomarkerState,
    current:historyEntryFromState,download:downloadText,afterRestore:restoreComplete
  }):null;

  function overviewSeries() {
    const exams=state.history;
    const active=exams.findIndex(e=>e.id===state.ui.analysisId);
    if (active<0 || exams.length<2) return [];
    // Keep the closest compatible observations. On narrow screens, crowded points become a date list.
    return INPUT_KEYS.flatMap(field => {
      const points = [Workflow.measurement(exams[active],field)];
      if (!points[0] || !Number.isFinite(Date.parse(points[0].date)))return [];
      for(let i=active-1;i>=0 && points.length<5;i--){
        const p=Workflow.measurement(exams[i],field);
        if(!p||!(Date.parse(p.date)<Date.parse(points[0].date))||Workflow.comparisonReason(p,points[0]))break;
        points.unshift(p);
      }
      for(let i=active+1;i<exams.length && points.length<5;i++){
        const p=Workflow.measurement(exams[i],field);
        if(!p||!(Date.parse(p.date)>Date.parse(points.at(-1).date))||Workflow.comparisonReason(points.at(-1),p))break;
        points.push(p);
      }
      return points.length>=2 ? [{field, points, label:bioSpec(field).label}] : [];
    }).sort((a,b) => a.label.localeCompare(b.label,"es"));
  }

  function overviewPlot(series) {
    const {points,label} = series;
    const index = points.findIndex(p => p.id === state.ui.analysisId);
    const selected = points[index];
    if (!selected) return "";
    const values = points.map(p => p.value);
    const ref=state.labReferences?.[series.field];
    const common=ref&&points.every(p=>{
      const other=state.history.find(e=>e.id===p.id)?.labReferences?.[series.field];
      return other&&!other.converted&&other.min===ref.min&&other.max===ref.max&&other.unit===ref.unit&&other.texto===ref.texto;
    });
    const bounds=common&&!ref.converted&&ref.unit===selected.unit?[ref.min,ref.max].filter(Number.isFinite):[];
    const min = Math.min(...values,...bounds), max = Math.max(...values,...bounds);
    const coords = points.map(p => ({
      x: 100 * (Date.parse(p.date)-Date.parse(points[0].date)) / (Date.parse(points.at(-1).date)-Date.parse(points[0].date)),
      y: min === max ? 55 : 84 - 59 * (p.value-min)/(max-min)
    }));
    const line = coords.map(({x,y}) => x + "," + y).join(" ");
    const unit = escapeHtml(displayUnit(selected.unit));
    const crowded=coords.some((coord,i)=>i && coord.x-coords[i-1].x<23);
    const previous = points[index-1];
    const change = previous ? selected.value - previous.value : null;
    const comparison = !previous ? (state.history[0]?.id===selected.id?"Primera medición":"Sin cambio comparable con la fecha anterior") :
      (change===0 ? "Sin cambio" : (change>0 ? "Subió " : "Bajó ")+escapeHtml(fmtSmart(Math.abs(change)))+" "+unit)
      + " desde el " + escapeHtml(Reading.collectionDateLabel(previous.date));
    const month = new Intl.DateTimeFormat("es-CL",{month:"short",year:"numeric",timeZone:"UTC"});
    return `<div class="trend-number" aria-live="polite"><strong>${escapeHtml(fmtSmart(selected.value))}</strong> ${unit}<small>${comparison}</small></div>
      <div class="visit-plot${crowded?" visit-dense":""}" role="group" aria-label="Mediciones de ${escapeHtml(label)}. Elige una para abrir ese examen.">
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id="visitArea" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".16"/><stop offset="1" stop-color="currentColor" stop-opacity=".015"/></linearGradient>
            <linearGradient id="visitLine"><stop stop-color="var(--accent)"/><stop offset="1" stop-color="var(--teal)"/></linearGradient>
          </defs>
          ${bounds.map(n=>`<path d="M0 ${max===min?55:84-59*(n-min)/(max-min)}H100" fill="none" stroke="var(--control-border)" stroke-opacity=".65" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>`).join('')}
          <polygon fill="url(#visitArea)" points="0,100 ${line} 100,100"/>
          <polyline points="${line}" fill="none" stroke="url(#visitLine)" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-width="2.5"/>
        </svg>
        ${points.map((p,i) => `<button type="button" data-summary-date="${escapeHtml(p.id)}" aria-pressed="${i===index}" style="left:${coords[i].x}%;--level:${coords[i].y}%" >
          <span class="visit-value">${escapeHtml(fmtSmart(p.value))}</span>
          <span class="visit-dot"></span><span class="visit-date">${crowded?escapeHtml(localeDate(p.date)):month.format(new Date(p.date)).replace(".","").replace(" de "," ")}</span><span class="sr-only"> ${unit}. Abrir el examen del ${escapeHtml(Reading.collectionDateLabel(p.date))}</span></button>`).join("")}
      </div>${bounds.length?`<small class="visit-reference">Referencia común del laboratorio · ${escapeHtml(ref.texto||bounds.map(fmtSmart).join(' – '))} ${unit}</small>`:''}`;
  }

  function fitVisitDate(){
    const picker=$("#visitDate");
    if(!picker)return;
    const compact=window.innerWidth<=560||["150","200"].includes(document.documentElement.dataset.a11yText);
    const labels=state.history.slice().reverse();
    Array.from(picker.options).forEach((option,i)=>{
      const date=labels[i]?.labDate;
      if(!date)return;
      const full=Reading.collectionDateLabel(date);
      const short=/^\d{4}-\d{2}-\d{2}$/.test(date)?new Date(date+"T12:00:00Z").toLocaleDateString("es-CL",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}):full;
      const label=compact?short:full;
      if(option.textContent!==label)option.textContent=label;
      option.title=full;
    });
  }

  function renderReportSummary() {
    const panel = $("#reportSummary");
    if (!panel) return;
    const first = exampleCase?.custom?"":account?.name.trim().split(/\s+/)[0];
    $("#title-inicio").innerHTML = first ? `Hola, <em>${escapeHtml(first)}</em>` : "Resumen";
    const summary = $("#view-inicio .home-heading p");
    const picker = $("#visitPicker");
    picker.replaceChildren();
    panel.hidden = !state.derived;
    $("#view-inicio")?.classList.toggle("has-report", Boolean(state.derived));
    if (!state.derived) {
      summary.textContent = "Empieza con un informe o explora un ejemplo.";
      panel.innerHTML = ""; renderExamLibrary(); return;
    }
    const rows = allBiomarkerRows().concat(supplementaryRows()).filter(row => row.value != null);
    const confirmed = Reading.confirmedCounts(state.biomarkers,state.supplementary).total;
    const compared = rows.filter(row => row.range_available).length;
    const flagged = rows.filter(row => state.labReferences?.[row.field]?.flag);
    const original = state.pdfSources.find(item => sessionPdfs.has(item.id));
    const examplePdf = exampleCase?.entries.find(entry => entry.id === state.ui.analysisId)?.examplePdf;
    const dateLabel = Reading.collectionDateLabel(state.profile.labDate);
    const age = finite(state.profile.ageYears);
    const demo = Boolean(examplePdf);
    summary.textContent = state.history.length>1 ? `${state.history.length} exámenes en tu historial` : "Tu examen, paso a paso";
    if (state.history.length > 1 && state.history.some(e=>e.id===state.ui.analysisId)) {
      picker.innerHTML = `<label class="visit-select">${icon("calendar-days")}<span class="sr-only">Fecha del examen</span>
        <select id="visitDate">${[...state.history].reverse().map(entry =>
          `<option value="${escapeHtml(entry.id)}" ${entry.id===state.ui.analysisId?"selected":""}>${escapeHtml(Reading.collectionDateLabel(entry.labDate))}</option>`).join("")}</select>${icon("chevron-down")}</label>`;
      fitVisitDate();
      $("#visitDate").onchange = event => {
        loadHistoryEntry(event.target.value,{silent:true});
        $("#visitDate")?.focus({preventScroll:true});
      };
    }
    const series = overviewSeries();
    const active = series.find(s => s.field === state.ui.selectedHistoryBiomarker) || series[0];
    if (active) state.ui.selectedHistoryBiomarker = active.field;
    const flags = flagged.length
      ? `<button class="lab-jump" type="button" data-open-marks>${plural(flagged.length,"valor marcado","valores marcados")} por el laboratorio ${icon("arrow-right")}</button><div class="report-links desk-flags">${flagged.slice(0,3).map(row=>desk.summaryFlag(row)).join("")}</div>`
      : `<p>Sin marcas registradas del laboratorio.</p><small>${compared} con un grupo de comparación.</small>`;
    const tools = [
      ["consulta","Preparar mi consulta","Reúne resultados y preguntas para tu próxima visita.","consultation"],
      ["sistemas","Por sistema","Explora cómo se agrupan tus resultados en seis sistemas.","systems"],
      ["reloj","Relojes biológicos","Conoce las estimaciones y sus límites.","clock-3"]
    ];
    panel.innerHTML = `<div class="exam-spread">
      <article class="visit-report" aria-labelledby="reportSummaryTitle">
        <p class="visit-label">${icon("file-text")} ${demo || state.profile.id ? "Examen de ejemplo" : "Examen abierto"}</p>
        <h2 id="reportSummaryTitle">${plural(confirmed,"resultado","resultados")}</h2>
        <div class="visit-meta">${picker.childElementCount?`<span class="desk-date-context">${escapeHtml(dateLabel)} · </span>`:escapeHtml(dateLabel)+" · "}${age == null ? "Datos confirmados" : escapeHtml(fmtSmart(age))+" años al tomar la muestra"}</div>
        <div class="lab-reading">${flags}</div>
        <div class="summary-main-action">
          <a class="button button-primary" href="#biomarcadores" data-summary-route="biomarcadores">Ver resultados ${icon("arrow-right")}</a>
          ${original ? `<button class="open-report" type="button" data-view-pdf="${escapeHtml(original.id)}">${icon("file-text")} Ver PDF</button>`
            : examplePdf ? `<a class="open-report" href="${escapeHtml(examplePdf)}" target="_blank" rel="noopener">${icon("file-text")} Ver PDF</a>` : ""}
        </div>
      </article>
      ${active ? `<section class="visit-chart" aria-labelledby="visitChartTitle">
        <div class="visit-chart-top"><h2 id="visitChartTitle">Evolución</h2>
        <label class="marker-choice"><span class="sr-only">Resultado a comparar</span><select id="visitMarker">${series.map(s =>
          `<option value="${escapeHtml(s.field)}" ${s===active?"selected":""}>${escapeHtml(s.label)}</option>`).join("")}</select>${icon("chevron-down")}</label></div>
        <div id="visitGraph">${overviewPlot(active)}</div>
        <a href="#trayectoria" data-summary-route="trayectoria">Ver evolución completa ${icon("arrow-right")}</a>
      </section>` : `<section class="visit-guide"><h2>Tu informe</h2><p>${state.history.length<2?"Con dos exámenes comparables podrás ver los cambios.":"No hay una serie comparable para esta fecha."}</p>
        <p>${compared} de ${confirmed} resultados tienen un grupo de comparación. Puedes ver los valores de tu laboratorio y la comparación poblacional por separado.</p>
        ${!original && !demo ? "<p>Para consultar el PDF original, vuelve a seleccionarlo en Añadir examen.</p>" : ""}
        <a href="#examenes" data-summary-route="examenes">Ver mis exámenes ${icon("arrow-right")}</a></section>`}
      </div>
      ${session?.favoritesHTML() || ""}<nav class="visit-tools" aria-label="Explorar el examen">${tools.map(([route,title,description,glyph]) =>
      `<a href="#${route}" data-summary-route="${route}"><span class="tool-symbol">${icon(glyph)}</span>
       <span><strong>${title}</strong><small>${description}</small></span>${icon("arrow-right")}</a>`).join("")}</nav>`;
    if (active) {
      $("#visitMarker").onchange = event => {
        const next = series.find(s => s.field === event.target.value);
        state.ui.selectedHistoryBiomarker = next.field;
        $("#visitGraph").innerHTML = overviewPlot(next);
      };
    }
    renderExamLibrary();
  }

  function renderOpenExamContext() {
    const section=$("#openExamContext");
    if(!section)return;
    const route=normalizeRoute(window.location.hash);
    const view=$("#view-"+route);
    section.hidden=!state.derived||!["biomarcadores","sistemas","reloj"].includes(route);
    if(section.hidden)return;
    view.querySelector('.view-heading')?.after(section);
    const laboratory=Reading.laboratoryLabel(state.inputEvidence);
    section.innerHTML=`<div><span class="exam-context-label">Examen abierto</span><strong>${escapeHtml(Reading.collectionDateLabel(state.profile.labDate))}</strong>` +
      (laboratory?`<span class="exam-context-laboratory">${escapeHtml(laboratory)}</span>`:'')+`</div>` +
      (state.history.length>1?`<button type="button" class="button button-quiet" data-change-exam>${icon("calendar-days")} Cambiar examen</button>`:'');
  }

  function renderExamLibrary() {
    const list=$("#examLibrary");
    if(!list)return;
    const date=$("#examDateFilter")?.value||"";
    const entries=state.history.slice().sort((a,b)=>String(b.labDate||'').localeCompare(String(a.labDate||'')));
    if(state.derived&&!entries.some(entry=>entry.id===state.ui.analysisId))entries.unshift(historyEntryFromState());
    const shown=entries.filter(entry=>!date||entry.labDate===date);
    setText('.exam-library-options > summary',date?`Fecha: ${localeDate(date)}`:'Filtrar por fecha');
    const destination=state.ui.examReturnRoute;
    const notice=$("#examSelectionNotice");
    notice.hidden=!destination;
    const names={biomarcadores:'tus resultados',sistemas:'los resultados por sistema',reloj:'los relojes de edad'};
    notice.innerHTML=destination?`<p>Elige un examen para continuar en ${names[destination]||'tus resultados'}.</p><button type="button" class="button button-quiet" data-cancel-exam-change>Cancelar cambio</button>`:'';
    setText('#examLibraryCount',date?`${shown.length} de ${entries.length} exámenes`:`${plural(entries.length,'examen','exámenes')}`);
    $("#examClearFilter").hidden=!date;
    list.innerHTML=shown.map(entry=>{
      const active=entry.id===state.ui.analysisId;
      const counts=Reading.confirmedCounts(entry.biomarkers,entry.supplementary);
      const laboratory=Reading.laboratoryLabel(entry.inputEvidence);
      const age=finite(entry.profile?.ageYears);
      return `<li class="exam-record${active?' is-open':''}" data-exam-record="${escapeHtml(entry.id)}"${active?' aria-current="true"':''}><div class="exam-record-info">` +
        `<div class="exam-record-heading"><h2>${escapeHtml(Reading.collectionDateLabel(entry.labDate))}</h2>${active?`<span class="exam-open-label">${icon('check')}Examen abierto</span>`:''}</div>` +
        `<p><strong>${plural(counts.total,'resultado','resultados')}</strong>${age==null?'':` · ${fmtSmart(age)} años al tomar la muestra`}</p>` +
        (laboratory?`<p class="exam-record-laboratory">${escapeHtml(laboratory)}</p>`:'') +
        (!exampleCase?`<small>${!state.consent.storage||(active&&!state.history.some(saved=>saved.id===entry.id))?'Disponible durante esta sesión':'Guardado en este navegador'}</small>`:'') +`</div>` +
        `<div class="exam-library-actions"><button type="button" class="button button-secondary" data-open-exam="${escapeHtml(entry.id)}">${destination?'Usar este examen':'Ver resultados'}<span class="sr-only"> del ${escapeHtml(localeDate(entry.labDate))}</span></button>` +
        (exampleCase&&entry.examplePdf?`<a class="button button-quiet" href="${escapeHtml(entry.examplePdf)}" target="_blank" rel="noopener">${icon("file-text")} Ver PDF<span class="sr-only"> del ${escapeHtml(localeDate(entry.labDate))}</span></a>`:'')+`</div></li>`;
    }).join('');
    const empty=$("#examLibraryEmpty");
    if(empty){empty.hidden=shown.length>0;empty.textContent=date?'No hay exámenes para esa fecha. Prueba otra fecha o quita el filtro.':'Todavía no hay exámenes. Puedes subir tu primer informe.';}
    $("#examLibraryPrivacy").hidden = Boolean(exampleCase);
    setText('#examLibraryPrivacy',exampleCase?'Consulta un examen o abre su informe original.':state.consent.storage?'Tus resultados se guardan en este navegador. Los archivos PDF originales no se guardan.':'El examen abierto está disponible durante esta sesión. Puedes activar el historial en Añadir examen.');
  }

  function renderHome() {
    renderReportSummary();
    const current = $("#homeCurrent");
    if (!current) return;
    intake?.paint();
    const latest = state.history[state.history.length - 1];
    current.hidden = !state.derived && !latest;
    const profile = state.derived ? state.profile : latest?.profile;
    const derived = state.derived || latest?.derived;
    if (derived) {
      setText("#homeCurrentTitle", profile?.label || "Tu análisis");
      setText("#homeCurrentDescription", `${localeDate(profile?.labDate || latest?.labDate)} · ${Reading.confirmedCounts(state.derived ? state.biomarkers : latest?.biomarkers,state.derived ? state.supplementary : latest?.supplementary).total} resultados confirmados. ${state.derived ? "Puedes seguir leyendo tus resultados." : "Retoma el último examen guardado en este navegador."}`);
    }
  }

  function updateReviewStatus() {
    if (!HAS_DOM) return;
    const fields = INPUT_KEYS.filter(field => { const item = bioItem(field); return item.value != null || item.unitError || item.conflict || item.pending; });
    const rows=fields.map(field=>({field,item:bioItem(field),extracted:state.extraction.fields?.[field]}));
    const progress=PdfReview.progress(rows);
    const confirmed = progress.confirmed;
    const filter = state.ui.reviewFilter || "all";
    const query = $('#pdfReviewSearch')?.value || '';
    const buttons = $("#reviewFilter");
    if (buttons) buttons.hidden = !fields.length || !state.pdfReview.active;
    const active=Boolean(fields.length&&state.pdfReview.active);
    if($('#pdfReviewHeading'))$('#pdfReviewHeading').hidden=!active;
    if($('#pdfReviewTools'))$('#pdfReviewTools').hidden=!active;
    setText('#pdfReviewProgress',`${confirmed} de ${fields.length} resultados confirmados${progress.issues?` · ${plural(progress.issues,'dato necesita','datos necesitan')} aclaración`:''}.`);
    $$('[data-review-filter]').forEach(button=>{
      const key=button.dataset.reviewFilter;
      button.setAttribute('aria-pressed',String(key===filter));
      const count=button.querySelector('[data-review-count]');
      if(count)count.textContent=String(({all:progress.total,pending:progress.pending,issues:progress.issues,confirmed:progress.confirmed})[key]);
    });
    let visible=0,eligible=0;
    $$("#pdfReviewGrid [data-editor-field]").forEach(editor => {
      const item = bioItem(editor.dataset.editorField);
      const status=PdfReview.fieldState(item,state.extraction.fields?.[editor.dataset.editorField]);
      const hide = !matchesMarkerSearch(editor.dataset.editorField,query) || (filter==='confirmed'?!status.confirmed:filter==='pending'?status.confirmed:filter==='issues'?!status.issue:false);
      if (hide && editor.contains(document.activeElement)) $("[data-review-filter='" + filter + "']")?.focus();
      editor.hidden = hide;
      if(!hide){visible++;if(status.eligible&&!status.confirmed&&(!intake||intake.canBulk(editor.dataset.editorField)))eligible++;}
    });
    $$('#pdfReviewGrid [data-review-group]').forEach(group=>{
      const count=group.querySelectorAll('[data-editor-field]:not([hidden])').length;
      group.hidden=!count;
      group.querySelector('[data-review-group-count]').textContent=plural(count,'resultado','resultados');
    });
    setText('#reviewCount',active?`${plural(visible,'resultado','resultados')} en esta lista${visible!==fields.length?` de ${fields.length}`:''}.`:'');
    const empty=$('#pdfReviewEmpty');if(empty)empty.hidden=!active||visible>0;
    if($('#confirmPdfVisible')){ $('#confirmPdfVisible').disabled=!eligible;$('#confirmPdfVisible').textContent=`Confirmar valores de texto (${eligible})`; }
    if($('#confirmAllVisibleBtn')&&state.pdfReview.active)$('#confirmAllVisibleBtn').disabled=!eligible;
    else if($('#confirmAllVisibleBtn'))$('#confirmAllVisibleBtn').disabled=false;
    // Update labels without replacing the field that the person is editing.
    $$('[data-editor-field]').forEach(editor=>{
      const field=editor.dataset.editorField,status=PdfReview.fieldState(bioItem(field),state.extraction.fields?.[field]);
      const badge=editor.querySelector('.field-review-state');
      if(badge){badge.textContent=status.label;badge.dataset.reviewState=status.issue?'issue':status.confirmed?'confirmed':status.corrected?'corrected':'pending';}
      const label=editor.querySelector('.field-confirm > span');if(label)label.textContent=status.confirmed?'Confirmado':'Confirmar';
    });
    const next=$('#pdfReviewNext');
    if(next){
      const issues=Workflow.pdfSourceIssues(state.pdfSources).length;
      next.dataset.reviewAction=issues?'sources':!state.pdfReview.confirmed?'profile':progress.pending?'pending':'continue';
      next.textContent=issues?'Revisar los informes':!state.pdfReview.confirmed?'Revisar datos del informe':progress.pending?'Siguiente por revisar':'Ver mis resultados';
      next.disabled=!progress.pending&&state.pdfReview.confirmed&&Boolean($('#analyze')?.disabled);
    }
    const steps = $$("#analysisSteps > span");
    const step = state.derived ? 2 : fields.length ? 1 : 0;
    steps.forEach((node, index) => {
      if (index === step) node.setAttribute("aria-current", "step"); else node.removeAttribute("aria-current");
      // aria-current en un span no siempre se anuncia: el paso actual también se dice con texto.
      const label = node.nextElementSibling;
      label?.querySelector(".step-current")?.remove();
      if (index === step && label) label.insertAdjacentHTML("beforeend", `<span class="sr-only step-current"> (paso actual)</span>`);
    });
  }

  function renderRoute(route, moveFocus = true) {
    if (!HAS_DOM) return;
    const activeRoute = normalizeRoute(route);
    if(activeRoute!=="examenes")state.ui.examReturnRoute=null;
    $$("[data-view]").forEach(view => {
      const active = view.dataset.view === activeRoute;
      view.hidden = !active;
      view.classList.toggle("is-active", active);
    });
    $$("[data-route]").forEach(link => {
      const parent = ["sistemas", "reloj", "consulta"].includes(activeRoute) ? "biomarcadores"
        : ["metodo", "genero", "alcance"].includes(activeRoute) ? "mas"
        : activeRoute === "analisis" ? "examenes" : activeRoute;
      const active = link.dataset.route === activeRoute || (link.dataset.route === parent &&
        (link.hasAttribute("data-primary-nav") || link.dataset.route === "mas"));
      link.classList.toggle("is-active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
    // El foco va al título de la vista: el lector de pantalla anuncia dónde está la persona.
    const title = document.querySelector(".platform-view.is-active h1");
    const main = $("#mainContent");
    if (moveFocus) {
      if (title) { title.setAttribute("tabindex", "-1"); title.focus({preventScroll: true}); }
      else main?.focus({preventScroll: true});
    }
    window.scrollTo({top: 0, behavior: "instant"});
    document.title = `${title?.textContent || "Inicio"} · CHRONA`;
    if (activeRoute==="inicio") renderHome();
    if (activeRoute==="examenes") renderExamLibrary();
    if (activeRoute === "biomarcadores") renderBiomarkers();
    if (activeRoute === "sistemas") renderSystems();
    if (activeRoute === "reloj") renderSignals();
    if (activeRoute === "trayectoria") {
      state.ui.historyPointField=state.ui.selectedHistoryBiomarker;
      state.ui.historyPointId=state.ui.analysisId;
      renderHistory();
    }
    if (activeRoute === "genero") renderGenderComparison();
    if (activeRoute === "consulta") renderConsultation();

    renderOpenExamContext();
    desk?.route(activeRoute);
  }

  function routeTo(route) {
    if (!HAS_DOM) return;
    const normalized = normalizeRoute(route);
    if (window.location.hash !== `#${normalized}`) window.history.pushState(null, "", `#${normalized}`);
    renderRoute(normalized);
  }

  function setIngestTab(tabName) {
    state.ui.ingestTab = ["demo", "manual", "data", "pdf"].includes(tabName) ? tabName : "demo";
    $$("[data-ingest-tab]").forEach(button => {
      const active = button.dataset.ingestTab === state.ui.ingestTab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    });
    const manualContext = $(".profile-context");
    if (manualContext) manualContext.hidden = state.ui.ingestTab === "pdf";
    const panels = {
      demo: "#ingestPanelDemo",
      manual: "#ingestPanelManual",
      data: "#ingestPanelData",
      pdf: "#ingestPanelPdf"
    };
    Object.entries(panels).forEach(([name, selector]) => {
      const panel = $(selector);
      if (panel) panel.hidden = name !== state.ui.ingestTab;
    });
    if (!state.pdfReview.active && state.ui.pdfManualMode) renderManualOriginalAccess();
    renderCoverageLive();
  }

  function invalidateAnalysis() {
    state.derived = null;
    state.ui.analysisId = null;
    renderHome();
  }

  function updateProfileFromForm() {
    state.profile.ageYears = finite($("#age")?.value);
    const sex = $("#sex")?.value;
    // Sin opción por defecto: comparar con el grupo equivocado sin notarlo es peor que pedir el dato.
    state.profile.sex = sex === "male" || sex === "female" ? sex : "";
    state.profile.labDate = $("#labDate")?.value || "";
    state.profile.contextFlags = $$(
      "#contextFlags input[type=checkbox]:checked"
    ).map(input => input.value);
    invalidateAnalysis();
  }

  function resetBiomarkers() {
    state.biomarkers = createBiomarkerState();
    state.supplementary = createBiomarkerState(SUPPLEMENTARY_KEYS);
    state.extraction = emptyExtraction();
    state.labReferences = {};
    state.inputEvidence = {};
    state.pdfReview = emptyPdfReview();
    renderPdfDemographics();
    state.derived = null;
    state.ui.analysisId = null;
  }

  function assignBiomarkerValues(values, source, options) {
    const settings = options || {};
    resetBiomarkers();
    if (source !== "pdf") { releaseSessionPdfs(); state.pdfSources = []; }
    INPUT_KEYS.forEach(field => {
      if (!Object.prototype.hasOwnProperty.call(values || {}, field)) return;
      const value = finite(values[field]);
      if (value == null) return;
      const unitError = settings.unitErrors?.[field] || null;
      const conflict = (settings.conflictedFields || []).includes(field);
      bioTarget(field)[field] = {
        value,
        unit: bioSpec(field).unit,
        source: source || "manual",
        confirmed: Boolean(settings.confirmed) && !unitError && !conflict,
        unitError,
        conflict
      };
    });
    (settings.conflictedFields || []).forEach(field => {
      const item = bioItem(field);
      if (!item) return;
      item.source = source || "manual";
      item.confirmed = false;
      item.conflict = true;
    });
    state.extraction = Object.assign(emptyExtraction(), {
      unitErrors: {...(settings.unitErrors || {})},
      conflictedFields: [...(settings.conflictedFields || [])],
      unsupportedDetected: [...(settings.unsupportedDetected || [])]
    });
    renderEditors();
    renderCoverageLive();
    renderPdfSources();
  }

  function decorateProfiles(rawProfiles) {
    let femaleIndex = 0;
    return (rawProfiles || []).map(profile => {
      const copy = deepClone(profile);
      copy.contextFlags = [];
      if (copy.sex === "female") {
        copy.contextFlags = SYNTHETIC_CONTEXTS[femaleIndex % SYNTHETIC_CONTEXTS.length];
        femaleIndex += 1;
      }
      copy.labDate = today();
      return copy;
    });
  }

  const practice=HAS_DOM&&window.ChronaPractice?window.ChronaPractice({
    profiles:()=>profiles, port:"8944", session, keys:INPUT_KEYS,extra:SUPPLEMENTARY_KEYS,
    blank:createBiomarkerState,spec:bioSpec,esc:escapeHtml,apiFetch,toast:showToast
  }):null;

  function renderProfiles(){
    const container=$("#profileList");
    if(container&&practice)container.innerHTML=practice.cards();
  }

  function systemLabel(systemId) {
    return SYSTEMS[systemId]?.publicLabel || SYSTEMS[systemId]?.label || ({
      metabolic: "Metabólico",
      cardiometabolic: "Cardiometabólico",
      immune_inflammatory: "Inflamación / inmune",
      hematological: "Hematológico",
      renal: "Riñón",
      hepatic: "Hígado"
    }[systemId] || systemId);
  }

  function fieldEditor(field, compact) {
    const spec = bioSpec(field);
    const item = bioItem(field);
    const invalid = Boolean(item.unitError || item.conflict || item.pending);
    const extracted = state.extraction.fields?.[field];
    const reviewState = PdfReview.fieldState(item,extracted);
    const note = item.unitError
      ? `Unidad para revisar: ${item.unitError}`
      : item.pending
        ? item.pending.question
        : item.conflict
          ? "Conflicto entre resultados; no se autocompletó."
          : "Confirma valor y unidad antes del análisis.";
    return `<div class="field-editor ${invalid ? "needs-review" : ""}" data-editor-field="${field}">` +
      `<label><span>${escapeHtml(spec.label)}</span><small>${escapeHtml(displayUnit(spec.unit))}</small>${markerFullNameHtml(field)}` +
      `<input type="number" step="any" inputmode="decimal" data-bio-value="${field}" ` +
      `value="${item.value == null ? "" : escapeHtml(item.value)}" aria-describedby="note-${compact ? "pdf" : "manual"}-${field}" placeholder="Sin dato"></label>` +
      `<label class="field-confirm"><input type="checkbox" data-bio-confirm="${field}" aria-label="Confirmado: ${escapeHtml(spec.label)} en ${escapeHtml(displayUnit(spec.unit))}" ` +
      `${item.confirmed ? "checked" : ""} ${item.value == null || invalid ? "disabled" : ""}>` +
      `<span>${item.confirmed?'Confirmado':'Confirmar'}</span></label>` +
      (extracted ? `<span class="field-review-state">${reviewState.label}</span>` : "") +
      `<small class="field-note ${invalid ? "" : "sr-only"}" id="note-${compact ? "pdf" : "manual"}-${field}">${escapeHtml(note)}</small>` +
      pendingAnswersHtml(field, item) +
      pdfFieldDetailHtml(field) +
      originalLinkHtml(field) +
      (intake?.origin(field,compact)||"") +
      `${item.unitError || (item.conflict && !item.pending) ? `<button type="button" class="text-action" data-reset-field="${field}">Reingresar en unidad canónica</button>` : ""}` +
      `${compact ? "" : `<span class="source-tag">${escapeHtml(({manual:"Entrada manual",demo:"Ejemplo",pdf:"Informe PDF",csv:"Archivo CSV",json:"Archivo JSON"})[item.source] || "Por incorporar")}</span>`}` +
      `</div>`;
  }

  function filterManualResults() {
    const query = normalizeSearch($("#manualSearch")?.value || "");
    let count = 0;
    $$("#biomarkerGrid [data-editor-field]").forEach(editor => {
      const field = editor.dataset.editorField;
      const match = matchesMarkerSearch(field, query);
      editor.hidden = !match;
      if (match) count++;
    });
    $$("#biomarkerGrid .system-input-group").forEach(group => {
      group.hidden = !group.querySelector("[data-editor-field]:not([hidden])");
    });
    setText("#manualSearchCount", query ? `${count} resultado${count === 1 ? "" : "s"} en la lista. Tus otros datos se conservan.` : "Busca por nombre o recorre los resultados por función del cuerpo.");
    if ($("#manualSearchEmpty")) $("#manualSearchEmpty").hidden = count > 0;
  }

  function renderManualGrid() {
    const container = $("#biomarkerGrid");
    if (!container) return;
    const groups = Object.keys(SYSTEMS).map(systemId => {
      const fields = BIOMARKER_KEYS.filter(field => BIOMARKERS[field].primarySystem === systemId);
      if (!fields.length) return "";
      return `<fieldset class="system-input-group"><legend>${escapeHtml(systemLabel(systemId))}</legend>` +
        `<div>${fields.map(field => fieldEditor(field, false)).join("")}</div></fieldset>`;
    }).join("");
    const supplementary = Object.values(PANEL_GROUPS).map(group =>
      `<fieldset class="system-input-group is-provisional" data-panel-group="${escapeHtml(group.id)}">` +
      `<legend>${escapeHtml(group.label)} · subgrupo provisional</legend>` +
      `<p class="field-note">${escapeHtml(group.note)}</p>` +
      `<div>${group.biomarkerKeys.filter(field => SUPPLEMENTARY[field]).map(field => fieldEditor(field, false)).join("")}</div>` +
      `</fieldset>`
    ).join("");
    container.innerHTML = (groups || BIOMARKER_KEYS.map(field => fieldEditor(field, false)).join("")) + supplementary;
    filterManualResults();
  }

  function renderPdfReview() {
    const container = $("#pdfReviewGrid");
    if (!container) return;
    container.hidden = !state.pdfReview.active;
    const fields = INPUT_KEYS.filter(field => {
      const item = bioItem(field);
      return item.value != null || item.unitError || item.conflict || item.pending;
    });
    const priority = field => { const item = bioItem(field); return item.unitError || item.conflict || item.pending ? 0 : item.confirmed ? 2 : 1; };
    fields.sort((a, b) => priority(a) - priority(b));
    container.innerHTML = Object.keys(SYSTEMS).concat('additional').map(group=>{
      const members=fields.filter(field=>(bioSpec(field).primarySystem||'additional')===group);
      if(!members.length)return '';
      const label=group==='additional'?'Resultados adicionales':systemLabel(group);
      return `<fieldset class="pdf-review-group" data-review-group="${escapeHtml(group)}"><legend>${escapeHtml(label)} <span data-review-group-count>${plural(members.length,'resultado','resultados')}</span></legend>` +
        members.map(field=>fieldEditor(field,true)).join('') + '</fieldset>';
    }).join('');
    updateReviewStatus();
  }

  function bindEditorEvents() {
    $$("[data-bio-value]").forEach(input => {
      input.addEventListener("input", () => {
        const field = input.dataset.bioValue;
        const value = finite(input.value);
        bioItem(field).value = value;
        bioItem(field).confirmed = false;
        invalidateAnalysis();
        $$(`[data-bio-value="${field}"]`).forEach(peer => {
          if (peer !== input) peer.value = value == null ? "" : value;
        });
        $$(`[data-bio-confirm="${field}"]`).forEach(checkbox => {
          checkbox.checked = false;
          checkbox.disabled = value == null || Boolean(bioItem(field).unitError || bioItem(field).conflict || bioItem(field).pending);
        });
        renderCoverageLive();
      });
    });
    $$("[data-bio-confirm]").forEach(checkbox => {
      checkbox.addEventListener("change", () => {
        const field = checkbox.dataset.bioConfirm;
        const item = bioItem(field);
        invalidateAnalysis();
        item.confirmed = Boolean(
          checkbox.checked && item.value != null && !item.unitError && !item.conflict && !item.pending
        );
        $$(`[data-bio-confirm="${field}"]`).forEach(peer => {
          peer.checked = item.confirmed;
        });
        renderCoverageLive();
      });
    });
    $$("[data-pending-answer]").forEach(button => {
      button.addEventListener("click", () => answerPending(button.dataset.pendingAnswer, button.dataset.option));
    });
    $$("[data-reset-field]").forEach(button => {
      button.addEventListener("click", () => {
        const field = button.dataset.resetField;
        bioTarget(field)[field] = {
          value: null,
          unit: bioSpec(field).unit,
          source: "manual",
          confirmed: false,
          unitError: null,
          conflict: false,
          pending: null
        };
        invalidateAnalysis();
        delete state.extraction.unitErrors[field];
        delete state.labReferences[field];
        if (state.inputEvidence) delete state.inputEvidence[field];
        state.extraction.conflictedFields = state.extraction.conflictedFields.filter(item => item !== field);
        renderEditors();
        renderCoverageLive();
      });
    });
  }

  function renderEditors() {
    const editor = HAS_DOM ? document.activeElement?.closest("[data-editor-field]") : null;
    const field = editor?.dataset.editorField;
    const region = editor?.closest("#pdfReviewGrid") ? "#pdfReviewGrid" : "#biomarkerGrid";
    renderManualGrid();
    renderPdfReview();
    bindEditorEvents();
    if (field) $(`${region} [data-bio-value="${field}"]`)?.focus({preventScroll: true});
  }

  function confirmedValues() {
    return INPUT_KEYS.reduce((result, field) => {
      const item = bioItem(field);
      if (item.confirmed && item.value != null && !item.unitError && !item.conflict && !item.pending) {
        result[field] = item.value;
      }
      return result;
    }, {});
  }

  function coverageSnapshot(biomarkers) {
    const available = BIOMARKER_KEYS.filter(field => {
      const item = biomarkers[field];
      return item && item.confirmed && finite(item.value) != null && !item.unitError && !item.conflict && !item.pending;
    });
    const phenoMissing = PHENO_FIELDS.filter(field => !available.includes(field));
    const systemCoverage = Object.keys(SYSTEMS).reduce((result, systemId) => {
      const fields = SYSTEMS[systemId].biomarkerKeys || [];
      result[systemId] = {
        available: fields.filter(field => available.includes(field)).length,
        total: fields.length
      };
      return result;
    }, {});
    return {
      available,
      count: available.length,
      total: BIOMARKER_KEYS.length,
      pct: BIOMARKER_KEYS.length ? available.length / BIOMARKER_KEYS.length * 100 : 0,
      chronaReady: available.length / Math.max(BIOMARKER_KEYS.length, 1) >= 0.70,
      phenoReady: phenoMissing.length === 0,
      phenoMissing,
      systemCoverage
    };
  }

  function readinessRow(element, ready, title, detail) {
    if (!element) return;
    element.innerHTML = `<i class="readiness-dot ${ready ? "ready" : "pending"}" aria-hidden="true"></i>` +
      `<span><b>${escapeHtml(title)}</b><small>${escapeHtml(detail)}</small></span>`;
  }

  function renderCoverageLive() {
    const snapshot = coverageSnapshot(state.biomarkers);
    setText("#coverageChip", `${snapshot.count}/${snapshot.total}`);
    if ($("#analysisCoverageBar")) $("#analysisCoverageBar").style.width = `${snapshot.pct}%`;
    setText(
      "#coverageLiveText",
      snapshot.count
        ? `${snapshot.count} resultado${snapshot.count === 1 ? "" : "s"} confirmado${snapshot.count === 1 ? "" : "s"}. Solo usaremos esos datos.`
        : "Comprueba los valores con tu informe y marca los que coincidan."
    );
    const systemsWithData = Object.values(snapshot.systemCoverage).filter(item => item.available > 0).length;
    readinessRow(
      $("#systemsReadiness"),
      systemsWithData > 0,
      "Funciones del cuerpo",
      `${systemsWithData} de 6 grupos con al menos un resultado confirmado`
    );
    const coverageList = $("#coverageList");
    if (coverageList) {
      coverageList.querySelectorAll("[data-clock]").forEach(item => item.remove());
      coverageList.insertAdjacentHTML("beforeend", clockReadinessHtml(snapshot));
    }
    const analyze = $("#analyze");
    if (analyze) {
      analyze.disabled = intake?.blocked() || !state.consent.investigational || snapshot.count === 0
        || (state.pdfReview.active && !state.pdfReview.confirmed) || Workflow.pdfSourceIssues(state.pdfSources).length > 0;
    }
    const next = $("#analysisNextText"), nextButton = $("#analysisNextBtn");
    const hasValues = INPUT_KEYS.some(field => bioItem(field).value != null);
    let message = "", target = "";
    if (!state.consent.investigational) { message = "Confirma que conoces los límites de CHRONA."; target = "consent"; }
    else if (intake?.loading()) { message = "Espera a que termine la lectura o detenla."; target = "stopReading"; }
    else if (intake?.requiresCheck()) {message = "Confirma a quién corresponde cada informe de la toma."; target="ownerCheck";}
    else if (Workflow.pdfSourceIssues(state.pdfSources).length) { message = "Los informes no corresponden a la misma toma o sus datos no coinciden. Quita el que no corresponda antes de continuar."; target = "pdfSources"; }
    else if (state.pdfReview.active && !state.pdfReview.confirmed) { message = "Revisa y confirma las fechas, la edad y el sexo del informe."; target = "pdfDemographics"; }
    else if (!snapshot.count) { message = hasValues ? "Confirma al menos un valor que coincida con tu informe." : "Añade un informe o escribe los resultados que tengas."; target = hasValues && state.ui.ingestTab === "manual" ? "biomarkerGrid" : hasValues && state.ui.ingestTab === "pdf" && state.pdfReview.active ? "pdfReviewGrid" : "ingestTitle"; }
    else if (state.profile.ageYears == null || state.profile.ageYears < 18 || state.profile.ageYears > 100) { message = "Indica la edad que tenías el día del examen, entre 18 y 100 años."; target = "age"; }
    else if (!state.profile.sex) { message = "Elige con qué grupo, femenino o masculino, se compara tu examen."; target = "sex"; }
    else if (!state.profile.labDate) { message = "Indica la fecha del examen."; target = "labDate"; }
    else message = "Puedes continuar con los resultados confirmados. No necesitas completar los 31.";
    if (next) next.textContent = message;
    if (nextButton) { nextButton.hidden = !target; nextButton.dataset.analysisTarget = target; }
    updatePrivacyIndicator();
    updateReviewStatus();
  }

  function confirmAllVisible() {
    const visible = new Set(HAS_DOM ? $$("[data-editor-field]")
      .filter(editor => editor.getClientRects().length && !editor.closest("[hidden]"))
      .map(editor => editor.dataset.editorField) : INPUT_KEYS);
    let count = 0;
    INPUT_KEYS.forEach(field => {
      const item = bioItem(field);
      if (visible.has(field) && (!intake||intake.canBulk(field)) && item.value != null && !item.unitError && !item.conflict && !item.pending) {
        if (!item.confirmed) count += 1;
        item.confirmed = true;
      }
    });
    if (count) invalidateAnalysis();
    renderEditors();
    renderCoverageLive();
    showToast(count ? `${plural(count,'valor confirmado','valores confirmados')}.` : "No hay valores nuevos para confirmar en esta vista.");
  }

  function parseCsv(text) {
    const lines = String(text || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length < 2) throw new Error("El CSV necesita encabezado y al menos una fila.");
    const rows = lines.map(line => line.split(",").map(cell => cell.trim()));
    const headers = rows[0];
    const values = {};
    const profile = {};
    if (headers.includes("biomarker") && headers.includes("value")) {
      const fieldIndex = headers.indexOf("biomarker");
      const valueIndex = headers.indexOf("value");
      rows.slice(1).forEach(row => {
        const field = row[fieldIndex];
        if (INPUT_KEYS.includes(field) && finite(row[valueIndex]) != null) {
          values[field] = finite(row[valueIndex]);
        }
      });
    } else {
      const row = rows[1];
      headers.forEach((header, index) => {
        if (INPUT_KEYS.includes(header) && finite(row[index]) != null) values[header] = finite(row[index]);
        if (header === "age_years") profile.ageYears = finite(row[index]);
        if (header === "sex") profile.sex = row[index];
        if (header === "lab_date") profile.labDate = row[index];
        if (header === "context_flags") profile.contextFlags = row[index] ? row[index].split("|") : [];
      });
    }
    return {profile, values};
  }

  function parseJson(text) {
    const parsed = JSON.parse(text);
    const profile = parsed.profile || {
      ageYears: parsed.age || parsed.ageYears,
      sex: parsed.sex,
      labDate: parsed.labDate,
      contextFlags: parsed.contextFlags
    };
    const source = parsed.biomarkers || parsed.values || parsed;
    const values = {};
    INPUT_KEYS.forEach(field => {
      const candidate = source[field];
      const value = candidate && typeof candidate === "object" ? candidate.value : candidate;
      if (finite(value) != null) values[field] = finite(value);
    });
    return {profile, values};
  }

  function parseImportText(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) throw new Error("Pega los datos de un archivo CSV o JSON.");
    return /^[\[{]/.test(trimmed) ? parseJson(trimmed) : parseCsv(trimmed);
  }

  function applyImportedData(parsed, source) {
    const profile = parsed.profile || {};
    if (finite(profile.ageYears) != null) {
      state.profile.ageYears = finite(profile.ageYears);
      if ($("#age")) $("#age").value = state.profile.ageYears;
    }
    if (profile.sex === "female" || profile.sex === "male") {
      state.profile.sex = profile.sex;
      if ($("#sex")) $("#sex").value = profile.sex;
    }
    if (profile.labDate) {
      state.profile.labDate = profile.labDate;
      if ($("#labDate")) $("#labDate").value = profile.labDate;
    }
    state.profile.contextFlags = PlatformData.helpers.normalizeContextFlags(profile.contextFlags || []);
    $$("#contextFlags input[type=checkbox]").forEach(input => {
      input.checked = state.profile.contextFlags.includes(input.value);
    });
    state.profile.id = null;
    state.profile.label = source === "csv" ? "Importación CSV" : "Importación JSON";
    setText("#activeProfileLabel", state.profile.label);
    assignBiomarkerValues(parsed.values || {}, source, {confirmed: false});
  }

  function pdfStatusClass(data) {
    const pending = (data?.fields || []).some(field => field.status !== "ok") || (data?.questions || []).length;
    const empty = data?.recognized_count === 0 && !Object.keys(data?.supplementary_biomarkers || {}).length
      && !(data?.additional_fields || []).some(field => field.original_value != null);
    return Object.keys(data?.unit_errors || {}).length || (data?.conflicted_fields || []).length || pending || empty
      ? "pdf-status review"
      : "pdf-status success";
  }

  function pdfStatusMessage(data) {
    const recognized = Number(data?.recognized_count || Object.keys(data?.biomarkers || {}).length);
    const conflicts = (data?.conflicted_fields || []).length;
    const unitErrors = Object.keys(data?.unit_errors || {}).length;
    const extra = Number(data?.unsupported_detected_count || 0);
    const supplementary = Object.keys(data?.supplementary_biomarkers || {}).length;
    const questions = (data?.fields || []).filter(field => ["method_unconfirmed", "en_revision"].includes(field.status)).length
      + (data?.questions || []).length;
    const additional = (data?.additional_fields || []).filter(field => field.original_value != null).length;
    if (!recognized && !supplementary && !additional && !questions) {
      return "No encontramos resultados de exámenes de sangre en este PDF. CHRONA lee informes de laboratorio " +
        "(hemograma, perfil bioquímico, perfil lipídico y similares); los informes de imágenes, como radiografías " +
        "o resonancias, no traen valores para leer. Si es un examen de sangre, puedes escribir los valores a mano. " +
        "El servidor no conserva el texto extraído; puedes consultar el original durante esta sesión.";
    }
    const pending = [];
    if (conflicts) pending.push(`${plural(conflicts, "resultado", "resultados")} con datos que no coinciden`);
    if (unitErrors) pending.push(`${plural(unitErrors, "unidad", "unidades")} para revisar`);
    if (questions) pending.push(`${plural(questions, "pregunta", "preguntas")} por responder`);
    return `Encontramos ${recognized} de los 31 resultados principales` +
      (supplementary ? ` y ${supplementary} del subgrupo Tiroides y micronutrientes` : "") + ". " +
      (pending.length ? `Hay ${pending.join("; ")}. ` : "") +
      (extra ? `${extra} resultados adicionales no se usan en los cálculos. ` : "") +
      `Ahora comprueba las fechas y cada valor con tu informe. El servidor no conserva el texto extraído; el original está disponible durante esta sesión.`;
  }

  /* ------------------------------------------------------------------------
     Revisión del PDF (plataforma-v2). La API devuelve la salida «contrato B»:
     `fields` (36 keys), `additional_fields`, `questions` y `document`. Toda duda
     es una pregunta: método de PCR, valor fuera de las referencias, conflicto
     entre resultados, etiqueta ambigua. Edad, sexo y fecha de nacimiento se
     confirman siempre; la edad se calcula como toma − nacimiento.
     ------------------------------------------------------------------------ */
  const LAB_FLAG_TEXT = {"H": "alto según el laboratorio", "L": "bajo según el laboratorio",
    "↑": "alto según el laboratorio", "↓": "bajo según el laboratorio", "*": "marcado por el laboratorio"};

  function ageBetween(birthIso, takenIso) {
    const birth = /^\d{4}-\d{2}-\d{2}$/.test(birthIso || "") ? birthIso.split("-").map(Number) : null;
    const taken = /^\d{4}-\d{2}-\d{2}$/.test(takenIso || "") ? takenIso.split("-").map(Number) : null;
    if (!birth || !taken) return null;
    if (takenIso < birthIso) return null;
    let years = taken[0] - birth[0];
    if (taken[1] < birth[1] || (taken[1] === birth[1] && taken[2] < birth[2])) years -= 1;
    return years;
  }

  function labReferenceFromField(field) {
    if (!field?.lab_reference && !field?.lab_flag) return null;
    const reference = field.lab_reference || {};
    return {
      texto: reference.texto || null,
      min: finite(reference.min),
      max: finite(reference.max),
      tipo: reference.tipo || null,
      flag: field.lab_flag || null,
      unit: field.unit || bioSpec(field.key)?.unit || "",
      originalUnit: field.original_unit || null,
      converted: Boolean(field.conversion_applied)
    };
  }

  function pdfFieldDetailHtml(field) {
    const pdf = state.extraction.fields?.[field];
    if (!pdf) return "";
    const parts = [];
    if (pdf.original_value != null) {
      parts.push(`Impreso: ${escapeHtml(pdf.original_value)} ${escapeHtml(pdf.original_unit || "sin unidad")}`);
    }
    if(intake?.isScan(field))parts.push("Requiere confirmación individual");
    if (pdf.conversion_applied) parts.push(`convertido a ${escapeHtml(displayUnit(bioSpec(field).unit))} multiplicando por ${fmtSmart(pdf.conversion_applied.factor)}`);
    const reference = state.labReferences[field];
    if (reference?.texto) parts.push(`según tu laboratorio: ${escapeHtml(reference.texto)}`);
    if (reference?.flag) parts.push(escapeHtml(LAB_FLAG_TEXT[reference.flag] || 'marcado en el informe'));
    return parts.length ? `<small class="field-pdf-detail">${parts.join(" · ")}</small>` : "";
  }

  function pendingAnswersHtml(field, item) {
    if (!item.pending) return "";
    return `<div class="pending-answers">` + item.pending.options.map(option =>
      `<button type="button" class="button button-quiet button-small" data-pending-answer="${field}" ` +
      `data-option="${escapeHtml(option.id)}">${escapeHtml(option.label)}</button>`).join("") + `</div>`;
  }

  function answerPending(field, optionId) {
    const item = bioItem(field);
    if (!item?.pending) return;
    const option = item.pending.options.find(candidate => candidate.id === optionId);
    if (!option) return;
    if (option.value === undefined) {
      // «Ninguno» / «no es este valor»: el campo queda vacío.
      item.value = null;
    } else {
      item.value = option.value;
    }
    if (option.method) {
      item.method=option.method;
      (state.inputEvidence[field]||={}).method=option.method;
    }
    item.pending = null;
    item.conflict = false;
    item.confirmed = false;
    state.extraction.conflictedFields = state.extraction.conflictedFields.filter(key => key !== field);
    renderEditors();
    renderCoverageLive();
  }

  function assignQuestion(index, field) {
    const question = state.extraction.questions[index];
    if (!question) return;
    if (field && bioItem(field)) {
      const value = finite(String(question.original_value).replace(",", "."));
      const item = bioItem(field);
      item.value = value;
      item.source = "pdf";
      item.confirmed = false;
      item.pending = null;
      item.unitError = question.original_unit && question.original_unit !== bioSpec(field).unit
        ? `Unidad reportada ${question.original_unit}; se esperaba ${bioSpec(field).unit}.` : null;
    }
    question.resolved = true;
    renderPdfQuestions();
    renderEditors();
    renderCoverageLive();
  }

  function renderPdfQuestions() {
    const container = $("#pdfQuestions");
    if (!container) return;
    const open = state.extraction.questions.map((question, index) => ({question, index}))
      .filter(entry => !entry.question.resolved);
    container.hidden = open.length === 0;
    container.innerHTML = open.length
      ? `<strong>Preguntas sobre el informe</strong>` + open.map(({question, index}) =>
        `<div class="pdf-question"><p>Un resultado de ${escapeHtml(question.original_value)} ` +
        `${escapeHtml(question.original_unit || "")} (página ${question.page}) tiene una etiqueta que podría ser ` +
        `${question.candidatas.map(key => escapeHtml(bioSpec(key)?.label || key)).join(" o ")}. ¿Cuál es?</p>` +
        question.candidatas.map(key =>
          `<button type="button" class="button button-quiet button-small" data-question-assign="${index}" ` +
          `data-option="${escapeHtml(key)}">${escapeHtml(bioSpec(key)?.label || key)}</button>`).join("") +
        `<button type="button" class="button button-quiet button-small" data-question-assign="${index}" data-option="">Ninguno</button>` +
        `</div>`).join("")
      : "";
    $$("#pdfQuestions [data-question-assign]").forEach(button => {
      button.addEventListener("click", () => assignQuestion(Number(button.dataset.questionAssign), button.dataset.option));
    });
  }

  function demographicReasonText(code) {
    const texts = {
      falta_fecha_nacimiento: "El informe no trae fecha de nacimiento: ingrésala.",
      falta_fecha_toma: "El informe no trae una fecha de toma reconocible: ingrésala.",
      fecha_formato_ambiguo: "La fecha admite dos lecturas (día/mes): elige la correcta.",
      fechas_ambiguas: "El informe trae fechas distintas para el mismo dato: confírmala.",
      siglo_ambiguo: "El año viene con dos dígitos: confirma el siglo.",
      fechas_inconsistentes: "Las fechas no son coherentes entre sí: revísalas.",
      edad_discrepa_con_fechas: "La edad impresa no coincide con las fechas: confírmala.",
      sexo_no_encontrado: "El informe no indica el sexo: selecciónalo.",
      sexo_ambiguo: "El informe indica el sexo de forma contradictoria: selecciónalo.",
      sexo_ambiguo_HM: "La letra M puede ser «Masculino» o «Mujer» en este informe: selecciónalo.",
      fechas_toma_distintas_entre_informes: "Los informes tienen fechas de toma distintas. Junta solo informes del mismo día de toma: quita el que sea de otra fecha.",
      fechas_nacimiento_distintas_entre_informes: "Los informes traen fechas de nacimiento distintas: comprueba que todos sean de la misma persona.",
      sexo_distinto_entre_informes: "Los informes indican sexos distintos: comprueba que todos sean de la misma persona.",
      fecha_toma_solo_en_algunos_informes: "Solo algunos informes traen la fecha de toma: comprueba que todos sean del mismo día.",
      fecha_nacimiento_solo_en_algunos_informes: "Solo algunos informes traen la fecha de nacimiento: comprueba que todos sean de la misma persona.",
      edad_distinta_entre_informes: "La edad impresa en un informe no coincide con las fechas de otro: comprueba que todos sean de la misma persona."
    };
    return texts[code] || (code ? `Revisar: ${code}.` : "");
  }

  function renderPdfDemographics() {
    const box = $("#pdfDemographics");
    if (!box) return;
    const review = state.pdfReview;
    box.hidden = !review.active;
    if (!review.active) { box.replaceChildren(); return; }
    const documentData = review.document || {};
    const age = ageBetween(review.birthDate, review.labDate);
    const reasons = [documentData.fecha_toma_reason, documentData.fecha_nacimiento_reason, documentData.sex_reason,
      documentData.age_reason !== documentData.fecha_toma_reason && documentData.age_reason !== documentData.fecha_nacimiento_reason
        ? documentData.age_reason : null]
      .filter(Boolean).map(demographicReasonText).filter(Boolean);
    const candidates = []
      .concat((documentData.fecha_toma_candidatas || []).map(value => `toma ${localeDate(value)}`))
      .concat((documentData.fecha_nacimiento_candidatas || []).map(value => `nacimiento ${localeDate(value)}`));
    const printed = documentData.edad_impresa != null ? `Edad impresa en el informe: ${documentData.edad_impresa} años (solo para contrastar).` : "";
    const ready = age != null && age >= 18 && age <= 100 && (review.sex === "female" || review.sex === "male")
      && Boolean(review.labDate);
    const focusedId = box.contains(document.activeElement) ? document.activeElement.id : null;
    box.innerHTML =
      `<div class="panel-intro"><div><h3>Datos del informe</h3><p>Comprueba las fechas y el sexo en tu informe. Usamos las fechas para saber qué edad tenías ` +
      `el día del examen. Tu fecha de nacimiento no se guarda.</p></div>` +
      `<span class="data-badge">${review.confirmed ? "Confirmado" : "Por confirmar"}</span></div>` +
      `<div class="context-grid">` +
      `<label>Fecha de toma de muestra<input id="pdfLabDate" type="date" value="${escapeHtml(review.labDate)}"></label>` +
      `<label>Fecha de nacimiento<input id="pdfBirthDate" type="date" value="${escapeHtml(review.birthDate)}"></label>` +
      `<label>Sexo<select id="pdfSex"><option value="">Seleccionar</option>` +
      `<option value="female" ${review.sex === "female" ? "selected" : ""}>Femenino</option>` +
      `<option value="male" ${review.sex === "male" ? "selected" : ""}>Masculino</option></select></label>` +
      `</div>` +
      `<p class="pdf-age"><strong>Edad a la fecha de toma: ${age == null ? "—" : `${age} años`}</strong></p>` +
      (printed ? `<p class="tiny-note">${escapeHtml(printed)}</p>` : "") +
      (reasons.length ? `<ul class="pdf-reasons">${reasons.map(text => `<li>${escapeHtml(text)}</li>`).join("")}</ul>` : "") +
      (candidates.length ? `<p class="tiny-note">Lecturas posibles: ${escapeHtml(candidates.join(" · "))}</p>` : "") +
      `<label class="field-confirm"><input type="checkbox" id="pdfDemographicsConfirm" ${review.confirmed ? "checked" : ""} ` +
      `${ready ? "" : "disabled"}><span>Confirmo fecha de toma, fecha de nacimiento, edad y sexo</span></label>`;
    const sync = () => {
      review.labDate = $("#pdfLabDate")?.value || "";
      review.birthDate = $("#pdfBirthDate")?.value || "";
      review.sex = $("#pdfSex")?.value || "";
      review.confirmed = false;
      renderPdfDemographics();
      renderCoverageLive();
    };
    ["#pdfLabDate", "#pdfBirthDate", "#pdfSex"].forEach(selector => $(selector)?.addEventListener("change", sync));
    $("#pdfDemographicsConfirm")?.addEventListener("change", event => {
      const computed = ageBetween(review.birthDate, review.labDate);
      review.confirmed = Boolean(event.target.checked) && computed != null;
      if (review.confirmed) {
        state.profile.ageYears = computed;
        state.profile.sex = review.sex;
        state.profile.labDate = review.labDate;
        if ($("#age")) $("#age").value = computed;
        if ($("#sex")) $("#sex").value = review.sex;
        if ($("#labDate")) $("#labDate").value = review.labDate;
      }
      renderPdfDemographics();
      renderCoverageLive();
    });
    if (focusedId) document.getElementById(focusedId)?.focus({preventScroll: true});
  }

  function pendingFromField(field) {
    const label = bioSpec(field.key)?.label || field.key;
    const unit = bioSpec(field.key)?.unit || field.unit || "";
    if (field.status === "method_unconfirmed") {
      return {
        value: finite(field.value),
        pending: {
          kind: "metodo_pcr",
          question: `¿La PCR de tu informe es común o ultrasensible? Ambas se usan en ${unit}; confirma el método.`,
          options: [
            {id: "comun", label: "PCR común", value: finite(field.value), method: "comun"},
            {id: "ultrasensible", label: "PCR ultrasensible", value: finite(field.value), method: "ultrasensible"},
            {id: "ninguno", label: "No usar"}
          ]
        }
      };
    }
    if (field.status === "en_revision" && field.reason === "conflicto_valores") {
      const options = (field.candidatas_valores || []).filter(option => finite(option.value) != null)
        .map((option, index) => ({id: `c${index}`, label: `${fmtSmart(option.value)} ${unit} (${option.source ? `${option.source}, ` : ""}pág. ${option.page})`,
          value: finite(option.value)}));
      options.push({id: "ninguno", label: "Ninguno"});
      return {value: null, conflict: true, pending: {kind: "conflicto",
        question: `El informe trae ${label} con valores distintos. ¿Cuál corresponde a esta toma?`, options}};
    }
    if (field.status === "en_revision" && finite(field.valor_por_confirmar) != null) {
      const value = finite(field.valor_por_confirmar);
      return {value, pending: {kind: "plausibilidad",
        question: `${fmtSmart(value)} ${unit} queda fuera de lo observado en las poblaciones de referencia. ¿Es correcto?`,
        options: [{id: "si", label: "Sí, es el valor del informe", value}, {id: "no", label: "No, dejar vacío"}]}};
    }
    return null;
  }

  function pdfFileProblem(file) {
    if (!file) return "Selecciona un informe en PDF para continuar.";
    if (!intake?.isImage(file) && !/\.pdf$/i.test(file.name) && file.type !== "application/pdf") return "Selecciona un informe PDF, JPG o PNG, o usa la entrada manual.";
    if (file.size > 10 * 1024 * 1024 - 1024) return "El archivo supera el límite de 10 MB. Selecciona un archivo más pequeño.";
    return "";
  }

  // Hasta 8 informes de una misma toma (uno por examen) se suman en una sola revisión.
  const PDF_SOURCE_LIMIT = 8;

  async function extractPdf(method = 'text') {
    const input = $("#pdfFile");
    const files = Array.from(input?.files || []);
    const problem = files.length
      ? files.map(file => { const found = pdfFileProblem(file); return found && files.length > 1 ? `${file.name}: ${found}` : found; }).find(Boolean)
      : pdfFileProblem(null);
    if (problem) {
      setText("#pdfStatus", problem);
      if ($("#pdfStatus")) $("#pdfStatus").className = "pdf-status error";
      input?.setAttribute("aria-invalid", "true");
      input?.focus();
      return;
    }
    input?.removeAttribute("aria-invalid");
    if (!state.consent.investigational) {
      setText("#pdfStatus", "Antes de leer el informe, confirma que CHRONA no reemplaza una consulta.");
      if ($("#pdfStatus")) $("#pdfStatus").dataset.consentRequired = "true";
      $("#consent")?.focus();
      return;
    }
    if (files.length > PDF_SOURCE_LIMIT) {
      setText("#pdfStatus", `Puedes juntar hasta ${PDF_SOURCE_LIMIT} informes de una persona. Selecciona menos archivos.`);
      if ($("#pdfStatus")) $("#pdfStatus").className = "pdf-status error";
      return;
    }
    await intake.read(files,method);
  }

  // Une las respuestas de varios informes. Nada se elige en silencio: un mismo resultado con valores distintos
  // es una pregunta («¿cuál corresponde a esta toma?») y fechas o sexo distintos dejan el dato por confirmar.
  function pdfValueCandidates(field, source) {
    if (field.reason === "conflicto_valores") {
      return (field.candidatas_valores || []).map(option => Object.assign({}, option, {source}));
    }
    if (field.original_value == null) return [];
    return [{original_value: field.original_value, original_unit: field.original_unit,
      value: field.value ?? field.valor_por_confirmar ?? null, page: field.page, source}];
  }

  function mergePdfFields(lists) {
    const order = [];
    const byKey = {};
    lists.forEach(({name, fields}) => (fields || []).forEach(field => {
      if (!byKey[field.key]) { byKey[field.key] = []; order.push(field.key); }
      byKey[field.key].push({field, name});
    }));
    const conflicted = [];
    const fields = order.map(key => {
      const entries = byKey[key];
      if (entries.length === 1) return entries[0].field;
      const candidates = entries.flatMap(({field, name}) => pdfValueCandidates(field, name));
      const distinct = new Set(candidates.map(option => `${option.original_value}|${option.original_unit || ""}`));
      const plain = entries.map(entry => entry.field)
        .filter(field => field.reason !== "conflicto_valores" && field.original_value != null);
      if (distinct.size <= 1 && plain.length) {
        const chosen = Object.assign({}, plain.find(field => field.status === "ok") || plain[0]);
        if (!chosen.lab_reference) chosen.lab_reference = plain.map(field => field.lab_reference).find(Boolean) || null;
        if (!chosen.lab_flag) chosen.lab_flag = chosen.flag = plain.map(field => field.lab_flag).find(Boolean) || null;
        return chosen;
      }
      conflicted.push(key);
      const base = entries[0].field;
      return {key, grupo: base.grupo, value: null, unit: base.unit, original_value: null, original_number: null,
        original_unit: null, conversion_applied: null, status: "en_revision", reason: "conflicto_valores",
        censoring: null, flag: null, lab_flag: null, lab_reference: null, page: base.page,
        candidatas_valores: candidates.map(({original_value, original_unit, value, page, source}) =>
          ({original_value, original_unit, value, page, source}))};
    });
    return {fields, conflicted};
  }

  function mergePdfDocuments(documents) {
    const merged = Object.assign({}, documents[0], {text_layer: true, text_layer_reason: null, message: null});
    if(documents.some(item=>item.extraction_method==='indra_ocr')){
      merged.extraction_method='indra_ocr';
      merged.message='Esta revisión incluye lecturas de escaneo. Comprueba cada valor y unidad con el original antes de confirmar.';
      merged.ocr_rows_omitted=documents.reduce((sum,item)=>sum+(item.ocr_rows_omitted||0),0);
    }
    const agree = (field, reason, partialReason) => {
      const known = documents.map(item => item[field]).filter(value => value != null && value !== "");
      const values = [...new Set(known)];
      if (values.length === 1) {
        // Un dato que traen solo algunos informes no prueba que los demás sean del mismo día o de la misma persona.
        const partial = partialReason && known.length < documents.length;
        Object.assign(merged, {[field]: values[0], [`${field}_reason`]: partial ? partialReason : null,
          [`${field}_candidatas`]: []});
      } else if (values.length > 1) {
        Object.assign(merged, {[field]: null, [`${field}_reason`]: reason, [`${field}_candidatas`]: values.sort()});
      } else {
        Object.assign(merged, {[field]: null,
          [`${field}_reason`]: documents.map(item => item[`${field}_reason`]).find(Boolean) || null,
          [`${field}_candidatas`]: [...new Set(documents.flatMap(item => item[`${field}_candidatas`] || []))].sort()});
      }
    };
    agree("fecha_toma", "fechas_toma_distintas_entre_informes", "fecha_toma_solo_en_algunos_informes");
    agree("fecha_nacimiento", "fechas_nacimiento_distintas_entre_informes", "fecha_nacimiento_solo_en_algunos_informes");
    agree("sex", "sexo_distinto_entre_informes");
    const printed = [...new Set(documents.map(item => item.edad_impresa).filter(value => value != null))];
    merged.edad_impresa = printed.length === 1 ? printed[0] : null;
    // La edad se calcula en la revisión con las fechas confirmadas; una edad impresa distinta es una alerta.
    merged.age = null;
    const computed = ageBetween(merged.fecha_nacimiento, merged.fecha_toma);
    merged.age_reason = printed.length > 1 || (computed != null && printed.length === 1 && printed[0] !== computed)
      ? "edad_distinta_entre_informes" : null;
    return merged;
  }

  function mergePdfExtractions(sources) {
    const list = (sources || []).filter(source => source?.data);
    if (list.length <= 1) return list[0]?.data || null;
    const usable = list.filter(source => source.data.document?.text_layer !== false || source.data.document?.extraction_method==='indra_ocr');
    if (!usable.length) return list[0].data;
    const {fields, conflicted} = mergePdfFields(usable.map(source => ({name: source.name, fields: source.data.fields})));
    const seen = new Set();
    const additional = usable.flatMap(source => source.data.additional_fields || []).filter(field => {
      const id = `${field.key}|${field.original_value}|${field.original_unit || ""}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const valuesOf = group => Object.fromEntries(fields.filter(field => field.grupo === group && field.status === "ok")
      .map(field => [field.key, field.value]));
    const biomarkers = valuesOf("core");
    const supplementary = valuesOf("supplementary");
    const unitErrors = {};
    fields.filter(field => field.status === "requiere_revision").forEach(field => {
      unitErrors[field.key] = usable.map(source => source.data.unit_errors?.[field.key]).find(Boolean) || "Unidad para revisar.";
    });
    const document = mergePdfDocuments(usable.map(source => source.data.document || {}));
    const detected = [...new Set(additional.filter(field => field.original_number != null).map(field => field.key))];
    return {
      schema_version: usable[0].data.schema_version,
      document,
      fields,
      additional_fields: additional,
      questions: usable.flatMap(source => (source.data.questions || []).map(question => Object.assign({}, question, {source: source.name}))),
      age: null,
      sex: document.sex,
      fecha_toma: document.fecha_toma,
      biomarkers,
      supplementary_biomarkers: supplementary,
      unit_errors: unitErrors,
      conflicted_fields: fields.filter(field => field.reason === "conflicto_valores").map(field => field.key),
      recognized_count: Object.keys(biomarkers).length,
      unsupported_detected: detected,
      unsupported_detected_count: detected.length,
      text_layer: true,
      raw_text_retained: false,
      sources: list.map(source => source.name),
      merged_conflicts: conflicted
    };
  }

  function applyPdfSources(failures) {
    const sources = state.pdfSources;
    renderManualOriginalAccess();
    const status = $("#pdfStatus");
    if (!sources.length) {
      assignBiomarkerValues({}, "pdf");
      state.profile.label = "Sin perfil";
      setText("#activeProfileLabel", state.profile.label);
      renderPdfDemographics();
      renderPdfQuestions();
      if (status) { status.textContent = ""; status.className = "pdf-status"; }
      if ($("#pdfUnsupported")) $("#pdfUnsupported").hidden = true;
      renderPdfSources();
      return;
    }
    // Lo que la persona ya confirmó o escribió se mantiene si el valor no cambió al sumar otro informe.
    const reviewed = {};
    INPUT_KEYS.forEach(key => {
      const item = bioItem(key);
      if(item?.value!=null)reviewed[key]={item:deepClone(item),extracted:state.extraction.fields?.[key]?deepClone(state.extraction.fields[key]):null};
    });
    const previous = state.pdfReview;const priorEvidence=state.inputEvidence;
    const merged = mergePdfExtractions(sources);
    applyPdfExtraction(merged);
    Object.entries(reviewed).forEach(([key, prior]) => {
      const item = bioItem(key);
      if (priorEvidence[key] && state.inputEvidence[key] && prior.extracted?.value===state.extraction.fields?.[key]?.value && prior.extracted?.status==='ok' && state.extraction.fields?.[key]?.status==='ok') {
        const {laboratory,method}=priorEvidence[key];
        if(laboratory||method)Object.assign(state.inputEvidence[key],{laboratory,method});
      }
      if(PdfReview.preserveEdit(prior.item,prior.extracted,item,state.extraction.fields?.[key])){
        item.value=prior.item.value;item.confirmed=Boolean(prior.item.confirmed);
      } else if (prior.item.confirmed && PdfReview.fieldState(item).eligible && item.value === prior.item.value) item.confirmed = true;
    });
    const review = state.pdfReview;
    const documentData = review.document || {};
    if (previous?.active) {
      if (!review.labDate && documentData.fecha_toma_reason !== "fechas_toma_distintas_entre_informes") review.labDate = previous.labDate;
      if (!review.birthDate && documentData.fecha_nacimiento_reason !== "fechas_nacimiento_distintas_entre_informes") review.birthDate = previous.birthDate;
      if (!review.sex && documentData.sex_reason !== "sexo_distinto_entre_informes") review.sex = previous.sex;
    }
    renderEditors();
    renderCoverageLive();
    renderPdfDemographics();
    const notes = (failures || []).slice();
    if (sources.length > 1) {
      sources.filter(source => source.data.document?.text_layer === false && source.data.document?.extraction_method!=='indra_ocr')
        .forEach(source => notes.push(`${source.name}: ${source.data.document.message || "no tiene texto para leer."}`));
    }
    if (status) {
      let text = status.textContent;
      if (sources.length > 1) {
        const dates = documentData.fecha_toma_reason === "fechas_toma_distintas_entre_informes"
          ? (documentData.fecha_toma_candidatas || []).map(localeDate) : [];
        const person = ["sexo_distinto_entre_informes", "fechas_nacimiento_distintas_entre_informes", "edad_distinta_entre_informes"]
          .some(code => [documentData.sex_reason, documentData.fecha_nacimiento_reason, documentData.age_reason].includes(code));
        const warnings = [];
        if (dates.length) warnings.push(`los informes tienen fechas de toma distintas (${dates.join(" y ")}). Junta solo informes del mismo día de toma; quita el que sea de otra fecha.`);
        if (person) warnings.push("los informes no parecen ser de la misma persona (sexo, nacimiento o edad no coinciden). Quita el que no corresponda.");
        text = (warnings.length ? `Atención: ${warnings.join(" Además, ")} ` : "") + `Juntamos ${sources.length} informes. ${text}`;
        if (warnings.length) status.className = "pdf-status review";
      }
      if (notes.length) {
        text += ` No pudimos leer: ${notes.join(" · ")}`;
        status.className = "pdf-status review";
      }
      status.textContent = text;
    }
    renderPdfSources();
  }

  function renderPdfSources() {
    const box = $("#pdfSources");
    if (!box) return;
    const sources = state.pdfSources;
    if ($("#pdfManualFallback")) $("#pdfManualFallback").hidden = !sources.length || INPUT_KEYS.some(field => bioItem(field)?.value != null || bioItem(field)?.pending);
    box.hidden = !sources.length;
    if (!sources.length) { box.innerHTML = ""; renderPdfOriginal(); return; }
    box.innerHTML =
      `<h4 id="pdfSourcesTitle">${sources.length === 1 ? "Informe en esta revisión" : `${sources.length} informes en esta revisión`}</h4>` +
      `<ul aria-labelledby="pdfSourcesTitle">` + sources.map((source, index) => {
        const data = source.data || {};
        const documentData = data.document || {};
        const count = (data.fields || []).filter(field => field.original_value != null || field.reason === "conflicto_valores").length
          + (data.additional_fields || []).filter(field => field.original_value != null).length;
        const detail = documentData.text_layer === false && documentData.extraction_method!=='indra_ocr'
          ? "sin texto para leer"
          : `${documentData.extraction_method==='indra_ocr'?'Lectura de escaneo · ':''}${plural(count, "valor leído", "valores leídos")} · ${documentData.fecha_toma ? `toma ${localeDate(documentData.fecha_toma)}` : "sin fecha de toma"}`;
        return `<li><span class="pdf-source-name">${escapeHtml(source.name)}</span><small>${escapeHtml(detail)}</small>` +
          `<div class="pdf-source-actions">${sessionPdfs.has(source.id) ? `<button type="button" class="button button-quiet" data-view-pdf="${escapeHtml(source.id)}">Ver original<span class="sr-only"> ${escapeHtml(source.name)}</span></button>` : `<small>Selecciona de nuevo el PDF para ver el original.</small>`}` +
          `<button type="button" class="button button-quiet" data-remove-pdf="${index}">Quitar<span class="sr-only"> ${escapeHtml(source.name)}</span></button></div></li>`;
      }).join("") + `</ul>` +
      `<p class="tiny-note">Para sumar otro informe del mismo día de toma, selecciónalo arriba y pulsa «Leer mi informe». Lo que ya confirmaste se mantiene.</p>`;
    box.querySelectorAll("[data-remove-pdf]").forEach(button => button.addEventListener("click", () => {
      const [removed] = state.pdfSources.splice(Number(button.dataset.removePdf), 1);
      if (removed) releaseSessionPdfs(removed.id);
      applyPdfSources([]);intake?.removed();
      setText("#pdfSelection", removed ? `Quitamos ${removed.name} de la revisión.` : "");
      ($("#pdfSources [data-remove-pdf]") || $("#pdfFile"))?.focus();
    }));
    renderPdfOriginal();
  }

  function renderManualOriginalAccess() {
    let box = $("#manualOriginalAccess");
    if (!box && $("#ingestPanelManual")) {
      box = document.createElement("div"); box.id = "manualOriginalAccess";
      $("#ingestPanelManual").prepend(box);
    }
    if (!box) return;
    const original = state.pdfSources.find(source => sessionPdfs.has(source.id));
    box.innerHTML = state.ui.pdfManualMode && original ? `<p>El PDF no se pudo leer. Puedes consultarlo mientras escribes sus valores.</p>` +
      `<a class="button button-secondary" href="${sessionPdfs.get(original.id).url}" target="_blank" rel="noopener">Abrir el PDF original en otra pestaña</a>` : "";
  }

  function applyPdfExtraction(data) {
    state.ui.pdfManualMode = false;
    state.profile.id = null;
    state.profile.label = "PDF en revisión";
    setText("#activeProfileLabel", state.profile.label);
    assignBiomarkerValues({...(data.biomarkers || {}), ...(data.supplementary_biomarkers || {})}, "pdf", {
      confirmed: false,
      unitErrors: data.unit_errors || {},
      conflictedFields: data.conflicted_fields || [],
      unsupportedDetected: data.unsupported_detected || []
    });
    const fields = {};
    (data.fields || []).forEach(field => {
      if (!bioItem(field.key)) return;
      fields[field.key] = field;
      if (field.original_value != null) state.inputEvidence[field.key] = {printedValue: String(field.original_value), printedUnit: field.original_unit || "", page: field.page || null, conversion: field.conversion_applied ? {factor: field.conversion_applied.factor, source: field.conversion_applied.source} : null};
      const reference = labReferenceFromField(field);
      if (reference) state.labReferences[field.key] = reference;
      const pending = pendingFromField(field);
      if (pending) {
        const item = bioItem(field.key);
        item.value = pending.value;
        item.source = "pdf";
        item.confirmed = false;
        item.conflict = Boolean(pending.conflict);
        item.pending = pending.pending;
      } else if (field.status === "requiere_revision" && finite(field.original_number) != null) {
        // Unidad sin factor con fuente: el número impreso se muestra, pero no entra al cálculo hasta reingresarlo.
        bioItem(field.key).value = finite(field.original_number);
      }
    });
    state.extraction.fields = fields;
    state.extraction.questions = (data.questions || []).map(question => Object.assign({resolved: false}, question));
    state.extraction.additional = data.additional_fields || [];
    const documentData = data.document || {};
    state.pdfReview = {
      active: true,
      confirmed: false,
      birthDate: documentData.fecha_nacimiento || "",
      labDate: documentData.fecha_toma || "",
      sex: documentData.sex === "female" || documentData.sex === "male" ? documentData.sex : "",
      document: {
        fecha_toma_reason: documentData.fecha_toma_reason || null,
        fecha_toma_candidatas: documentData.fecha_toma_candidatas || [],
        fecha_nacimiento_reason: documentData.fecha_nacimiento_reason || null,
        fecha_nacimiento_candidatas: documentData.fecha_nacimiento_candidatas || [],
        age_reason: documentData.age_reason || null,
        edad_impresa: documentData.edad_impresa ?? null,
        sex_reason: documentData.sex_reason || null,
        text_layer: documentData.text_layer !== false,
        message: documentData.message || null
      }
    };
    renderEditors();
    renderCoverageLive();
    renderPdfDemographics();
    renderPdfQuestions();
    const status = $("#pdfStatus");
    if (status) {
      status.textContent = documentData.extraction_method==='indra_ocr'
        ? `${documentData.message} ${pdfStatusMessage(data)}${documentData.ocr_rows_omitted?' Algunas líneas no se pudieron leer con suficiente confianza. Revisa si faltan resultados.':''}`
        : documentData.text_layer === false && documentData.message
        ? documentData.message
        : pdfStatusMessage(data);
      status.className = pdfStatusClass(data);
    }
    const additional = $("#pdfUnsupported");
    if (additional) {
      const rows = (data.additional_fields || []).filter(field => field.original_number != null);
      additional.hidden = rows.length === 0;
      additional.innerHTML = rows.length
        ? `<details class="pdf-extra-results"><summary>Otros valores leídos (${rows.length})</summary><p>CHRONA todavía no analiza estos resultados. Puedes contrastar esta lectura con el informe original.</p><ul>` + rows.map(field =>
          `<li><span>${escapeHtml(PlatformData.contextualExtras[field.key]?.label || markerNames[field.key]?.display_es || field.label || "Otro resultado")}</span><strong>${escapeHtml(field.original_value)} ${escapeHtml(field.original_unit || "")}</strong>` +
          `${field.lab_reference?.texto ? `<small>Rango del laboratorio: ${escapeHtml(field.lab_reference.texto)}</small>` : ''}</li>`
        ).join("") + `</ul></details>`
        : "";
    }
  }

  function quantileLayout(anchors, value) {
    const values = PERCENTILE_KEYS.map(key => finite(anchors?.[key])).filter(item => item != null);
    if (values.length !== 7) return null;
    const minimum = values[0];
    const maximum = values[6];
    const span = Math.max(maximum - minimum, 1e-9);
    const positions = values.map(item => clamp((item - minimum) / span * 100, 0, 100));
    const marker = value == null ? null : clamp((Number(value) - minimum) / span * 100, 0, 100);
    return {
      minimum,
      maximum,
      positions,
      marker,
      quartileStart: positions[2],
      quartileEnd: positions[4]
    };
  }

  function empiricalPercentile(anchors, value) {
    const number = finite(value);
    if (number == null) return null;
    const points = PERCENTILE_KEYS.map((key, index) => ({
      value: finite(anchors?.[key]),
      percentile: PERCENTILE_VALUES[index]
    })).filter(point => point.value != null);
    if (points.length < 2) return null;
    if (number <= points[0].value) return points[0].percentile;
    if (number >= points[points.length - 1].value) return points[points.length - 1].percentile;
    for (let index = 1; index < points.length; index += 1) {
      const left = points[index - 1];
      const right = points[index];
      if (number <= right.value) {
        if (right.value === left.value) return (left.percentile + right.percentile) / 2;
        const ratio = (number - left.value) / (right.value - left.value);
        return left.percentile + ratio * (right.percentile - left.percentile);
      }
    }
    return null;
  }

  function quantileRibbon(row, compact) {
    const anchors = row?.percentile_anchors || row?.anchors;
    const layout = quantileLayout(anchors, row?.value);
    if (!layout) {
      return `<div class="quantile-ribbon dynamic-ribbon unavailable"><p>Referencia no disponible</p></div>`;
    }
    const stateClass = row.reference_status === "below" || row.reference_status === "above"
      ? "outside"
      : "inside";
    const ticks = layout.positions.map((position, index) =>
      `<i class="tick dynamic-tick ${index === 3 ? "median" : ""}" style="left:${position.toFixed(2)}%"></i>`
    ).join("");
    const labels = compact ? "" :
      `<div class="ribbon-labels dynamic-labels">${PERCENTILE_VALUES.map((value, index) =>
        `<span style="left:${layout.positions[index].toFixed(2)}%">P${String(value).replace(".", ",")}</span>`
      ).join("")}</div>`;
    return `<div class="quantile-ribbon dynamic-ribbon ${compact ? "compact" : ""}" ` +
      `role="img" aria-label="Distribución empírica con siete anclas cuantílicas">` +
      `<div class="ribbon-axis">` +
      `<span class="quartile-band" style="left:${layout.quartileStart.toFixed(2)}%;width:${(layout.quartileEnd-layout.quartileStart).toFixed(2)}%"></span>` +
      `${ticks}${layout.marker == null ? "" : `<b class="person-marker ${stateClass}" style="left:${layout.marker.toFixed(2)}%"></b>`}` +
      `</div>${labels}</div>`;
  }

  /* ------------------------------------------------------------------------
     Curva de distribución reutilizable (Paso 10, punto 4)

     Es el MISMO componente del panel de ejemplo de Inicio, portado a función
     para que cada biomarcador dibuje su propia curva. La geometría replica
     exactamente el cálculo documentado en DEMO52_STEP_2_CHANGE_REPORT.md §1.1:

       posición de cada ancla = (ancla − P2,5) / (P97,5 − P2,5)
       altura de la curva     = densidad empírica del tramo, Δpercentil/Δvalor,
                                dibujada en el punto medio del tramo y
                                normalizada al tramo más denso
       suavizado              = Catmull-Rom (tensión 1/6) a curvas de Bézier
       posición del marcador  = interpolación lineal del percentil entre las
                                posiciones de las dos anclas que lo rodean

     No se inventa ninguna ancla, umbral ni percentil: todo sale de
     `percentile_anchors` y de `age_sex_percentile`, que ya vienen del backend.
     ------------------------------------------------------------------------ */
  const CURVE_HEIGHT = 46;      // alto del viewBox, igual que el hero
  const CURVE_TOP = 6;          // margen superior; el pico llega hasta aquí
  const CURVE_FLOOR = 0.06;     // alto mínimo visible de un tramo (solo estético:
                                // evita que una cola muy plana se confunda con el eje)

  function catmullRomPath(points) {
    const round = value => value.toFixed(2);
    let path = `M ${round(points[0][0])} ${round(points[0][1])}`;
    for (let index = 0; index < points.length - 1; index += 1) {
      const previous = points[index - 1] || points[index];
      const start = points[index];
      const end = points[index + 1];
      const next = points[index + 2] || points[index + 1];
      const c1 = [start[0] + (end[0] - previous[0]) / 6, start[1] + (end[1] - previous[1]) / 6];
      const c2 = [end[0] - (next[0] - start[0]) / 6, end[1] - (next[1] - start[1]) / 6];
      path += ` C ${round(c1[0])} ${round(c1[1])}, ${round(c2[0])} ${round(c2[1])}, ${round(end[0])} ${round(end[1])}`;
    }
    return path;
  }

  /** Percentil → posición horizontal sobre el eje de valor de las 7 anclas. */
  function percentilePosition(positions, percentile) {
    if (percentile == null) return null;
    if (percentile <= PERCENTILE_VALUES[0]) return positions[0];
    if (percentile >= PERCENTILE_VALUES[6]) return positions[6];
    for (let index = 1; index < PERCENTILE_VALUES.length; index += 1) {
      if (percentile <= PERCENTILE_VALUES[index]) {
        const low = PERCENTILE_VALUES[index - 1];
        const high = PERCENTILE_VALUES[index];
        const ratio = high === low ? 0 : (percentile - low) / (high - low);
        return positions[index - 1] + ratio * (positions[index] - positions[index - 1]);
      }
    }
    return positions[6];
  }

  function distributionGeometry(anchors, percentile) {
    const values = PERCENTILE_KEYS.map(key => finite(anchors?.[key]));
    if (values.some(value => value == null)) return null;
    const span = values[6] - values[0];
    if (!(span > 0)) return null;
    const positions = values.map(value => (value - values[0]) / span * 100);

    const densities = [];
    for (let index = 0; index < 6; index += 1) {
      const deltaValue = values[index + 1] - values[index];
      const deltaPercentile = PERCENTILE_VALUES[index + 1] - PERCENTILE_VALUES[index];
      if (!(deltaValue > 0)) return null;
      densities.push({
        x: (positions[index] + positions[index + 1]) / 2,
        density: deltaPercentile / deltaValue
      });
    }
    const peak = Math.max(...densities.map(item => item.density));
    const plot = CURVE_HEIGHT - CURVE_TOP;
    const points = [[0, CURVE_HEIGHT]]
      .concat(densities.map(item =>
        [item.x, CURVE_HEIGHT - Math.max(item.density / peak, CURVE_FLOOR) * plot]))
      .concat([[100, CURVE_HEIGHT]]);

    return {
      positions,
      path: catmullRomPath(points),
      marker: percentilePosition(positions, percentile)
    };
  }

  /**
   * Banda «según tu laboratorio» sobre el MISMO eje de valor de la curva poblacional (P2,5 → 0 %, P97,5 → 100 %).
   * Es otra capa con otra leyenda: nunca se fusiona con la referencia ENS/NHANES ni entra a ningún cálculo.
   * Solo se dibuja si el rango impreso tiene límites numéricos en la unidad canónica (convertidos con el mismo
   * factor que el valor); si no, se muestra solo el texto impreso.
   */
  function labBandGeometry(field, anchors) {
    const reference = state.labReferences?.[field];
    if (!reference) return null;
    const low = finite(anchors?.p2_5);
    const high = finite(anchors?.p97_5);
    const caption = reference.texto ? `Según tu laboratorio: ${reference.texto}` +
      (reference.converted && reference.originalUnit ? ` ${reference.originalUnit}` : "") : null;
    const flag = reference.flag ? ` · bandera ${reference.flag}` : "";
    if (low == null || high == null || !(high > low) || (reference.min == null && reference.max == null)) {
      return caption ? {drawn: false, caption: caption + flag} : null;
    }
    const toX = value => (value - low) / (high - low) * 100;
    const startRaw = reference.min == null ? -Infinity : toX(reference.min);
    const endRaw = reference.max == null ? Infinity : toX(reference.max);
    const start = clamp(startRaw, 0, 100);
    const end = clamp(endRaw, 0, 100);
    return {
      drawn: end > start,
      left: start,
      width: Math.max(end - start, 0),
      openLeft: startRaw < 0,
      openRight: endRaw > 100,
      caption: (caption || "Según tu laboratorio") + flag
    };
  }

  function labBandHtml(field, anchors, compact) {
    const band = labBandGeometry(field, anchors);
    if (!band) return {inside: "", below: ""};
    const inside = band.drawn
      ? `<span class="lab-band${band.openLeft ? " is-open-left" : ""}${band.openRight ? " is-open-right" : ""}" ` +
        `style="left:${band.left.toFixed(2)}%;width:${band.width.toFixed(2)}%"></span>`
      : "";
    const below = `<p class="lab-band-caption${compact ? " is-compact" : ""}"><i aria-hidden="true"></i>` +
      `${escapeHtml(band.caption)}${band.drawn ? "" : " (sin límites numéricos en la unidad de Chrona: no se dibuja)"}</p>`;
    return {inside, below};
  }

  /**
   * Curva de un biomarcador, con el mismo lenguaje visual del hero de Inicio.
   * `compact` es la variante de tarjeta (más baja, eje reducido a 3 rótulos).
   */
  function distributionCurve(row, compact) {
    const anchors = row?.percentile_anchors || row?.anchors;
    const geometry = distributionGeometry(anchors, finite(row?.age_sex_percentile));
    if (!geometry) {
      return `<div class="distribution-curve is-unavailable"><p>Referencia no disponible</p></div>`;
    }
    const level = biomarkerLevel(row);
    const variables = geometry.positions
      .map((position, index) => `--a${index + 1}:${position.toFixed(2)}%`)
      .join(";") + `;--mark:${(geometry.marker ?? geometry.positions[3]).toFixed(2)}%`;
    const label = row.percentile_label || "—";
    const edge = geometry.marker == null ? ""
      : (geometry.marker < 12 ? " is-edge-low" : (geometry.marker > 88 ? " is-edge-high" : ""));
    const marker = geometry.marker == null ? "" :
      `<b class="curve-marker ${level.key}${edge}"><span>${escapeHtml(label)}</span></b>`;
    // Keep true positions but omit colliding axis labels. All seven anchors
    // remain plotted and are available in the reference table.
    const axisLabels = [0, 6];
    for (const index of [3, 2, 4, 1, 5]) {
      if (axisLabels.every(other => Math.abs(geometry.positions[index] - geometry.positions[other]) >= 14)) axisLabels.push(index);
    }
    const axis = compact
      ? `<div class="curve-axis is-compact" aria-hidden="true">` +
        `<span class="a1">P2,5</span><span class="a4">P50</span><span class="a7">P97,5</span></div>`
      : `<div class="curve-axis" aria-hidden="true">` +
        PERCENTILE_VALUES.map((value, index) =>
          `<span class="a${index + 1}${axisLabels.includes(index) ? "" : " is-crowded"}">P${String(value).replace(".", ",")}</span>`).join("") +
        `</div>`;
    const lab = labBandHtml(row.field, anchors, compact);
    return `<div class="distribution-curve ${compact ? "is-compact" : ""} ${level.key}" style="${variables}" ` +
      `aria-hidden="true">` +
      `<div class="curve-plot">` + lab.inside +
      `<svg class="curve-svg" viewBox="0 0 100 ${CURVE_HEIGHT}" preserveAspectRatio="none" focusable="false">` +
      `<path class="curve-fill" fill="url(#distCurveArea)" d="${geometry.path} L 100 ${CURVE_HEIGHT} L 0 ${CURVE_HEIGHT} Z"/>` +
      `<path class="curve-stroke" fill="none" stroke="url(#distCurveLine)" stroke-width="2.2" ` +
      `stroke-linecap="round" vector-effect="non-scaling-stroke" d="${geometry.path}"/>` +
      `</svg>` +
      `<span class="curve-band"></span>` +
      geometry.positions.map((position, index) =>
        `<i class="curve-anchor a${index + 1} ${index === 3 ? "is-median" : ""}"></i>`).join("") +
      marker +
      `</div>${axis}` +
      (lab.below ? lab.below + (compact ? "" : `<p class="curve-legend"><span class="legend-pop"></span>Banda P25–P75 y curva: ` +
        `población de referencia (ENS/NHANES) para tu edad y sexo · <span class="legend-lab"></span>rango impreso por tu ` +
        `laboratorio. Son referencias distintas y no se combinan.</p>`) : "") +
      `</div>`;
  }

  function allBiomarkerRows() {
    const measured = new Map((state.derived?.biomarkers || []).map(row => [row.field, row]));
    return BIOMARKER_KEYS.map(field => measured.get(field) || {
      field,
      value: state.biomarkers[field]?.confirmed ? state.biomarkers[field].value : null,
      unit: BIOMARKERS[field].unit,
      range_available: false,
      reference_status: "unavailable",
      percentile_label: null,
      percentile_anchors: null,
      range_note: "Sin valor confirmado."
    });
  }

  /**
   * Filas del subgrupo provisional (Tiroides y micronutrientes). Van aparte de
   * allBiomarkerRows() para que Sistemas, Consulta, la constelación y el
   * historial sigan trabajando solo con los 31 biomarcadores del comparador.
   */
  function supplementaryRows() {
    const measured = new Map((state.derived?.biomarkers || []).map(row => [row.field, row]));
    return SUPPLEMENTARY_KEYS.map(field => measured.get(field) || {
      field,
      value: state.supplementary?.[field]?.confirmed ? state.supplementary[field].value : null,
      unit: SUPPLEMENTARY[field].unit,
      range_available: false,
      reference_status: "unavailable",
      percentile_label: null,
      percentile_anchors: null,
      panel_group: SUPPLEMENTARY[field].panelGroup,
      range_note: "Sin valor confirmado."
    });
  }

  /**
   * Criterio dentro/fuera de banda de referencia. Lo usan Sistemas y Consulta,
   * que NO cambian de criterio en el Paso 10.
   */
  function statePresentation(row) {
    // Mismo criterio dentro/fuera de la banda; el rótulo visible es el mismo de la vista Resultados.
    const level = biomarkerLevel(row);
    if (level.key === "missing") return {key: "missing", label: level.label, level};
    return {key: level.key === "outrange" ? "outside" : "inside", label: level.label, level};
  }

  /* ------------------------------------------------------------------------
     Clasificación de 3 niveles · SOLO vista Biomarcadores (Paso 10, punto 3)

     No hay ningún umbral nuevo: los tres tramos se recortan sobre las mismas
     7 anclas cuantílicas empíricas que ya venían del backend, y sobre el
     percentil que el backend ya calculó en `age_sex_percentile`.

       50 % central            P25 ≤ valor ≤ P75
       Fuera del 50 % central  fuera de P25–P75, pero dentro de P2,5–P97,5
       Fuera de Rango      fuera de P2,5–P97,5

     Como la interpolación de percentiles es monótona, "percentil entre 25 y
     75" y "valor entre P25 y P75" son exactamente la misma condición; y
     `reference_status` = below/above es, por definición del backend, "fuera de
     P2,5–P97,5". Por eso esto es una reclasificación, no un cálculo nuevo.

     Sistemas y Consulta siguen con statePresentation().

     Las etiquetas visibles describen la posición en la distribución
     poblacional y nunca dicen "óptimo": percentil poblacional ≠ óptimo
     (ESPEC, reglas). Los objetivos clínicos son solo los optimal_target
     documentados del backend. Las claves internas (optimal/suboptimal) y las
     clases CSS se conservan por compatibilidad.
     ------------------------------------------------------------------------ */
  const OPTIMAL_LOW = 25;
  const OPTIMAL_HIGH = 75;

  const LEVEL_MISSING = {key: "missing", label: "Sin dato", rank: 3, direction: null};

  function biomarkerLevel(row) {
    if (!row || row.value == null) return LEVEL_MISSING;
    if (!row.range_available) return {...LEVEL_MISSING, label: "Sin referencia"};
    if (row.reference_status === "below" || row.reference_status === "above") {
      return {key: "outrange", label: row.reference_status === "below" ? "Por debajo de los límites del grupo" : "Por encima de los límites del grupo", rank: 0, direction: row.reference_status};
    }
    const percentile = finite(row.age_sex_percentile);
    if (percentile == null) return {...LEVEL_MISSING, label: "Sin percentil"};
    if (percentile >= OPTIMAL_LOW && percentile <= OPTIMAL_HIGH) {
      return {key: "optimal", label: "En la mitad central del grupo", rank: 2, direction: null};
    }
    return {
      key: "suboptimal",
      label: percentile < OPTIMAL_LOW ? "Por debajo de la mitad central" : "Por encima de la mitad central",
      rank: 1,
      direction: percentile < OPTIMAL_LOW ? "below" : "above"
    };
  }

  /** Rótulo de posición con flecha de dirección: nunca depende solo del color. */
  function levelChipHtml(level) {
    const arrow = level.direction === "above" ? "↑" : level.direction === "below" ? "↓" : "";
    return `<span class="reference-chip ${level.key}">${arrow ? `<span aria-hidden="true">${arrow}</span>` : ""}${escapeHtml(level.label)}</span>`;
  }

  /** Rango y marca impresos por el laboratorio, tal como se leyeron del informe. */
  function labReferenceLineHtml(field) {
    const reference = state.labReferences?.[field];
    if (!reference || (!reference.texto && !reference.flag)) return "";
    const flag = reference.flag ? (LAB_FLAG_TEXT[reference.flag] || `marca del laboratorio: ${reference.flag}`) : "";
    // Rango tal como se imprimió, con la unidad impresa si el texto no la trae.
    const text = String(reference.texto || "");
    const unit = String(reference.originalUnit || reference.unit || "");
    const range = text ? `${text}${unit && !text.toLowerCase().includes(unit.toLowerCase()) ? ` ${displayUnit(unit)}` : ""}` : "sin rango impreso";
    return `<p class="lab-reference-line"><b>Tu laboratorio:</b> ${escapeHtml(range)}` +
      `${flag ? ` · <strong>${escapeHtml(flag)}</strong>` : ""}</p>`;
  }

  /** Frase que sitúa el nivel respecto del ancla concreta que se cruzó. */
  function levelBoundarySentence(level) {
    if (level.key === "optimal") {
      return "Queda dentro del 50 % central de la referencia de tu edad y sexo (entre P25 y P75).";
    }
    if (level.key === "suboptimal") {
      return level.direction === "below"
        ? "Queda por debajo de P25, todavía dentro de la banda de referencia (P2,5–P97,5)."
        : "Queda por encima de P75, todavía dentro de la banda de referencia (P2,5–P97,5).";
    }
    if (level.key === "outrange") {
      return level.direction === "below"
        ? "Queda por debajo de P2,5, el ancla más baja de la referencia de tu edad y sexo."
        : "Queda por encima de P97,5, el ancla más alta de la referencia de tu edad y sexo.";
    }
    return "";
  }

  function contextForField(field) {
    return PlatformData.helpers.contextAnnotations(state.profile.contextFlags)
      .filter(annotation => annotation.affectedBiomarkers.includes(field));
  }

  /**
   * Distancia a la mediana poblacional. Es exactamente la misma fórmula que ya
   * usa el backend en system_scores() para puntuar cada sistema:
   *   percentile_distance_from_p50 = abs(age_sex_percentile - 50)
   * No se define aquí ninguna métrica nueva de "qué tan alterado" está un valor.
   */
  function distanceFromMedian(row) {
    const percentile = finite(row?.age_sex_percentile);
    if (percentile == null || !row.range_available) return null;
    return Math.abs(percentile - 50);
  }

  /**
   * Orden de "más alterado". Desde el Paso 10 la categoría es el nivel de 3
   * tramos de esta vista, tal como pide el punto 3 del prompt:
   *   0. Fuera de Rango    (fuera de P2,5–P97,5)
   *   1. Fuera del 50 % central  (fuera de P25–P75)
   *   2. 50 % central (P25–P75)
   * Dentro de cada nivel, por distancia a P50 descendente — igual que antes;
   * los empates se resuelven por el orden canónico de los 31 biomarcadores.
   */
  function alterationRank(row) {
    return [biomarkerLevel(row).rank, -(distanceFromMedian(row) ?? -1), BIOMARKER_KEYS.indexOf(row.field)];
  }

  function constellationRows() {
    if (!state.derived) return [];
    return allBiomarkerRows()
      .filter(row => row.range_available && distanceFromMedian(row) != null)
      .sort((a, b) => {
        const ra = alterationRank(a);
        const rb = alterationRank(b);
        for (let index = 0; index < ra.length; index += 1) {
          if (ra[index] !== rb[index]) return ra[index] - rb[index];
        }
        return 0;
      })
      .slice(0, CONSTELLATION_SIZE);
  }

  function renderConstellation() {
    const section = $("#biomarkerConstellation");
    if (!section) return;
    const rows = constellationRows();
    section.hidden = !rows.length;
    section.innerHTML = rows.length ? `<details class="priority-disclosure"><summary>${rows.length} resultados ordenados por su diferencia con el centro del grupo</summary><header class="constellation-head"><h2>Más alejados del centro del grupo</h2><p>Ordenados por su distancia al centro del grupo (P50). El orden no indica urgencia ni gravedad.</p></header>` +
      `<ol class="priority-list">${rows.map(row => `<li><button type="button" data-detail-field="${escapeHtml(row.field)}"><strong>${escapeHtml(BIOMARKERS[row.field]?.label || row.field)}</strong><span>${escapeHtml(percentileLabel(row))} ${icon("arrow-right")}</span></button></li>`).join("")}</ol></details>` : "";
  }

  function systemGlyph(systemId) {
    const paths = {
      metabolic: '<path d="M12 3.2 6.4 12a6.2 6.2 0 1 0 11.2 0Z"/>',
      immune_inflammatory: '<path d="M12 20.4S4.6 16 4.6 9.9a3.7 3.7 0 0 1 7.4-1.2 3.7 3.7 0 0 1 7.4 1.2c0 6.1-7.4 10.5-7.4 10.5Z"/>',
      hematological: '<path d="M12 3.1c3.4 3.7 5.6 6.5 5.6 9.3a5.6 5.6 0 1 1-11.2 0c0-2.8 2.2-5.6 5.6-9.3Z"/>',
      renal: '<path d="M9 4.2c2.6 0 4 2 4 4.6S11.4 20 9 20a4.6 4.6 0 0 1 0-9.2"/><path d="M15 4.2c-2.6 0-4 2-4 4.6"/>',
      hepatic: '<path d="M4.4 8.6h11.2a4 4 0 0 1 0 8H9.2a4.8 4.8 0 0 1-4.8-4.8Z"/><path d="M9.4 8.6v8"/>',
      cardiometabolic: '<path d="M2.9 12.6h4l2.3-6.2 4 12.4 2.2-6.2h5.7"/>'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + (paths[systemId] || paths.metabolic) + '</svg>';
  }

  /**
   * Traduce el percentil a una frase en lenguaje llano usando la edad y el sexo
   * REALES del perfil activo. Esto es cálculo, no interpretación clínica nueva,
   * por eso no se marca needs_clinical_review.
   */
  function percentileSentence(row) {
    const percentile = finite(row?.age_sex_percentile);
    const group = row?.reference_group;
    if (percentile == null || !group) return null;
    const people = group.sex === "female" ? "mujeres" : "hombres";
    const band = String(group.age_band || "").replace(/[–—-]/, " a ");
    const source = row.reference_provenance?.source;
    const cohort = `${people} de ${band} años${source ? ` (${source})` : ""}`;
    const label = row.percentile_label || `P${Math.round(percentile)}`;
    if (row.percentile_censored) {
      const direction = row.reference_status === "below" ? "más bajos" : "más altos";
      return `Tu valor está entre los ${direction} del grupo de comparación: ${cohort}. ` +
        `Está fuera de los límites medidos; no podemos precisar más su posición.`;
    }
    const rounded = Math.round(percentile);
    return `De cada 100 personas del grupo de comparación, aproximadamente ${rounded} tienen un valor menor que el tuyo. ` +
      `El grupo está formado por ${cohort}. Esto se llama percentil (${label}); no es una nota de salud.`;
  }

  function relatedChips(education, field) {
    const related = (education?.related || []).filter(key => key !== field && BIOMARKERS[key]);
    if (!related.length) return "";
    return `<div class="related-chips">` + related.map(key =>
      `<button type="button" data-detail-field="${key}">${escapeHtml(BIOMARKERS[key].label)}</button>`
    ).join("") + `</div>`;
  }

  /* ------------------------------------------------------------------------
     Procedencia de la referencia (Fase 3)

     Junto a cada biomarcador se muestra de dónde sale la banda usada. Hay tres
     estados, y todos los valores (país, fuente, sexo, banda etaria, n) salen
     del JSON: de `reference_provenance` que devuelve el backend para la banda
     realmente usada o, si aún no hay valor, de las bandas de
     /api/reference-data con la misma regla de selección del backend.

       ens                          Referencia: Chile · ENS 2016-2017 · mujeres 45–64 · n = 412
       nhanes_no_chilean_reference  Referencia: EE.UU. · NHANES 2005-2018 — aún sin referencia chilena
       ens_no_nhanes_equivalent     Referencia: Chile · ENS 2016-2017 · sin equivalente NHANES
     ------------------------------------------------------------------------ */
  const ENS_SOURCE = "ENS 2016-2017";
  const SEX_PLURAL = {female: "mujeres", male: "hombres"};

  function referenceSpec(field) {
    return state.referenceData?.biomarkers?.[field] ||
      state.referenceData?.supplementary_biomarkers?.[field] || null;
  }

  function provenanceFromBand(spec, band) {
    if (!spec || !band) return null;
    const isEns = band.source === ENS_SOURCE;
    const nhanesEquivalent = spec.nhanes_equivalent !== false;
    return {
      state: isEns ? (nhanesEquivalent ? "ens" : "ens_no_nhanes_equivalent") : "nhanes_no_chilean_reference",
      source: band.source,
      country: state.referenceData?.metadata?.reference_sources?.[band.source]?.country || null,
      sex: band.sex,
      age_band: band.age_band,
      age_min: band.age_min,
      age_max: band.age_max,
      n: band.n,
      weighted: Boolean(band.weighted),
      nhanes_equivalent: nhanesEquivalent,
      population_note: band.population_note || null
    };
  }

  /** Procedencia de la banda usada (backend) o de la que se usaría (misma regla). */
  function rowProvenance(row) {
    if (!row) return null;
    if (row.reference_provenance) return row.reference_provenance;
    // Fila evaluada por el backend sin banda (edad o sexo no medidos, unidad
    // no confirmada): no se inventa una procedencia.
    if (Object.prototype.hasOwnProperty.call(row, "age_sex_percentile")) return null;
    const sex = state.derived?.sex || state.profile.sex;
    const age = finite(state.derived?.age ?? state.profile.ageYears);
    if (age == null) return null;
    return provenanceFromBand(referenceSpec(row.field), referenceBand(row.field, sex, age));
  }

  function provenanceText(provenance) {
    if (!provenance) return null;
    const head = `Referencia: ${provenance.country} · ${provenance.source}`;
    if (provenance.state === "ens") {
      return `${head} · ${SEX_PLURAL[provenance.sex]} ${provenance.age_band} · n = ${provenance.n}`;
    }
    if (provenance.state === "ens_no_nhanes_equivalent") return `${head} · sin equivalente NHANES`;
    return `${head} — aún sin referencia chilena`;
  }

  /** Banda, n y ponderación cuando el texto principal no los muestra. */
  function provenanceDetail(provenance) {
    if (!provenance) return "";
    const parts = [];
    if (provenance.state !== "ens") {
      parts.push(`Banda usada: ${SEX_PLURAL[provenance.sex]} ${provenance.age_band} · n = ${provenance.n}`);
    }
    parts.push(provenance.weighted
      ? "Percentiles ponderados por los factores de expansión de la encuesta"
      : "Percentiles de la muestra analítica, sin ponderar");
    if (provenance.population_note) parts.push(provenance.population_note);
    return parts.join(" · ");
  }

  function provenanceHtml(row, compact) {
    const provenance = rowProvenance(row);
    if (!provenance) {
      const note = row?.range_note && row.range_note !== "Sin valor confirmado." ? row.range_note
        : (bioSpec(row?.field)?.referenceAvailability?.note || "");
      return `<p class="reference-provenance is-unavailable" data-provenance="unavailable">` +
        `Referencia: sin banda para esta edad y sexo${note ? ` · ${escapeHtml(note)}` : ""}</p>`;
    }
    const detail = compact ? "" : provenanceDetail(provenance);
    return `<p class="reference-provenance is-${escapeHtml(provenance.state)}" data-provenance="${escapeHtml(provenance.state)}" ` +
      `data-provenance-source="${escapeHtml(provenance.source)}">${escapeHtml(provenanceText(provenance))}` +
      `${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</p>`;
  }

  function derivedRow(field) {
    return (state.derived?.biomarkers || []).find(row => row.field === field) || null;
  }

  /** Percentil contra la banda usada, p. ej. "P50 · referencia ENS" (rótulo del backend). */
  function percentileLabel(row, fallback) {
    return row?.percentile_reference_label || row?.percentile_label || fallback || "Sin percentil";
  }

  function biomarkerDetailHtml(field) {
    const row = allBiomarkerRows().concat(supplementaryRows()).find(item => item.field === field);
    if (!row) return "";
    const spec = bioSpec(field);
    const group = spec.panelGroup ? PANEL_GROUPS[spec.panelGroup] : null;
    const education = EDUCATION[field];
    const level = biomarkerLevel(row);
    const contexts = contextForField(field);
    const sentence = percentileSentence(row);

    const section = (title, body, extraClass) =>
      `<section class="detail-section ${extraClass || ""}"><h3>${escapeHtml(title)}</h3>${body}</section>`;

    const boundary = levelBoundarySentence(level);
    const reference = state.labReferences?.[field];
    const evidence = state.inputEvidence?.[field] || {};
    const comparison = state.ui.comparisonView || "both";
    const printedValue = state.inputEvidence?.[field]?.printedValue || "";
    const limitedValue = /^\s*[<>≤≥]/.test(printedValue);
    const resultUnit = limitedValue ? state.inputEvidence[field].printedUnit || row.unit || spec.unit : row.unit || spec.unit;
    const laboratoryPlot = limitedValue ? "" : Plots.laboratoryPlot(row, reference, fmtSmart);
    const populationPlot = limitedValue ? "" : Plots.populationPlot(row, fmtSmart);
    const provenance = rowProvenance(row);
    const source = provenance ? `<div class="comparison-source"><strong>${escapeHtml(provenance.source || "")}${provenance.country ? ` · ${escapeHtml(provenance.country)}` : ""}</strong><span>${escapeHtml(SEX_PLURAL[provenance.sex] || "Personas")} de ${escapeHtml(provenance.age_band || "edad comparable")} años</span></div>` : "";
    const anchors = row.percentile_anchors || row.anchors;
    const populationDetails = `<details class="reference-details"><summary>Fuente y datos de la comparación poblacional</summary>${provenanceHtml(row, false)}${!limitedValue?`<p>${escapeHtml(percentileLabel(row))}</p>${boundary ? `<p>${escapeHtml(boundary)}</p>` : ''}`:''}` +
      (anchors ? Evidence.table('Referencias del grupo',['Percentil',`Valor (${displayUnit(row.unit || spec.unit)})`],PERCENTILE_KEYS.map((key,index)=>[`P${PERCENTILE_VALUES[index]}`,fmtSmart(anchors[key])])) : '') + `</details>`;
    const laboratoryDetails = `<details class="laboratory-source-details"><summary>Datos del informe del laboratorio</summary><dl>` +
      `<div><dt>Laboratorio</dt><dd>${escapeHtml(evidence.laboratory || 'No registrado')}</dd></div><div><dt>Fecha de toma</dt><dd>${escapeHtml(Reading.collectionDateLabel(state.profile.labDate))}</dd></div>` +
      (evidence.printedValue ? `<div><dt>Valor leído en el informe</dt><dd>${escapeHtml(String(evidence.printedValue))} ${escapeHtml(displayUnit(evidence.printedUnit || ''))}</dd></div>` : '') +
      (evidence.method ? `<div><dt>Método informado</dt><dd>${escapeHtml(evidence.method)}</dd></div>` : '') +
      (evidence.conversion ? `<div><dt>Conversión de unidad aplicada</dt><dd>Se multiplicó el valor por ${escapeHtml(fmtSmart(evidence.conversion.factor))} para expresarlo en ${escapeHtml(displayUnit(row.unit || spec.unit))}.</dd></div>` : '') + `</dl></details>`;
    const examplePdf = exampleCase?.entries.find(entry=>entry.id===state.ui.analysisId)?.examplePdf;
    const switchButton = (key, label) => `<button type="button" data-comparison-view="${key}" aria-pressed="${comparison===key}" aria-controls="${key==="both"?"result-comparison-laboratory result-comparison-population":"result-comparison-"+key}">${label}</button>`;
    const readingHeading = row.value==null ? "" : `<div class="result-identity"><p class="result-lead"><strong>${escapeHtml(limitedValue ? printedValue : fmtSmart(row.value))} <small>${escapeHtml(displayUnit(resultUnit))}</small></strong></p>` +
      (state.profile.labDate ? `<p class="result-collection-date">${escapeHtml(Reading.collectionDateLabel(state.profile.labDate))}</p>` : "") + `</div>`;
    const yourResult = row.value == null
      ? `<p>Aún no has confirmado este resultado. Comprueba su valor en tu informe.</p>` + provenanceHtml(row,false)
      : `<div class="comparison-switch" role="group" aria-label="Comparación del resultado">${switchButton("both","Ambas")}${switchButton("laboratory","Laboratorio")}${switchButton("population","Población")}</div>` +
        `<section class="comparison-panel-body" id="result-comparison-laboratory" aria-label="Rango del laboratorio"${comparison==="population"?" hidden":""}><h4 class="desk-section">Referencia del laboratorio</h4>` +
        (reference ? labReferenceLineHtml(field) + laboratoryPlot +
          (!laboratoryPlot ? `<p class="comparison-unavailable">${limitedValue ? "El informe expresa un límite, no un valor exacto para situar en el gráfico." : "Conservamos la referencia del informe. No hay límites numéricos comparables para dibujarla."}</p>` : "") +
          (reference.converted ? `<p class="tiny-note">El gráfico usa ${escapeHtml(displayUnit(row.unit || spec.unit))}. Se conserva arriba el rango con su unidad original.</p>` : "")
          : `<p class="comparison-unavailable">Este resultado no tiene un rango del laboratorio disponible. Puedes consultarlo en el informe original.</p>`) +
        laboratoryDetails +
        `</section><section class="comparison-panel-body" id="result-comparison-population" aria-label="Referencia poblacional"${comparison==="laboratory"?" hidden":""}><h4 class="desk-section">Comparación con la población</h4>` +
        source + populationPlot +
        (sentence && !limitedValue ? levelChipHtml(level) + `<p class="population-sentence">${escapeHtml(sentence)}</p><p class="result-interpretation-note">El centro del grupo no es una meta que tengas que alcanzar.</p>`
          : limitedValue ? ""
          : `<p class="comparison-unavailable">Tenemos tu valor, pero no un grupo de comparación aplicable a este resultado, edad y sexo.</p>`) +
        (limitedValue ? `<p class="comparison-unavailable">El valor está expresado como un límite; no lo representamos como una medición exacta.</p>` : "") +
        populationDetails + (desk?.detail(field,row)||"") + `</section>`;

    // Cuatro secciones desde el Paso 10: se eliminó "Qué NO significa", que
    // repetía el aviso ya presente al inicio de la vista y en la nota persistente.
    return `<button class="button button-quiet detail-back" type="button" data-return-results>Volver a la lista</button><div class="detail-heading"><div>` +
      `<span class="micro-label">${escapeHtml(systemLabel(spec.primarySystem))}</span><h2 tabindex="-1">${escapeHtml(spec.label)}</h2>${markerFullNameHtml(field)}</div>` +
      readingHeading + `</div>` +
      (education?.whatIs ? `<p class="desk-about">${escapeHtml(education.whatIs)}</p>` : "") +
      (desk && row.value != null ? desk.mini(field) : "") +
      (session && row.value != null ? session.actions(field) : "") +
      section("Tu resultado", yourResult, "is-result") +
      (group ? `<p class="panel-group-note">${escapeHtml(group.label)} · subgrupo provisional. ${escapeHtml(group.note)}</p>` : "") +
      (row.value != null ? `<a class="detail-history-link" href="#trayectoria" data-history-result="${escapeHtml(field)}">Ver evolución de este resultado ${icon("arrow-right")}</a>` : "") +
      (originalLinkHtml(field) || (examplePdf?`<a class="text-action detail-original-link" href="${escapeHtml(examplePdf)}" target="_blank" rel="noopener">Ver informe original<span class="sr-only">, en otra pestaña</span></a>`:'')) +
      (education
        ? `<details class="education-disclosure"><summary>¿Qué es y para qué se mide?</summary>` + section("Qué es", `<p>${escapeHtml(education.whatIs)}</p>`, "is-education") +
          section("Por qué importa", `<p>${escapeHtml(education.whyMatters)}</p>`, "is-education") +
          section("Cómo se conecta", `<p>${escapeHtml(education.connects)}</p>${relatedChips(education, field)}`, "is-education") + `</details>`
        : "") +
      `${spec.markedSexDifference ? `<p class="gender-badge">Distribución diferenciada por sexo</p>` : ""}` +
      `${contexts.length ? `<div class="context-annotations"><strong>Contexto anotado</strong>` +
        contexts.map(item => `<p><b>${escapeHtml(item.label)}:</b> ${escapeHtml(item.summary)}</p>`).join("") + `</div>` : ""}` +
      (education?.clinicalTextPending
        ? `<p class="review-flag">${escapeHtml(PlatformData.clinicalTextPending)} </p>`
        : education ? `<p class="review-flag">Esta explicación todavía no ha sido revisada por profesionales de la salud.</p>` : "");
  }

  /** Abre el detalle por decisión de la persona; en móvil el detalle solo aparece entonces. */
  function openBiomarkerDetail(field) {
    renderBiomarkerDetail(field);
    const detail = $("#biomarkerDetail");
    if (!detail) return;
    detail.dataset.userSelected = "true";
    detail.focus();
    detail.scrollIntoView({block: "start", behavior: "instant"});
  }

  function resultNavigation(fields, selected) {
    const ordered=[...new Set(Array.isArray(fields)?fields:[])];
    const index=ordered.indexOf(selected);
    return index<0?null:{position:index+1,total:ordered.length,previous:ordered[index-1]||null,next:ordered[index+1]||null};
  }

  function renderBiomarkerDetail(field) {
    const container = $("#biomarkerDetail");
    const html = biomarkerDetailHtml(field);
    if (!html || !container) return;
    const changed = container.dataset.hasDetail && state.ui.selectedBiomarker !== field;
    state.ui.selectedBiomarker = field;
    const fields = $$('#biomarkerCards [data-biomarker-card]').map(card=>card.dataset.biomarkerCard);
    const navigation = resultNavigation(fields,field);
    const navigationButton = (direction,target,label)=>`<button type="button" class="button button-quiet" data-result-direction="${direction}"${target?` aria-label="${label}: ${escapeHtml(bioSpec(target).label)}"`:' disabled'}>${label}</button>`;
    const navigator = navigation && navigation.total>1 ? `<nav class="result-detail-navigation" aria-label="Recorrer los resultados de esta lista">${navigationButton('previous',navigation.previous,'Anterior')}<span>${navigation.position} de ${navigation.total}</span>${navigationButton('next',navigation.next,'Siguiente')}</nav>` : '';
    container.dataset.hasDetail = "true";
    container.innerHTML = html;
    desk?.rendered(field);
    container.querySelector('[data-return-results]').insertAdjacentHTML('afterend',navigator);
    container.querySelectorAll('[data-result-direction]').forEach(button=>button.addEventListener('click',()=>{
      const direction=button.dataset.resultDirection;
      const target=navigation[direction];
      if(!target)return;
      container.dataset.userSelected='true';
      renderBiomarkerDetail(target);
      const control=container.querySelector(`[data-result-direction="${direction}"]:not(:disabled)`);
      (control || container.querySelector('.detail-heading h2')).focus({preventScroll:true});
      container.scrollIntoView({block:'start',behavior:'instant'});
      const next=resultNavigation(fields,target);
      setText('#resultReadingStatus',`${bioSpec(target).label}. Resultado ${next.position} de ${next.total} en esta lista.`);
    }));

    container.querySelectorAll('[data-comparison-view]').forEach(button => button.addEventListener('click', () => {
      state.ui.comparisonView = button.dataset.comparisonView;
      container.querySelectorAll('[data-comparison-view]').forEach(control => control.setAttribute('aria-pressed', String(control===button)));
      container.querySelectorAll('.comparison-panel-body').forEach(panel => { panel.hidden = state.ui.comparisonView!=="both" && panel.id !== 'result-comparison-' + state.ui.comparisonView; });
    }));
    container.querySelector('[data-history-result]')?.addEventListener('click', () => {
      state.ui.selectedHistoryBiomarker = field;
      if ($("#historyBiomarkerSelect")) $("#historyBiomarkerSelect").value = field;
      drawHistoryChart(field);
    });

    container.querySelector('[data-return-results]')?.addEventListener('click', () => {
      delete container.dataset.userSelected;
      const button = document.querySelector(`#biomarkerCards [data-detail-field="${field}"]`) || $('#biomarkerSearch');
      button?.focus(); button?.scrollIntoView({block:"center", behavior:"instant"});
    });
    if (changed && !window.ChronaAccessibility?.isMotionReduced() && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      container.getAnimations().forEach(animation => animation.cancel());
      container.animate([{opacity:.65, transform:"translateY(4px)"},{opacity:1, transform:"translateY(0)"}], {duration:160,easing:"cubic-bezier(.2,0,0,1)"});
    }
    $$("#biomarkerDetail [data-detail-field]").forEach(button => {
      button.addEventListener("click", () => openBiomarkerDetail(button.dataset.detailField));
    });
    $$("[data-biomarker-card]").forEach(card => {
      card.classList.toggle("is-selected", card.dataset.biomarkerCard === field);
      if(card.dataset.biomarkerCard===field){
        const list=$("#biomarkerCards");
        if(list.scrollHeight>list.clientHeight && list.clientHeight){
          const rect=card.getBoundingClientRect(), frame=list.getBoundingClientRect();
          if(rect.top<frame.top || rect.bottom>frame.bottom)list.scrollTop+=rect.top-frame.top-.3*frame.height;
        }
      }
      card.querySelector("[data-detail-field]")?.setAttribute("aria-pressed", String(card.dataset.biomarkerCard === field));
    });
  }

  function biomarkerCardHtml(row) {
    const spec = bioSpec(row.field);
    const level = biomarkerLevel(row);
    const printed = state.inputEvidence?.[row.field];
    const limited = /^\s*[<>≤≥]/.test(printed?.printedValue || "");
    // Orden de lectura: valor, rango de tu laboratorio, posición en el grupo y, al final, su fuente.
    return `<article class="biomarker-card ${level.key}" data-biomarker-card="${row.field}"` +
      `${spec.panelGroup ? ` data-panel-group="${escapeHtml(spec.panelGroup)}"` : ""}>` +
      `<header><div><h3 class="biomarker-name">${escapeHtml(spec.label)}</h3>${markerFullNameHtml(row.field)}</div><strong>${escapeHtml(limited ? printed.printedValue : fmtSmart(row.value))} <small>${escapeHtml(displayUnit(limited ? printed.printedUnit || row.unit || spec.unit : row.unit || spec.unit))}</small></strong></header>` +
      labReferenceLineHtml(row.field) +
      `<div class="result-position">${limited ? `<span>Valor expresado como límite</span>` : Plots.positionStrip(row)+`<span>${level.direction ? `<span aria-hidden="true">${level.direction==="above"?"↑":"↓"}</span> ` : ""}Población · ${escapeHtml(level.label)}</span>`}</div>` +
      `<div class="card-source">${provenanceHtml(row, true)}</div>` + (session?.cardExtra(row) || "") +
      `<footer><button type="button" data-detail-field="${row.field}" aria-label="Entender este resultado: ${escapeHtml(spec.label)}">${icon("arrow-right")}<span class="sr-only">Ver detalle</span></button></footer></article>`;
  }

  /**
   * Resumen de entrada de Resultados: cuenta los tres niveles ya calculados y las
   * marcas impresas por el laboratorio. No agrega ningún criterio nuevo.
   */
  function resultsOverviewData() {
    const rows = allBiomarkerRows().concat(supplementaryRows()).filter(row => row.value != null);
    const counts = {optimal: 0, suboptimal: 0, outrange: 0, missing: 0};
    rows.forEach(row => { counts[biomarkerLevel(row).key] += 1; });
    const withLabReference = rows.filter(row => state.labReferences?.[row.field]).length;
    const labFlagged = rows.filter(row => state.labReferences?.[row.field]?.flag).length;
    return {total: rows.length, counts, withLabReference, labFlagged};
  }

  function renderResultsOverview() {
    const section = $("#resultsOverview");
    if (!section) return;
    const population = $("#resultsPopulationOverview");
    if (!state.derived) { section.hidden = true; section.innerHTML = ""; if (population) population.innerHTML = ""; return; }
    const data = resultsOverviewData();
    const item = (key, count, text) =>
      `<li class="overview-${key}"><button type="button" data-overview-filter="${key}" ${count ? "" : "disabled"}>` +
      `<strong>${count}</strong><span>${escapeHtml(text)}</span></button></li>`;
    const lab = data.withLabReference
      ? (data.labFlagged
        ? `${plural(data.labFlagged, "resultado marcado", "resultados marcados")} como alto o bajo por tu laboratorio.`
        : "Sin marcas de valor alto o bajo en los resultados con referencia del laboratorio.")
      : "Rango del laboratorio no disponible. Puedes consultarlo en tu informe.";
    section.hidden = false;
    section.innerHTML = `<h2 class="sr-only" id="resultsOverviewTitle">Referencia del laboratorio</h2><p class="overview-lab">${escapeHtml(lab)}</p>`;
    if (data.labFlagged) {
      const shortcuts = document.createElement("div");
      shortcuts.className = "lab-shortcuts";
      for (const row of [...allBiomarkerRows(), ...supplementaryRows()]) {
        if (row.value == null || !state.labReferences?.[row.field]?.flag) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = bioSpec(row.field).label;
        button.addEventListener("click", () => {
          if (!$$("[data-biomarker-card]").some(card => card.dataset.biomarkerCard === row.field)) clearResultFilters();
          openBiomarkerDetail(row.field);
        });
        shortcuts.append(button);
      }
      section.append(shortcuts);
    }
    if (population) population.innerHTML = `<details class="overview-population"><summary>Ver resumen de comparación poblacional</summary><p class="overview-intro">Comparados con personas de tu edad y sexo:</p>` +
      `<ul class="overview-list" role="list">` +
      item("optimal", data.counts.optimal, "en la mitad central del grupo") +
      item("suboptimal", data.counts.suboptimal, "por encima o por debajo de la mitad central") +
      item("outrange", data.counts.outrange, "por encima o por debajo de los límites del grupo") +
      (data.counts.missing ? item("missing", data.counts.missing, "sin grupo de comparación") : "") +
      `</ul>` +
      `<p class="tiny-note">Selecciona un grupo para filtrar. Estar fuera de la mitad central no implica una enfermedad.</p></details>`;
    $$("#resultsPopulationOverview [data-overview-filter]").forEach(button => button.addEventListener("click", () => {
      const filter = $("#biomarkerStatusFilter");
      if (filter) filter.value = button.dataset.overviewFilter;
      renderBiomarkers();
      $("#biomarkerFilterCount")?.focus();
      $("#biomarkerFilterCount")?.scrollIntoView({block: "center", behavior: "instant"});
    }));
  }

  function renderActiveResultFilters() {
    const panel=$("#activeResultFilters");
    if(!panel)return;
    const filters=[];
    const query=$("#biomarkerSearch")?.value.trim();
    if(query)filters.push(['query',`Búsqueda: ${query}`]);
    for(const [key,id,label] of [['system','biomarkerSystemFilter','Sistema'],['position','biomarkerStatusFilter','Posición']]){
      const control=$("#"+id);
      if(control&&control.value!=='all')filters.push([key,`${label}: ${control.selectedOptions[0].textContent}`]);
    }
    panel.hidden=!filters.length;
    panel.innerHTML=filters.map(([key,label])=>`<button type="button" class="active-result-filter" data-remove-result-filter="${key}" aria-label="Quitar filtro, ${escapeHtml(label)}"><span>${escapeHtml(label)}</span>${icon('x')}</button>`).join('')+
      (filters.length>1?`<button type="button" class="clear-result-filters" data-clear-result-filters>Quitar todos</button>`:'');
  }

  function clearResultFilters(key) {
    if(!key) session?.setScope("all");
    if(!key||key==='query')$("#biomarkerSearch").value='';
    if(!key||key==='system')$("#biomarkerSystemFilter").value='all';
    if(!key||key==='position')$("#biomarkerStatusFilter").value='all';
    delete $("#biomarkerDetail").dataset.userSelected;
    renderBiomarkers();
    $("#biomarkerSearch").focus({preventScroll:true});
  }

  function renderBiomarkers() {
    const container = $("#biomarkerCards");
    if (!container) return;
    const empty=!state.derived;
    $("#view-biomarcadores").classList.toggle('is-empty',empty);
    $("#view-biomarcadores .result-filters").hidden=empty;
    $("#view-biomarcadores .coverage-summary").hidden=empty;
    session?.filters(empty);
    renderActiveResultFilters();
    if(empty){
      renderResultsOverview();renderConstellation();
      setText('#coverageValue','—');setText('#coverageText','Sin informe abierto');
      if($("#coverageBar"))$("#coverageBar").style.width='0%';
      setText('#biomarkerFilterCount','0 resultados');
      container.innerHTML=`<article class="empty-state results-empty"><h2>Abre un examen para ver tus resultados</h2><p>Cuando confirmes sus valores, podrás consultar cada resultado y sus referencias.</p><a class="button button-primary" href="#analisis" data-route="analisis">Añadir un examen</a></article>`;
      const detail=$("#biomarkerDetail");delete detail.dataset.hasDetail;delete detail.dataset.userSelected;detail.innerHTML='';
      return;
    }
    const systemValue = $("#biomarkerSystemFilter")?.value || "all";
    const normalizedSystem = SYSTEM_ALIASES[systemValue] || systemValue;
    const statusFilter = $("#biomarkerStatusFilter")?.value || "all";
    const query = $("#biomarkerSearch")?.value || "";
    const matches = row => {
      const spec = bioSpec(row.field);
      const systemMatch = normalizedSystem === "all" || spec.systems.includes(normalizedSystem) ||
        spec.panelGroup === normalizedSystem;
      const statusMatch = statusFilter === "all" || biomarkerLevel(row).key === statusFilter;
      const searchMatch = matchesMarkerSearch(row.field, query);
      return systemMatch && statusMatch && searchMatch && (!session || session.matches(row));
    };
    // Los resultados sin dato van al final para que la lista empiece por lo que sí tienes.
    const valueFirst = list => list.filter(row => row.value != null).concat(list.filter(row => row.value == null));
    const coreRows = valueFirst(allBiomarkerRows().filter(matches));
    const groupRows = valueFirst(supplementaryRows().filter(matches));
    desk?.sort(coreRows); desk?.sort(groupRows);
    const rows = coreRows.concat(groupRows);
    setText("#biomarkerFilterCount", `${rows.length} resultado${rows.length === 1 ? "" : "s"}`);
    renderResultsOverview();
    renderConstellation();
    const card = biomarkerCardHtml;
    const groupHeads = Object.values(PANEL_GROUPS).map(group => {
      const members = groupRows.filter(row => SUPPLEMENTARY[row.field]?.panelGroup === group.id);
      if (!members.length) return "";
      return `<header class="panel-group-head" data-panel-group-head="${escapeHtml(group.id)}">` +
        `<h2>${escapeHtml(group.label)} <small>subgrupo provisional</small></h2>` +
        `<p>${escapeHtml(group.note)}</p></header>` + members.map(card).join("");
    }).join("");
    container.innerHTML = (coreRows.map(card).join("") + groupHeads) ||
      `<article class="empty-state results-no-match"><h2>No hay resultados con estos filtros</h2><p>Prueba otro nombre o vuelve a la lista completa.</p><button type="button" class="button button-secondary" data-clear-result-filters>Ver todos los resultados</button></article>`;
    $$("[data-detail-field]").forEach(button => {
      button.addEventListener("click", () => openBiomarkerDetail(button.dataset.detailField));
    });
    const selected = rows.find(row => row.field === state.ui.selectedBiomarker) || rows[0];
    if (selected) renderBiomarkerDetail(selected.field);
    else { const detail = $("#biomarkerDetail"); if (detail) { delete detail.dataset.hasDetail; delete detail.dataset.userSelected; detail.innerHTML = ``; } }
  }

  function systemStateKey(system) {
    if (system.score == null) return "unavailable";
    if (system.label_state === "outside_reference") return "outside-reference";
    if (system.label_state === "outside_established_target") return "outside-target";
    return "within";
  }

  function systemStatusText(system) {
    if (system.score == null) return "Sin datos suficientes";
    if (system.label_state === "outside_reference") return `${system.outside_reference} resultado${system.outside_reference === 1 ? "" : "s"} fuera de los límites del grupo`;
    if (system.label_state === "outside_established_target") return `${system.outside_established_target} resultado${system.outside_established_target === 1 ? "" : "s"} fuera de una meta clínica establecida`;
    return "Ninguno fuera de los límites del grupo";
  }

  // Technical comparison: one common linear axis, no polygon or organ rating.
  function renderSystemRadial() {
    const section = $("#systemsRadial");
    if (!section) return;
    const systems = state.derived?.systems || [];
    section.hidden = !systems.length;
    if (!systems.length) { section.innerHTML = ""; return; }
    section.innerHTML = `<details class="system-comparison"><summary>Comparación técnica entre los grupos</summary>` +
      `<p>Distancia promedio de los resultados al centro de su referencia poblacional (P50), en puntos percentiles. No mide salud, riesgo ni gravedad.</p>` +
      `<div class="system-distance-chart" role="img" aria-label="Distancia promedio a P50 por grupo, en una escala común de 0 a 50 puntos percentiles">` +
      systems.map(system => `<div class="system-distance-row"><span>${escapeHtml(systemLabel(system.id))}</span>` +
        `<div class="system-distance-track">${system.score == null ? "" : `<i style="left:${clamp(system.score / 50 * 100,0,100).toFixed(3)}%"></i>`}</div>` +
        `<strong>${system.score == null ? "Sin datos" : fmt(system.score) + " pp"}</strong></div>`).join("") +
      `<div class="system-distance-axis" aria-hidden="true"><span></span><div><span>0</span><span>25</span><span>50</span></div><span>pp</span></div></div>` +
      Evidence.alternative("Sistemas", ["Sistema", "Distancia a P50 (pp)", "Cobertura", "Estado"], systems.map(system => [systemLabel(system.id), system.score == null ? "—" : fmt(system.score), `${system.coverage}/${system.total}`, systemStatusText(system)])) + `</details>`;
  }

  function systemRows(system) {
    // Contributors are a selected subset (at most four); they are not coverage.
    return (system.biomarkers || []).map(item => derivedRow(item.field) || item);
  }

  function systemLevelsHtml(items) {
    const counts = {optimal: 0, suboptimal: 0, outrange: 0, missing: 0};
    items.forEach(item => {
      const evidence = state.inputEvidence?.[item.field];
      const limited = /^\s*[<>≤≥]/.test(evidence?.printedValue || "");
      counts[limited ? "missing" : biomarkerLevel(item).key] += 1;
    });
    const labels = [
      ["optimal", "En la mitad central"],
      ["suboptimal", "Fuera de la mitad central, dentro de los límites"],
      ["outrange", "Fuera de los límites del grupo"],
      ["missing", "Sin comparación disponible"]
    ];
    return `<ul class="system-levels" role="list">` + labels.filter(([key])=>counts[key]).map(([key,label])=>
      `<li class="${key}"><strong>${counts[key]}</strong><span>${label}</span></li>`).join("") + `</ul>`;
  }

  function renderSystems() {
    const container = $("#systemsGrid");
    if (!container) return;
    renderSystemRadial();
    if (!state.derived) {
      if ($("#bodyGuide")) $("#bodyGuide").replaceChildren();
      container.innerHTML = `<article class="empty-state full-span"><h2>Sin informe abierto</h2>` +
        `<p>Los valores faltantes permanecen ausentes.</p></article>`;
      setText("#systemsCount", "—");
      return;
    }
    const ready = state.derived.systems.filter(system => system.score != null).length;
    setText("#systemsCount", String(ready));
    const meta = PlatformData.systemScoreMeta;
    const explanations = PlatformData.systemScoreExplanation || {};
    container.innerHTML = state.derived.systems.map(system => {
      const members = systemRows(system);
      const explanation = explanations[system.id];
      const rows = members.map(row => {
        const printed = state.inputEvidence?.[row.field];
        const limited = /^\s*[<>≤≥]/.test(printed?.printedValue || "");
        const value = limited ? printed.printedValue : fmtSmart(row.value);
        const unit = limited ? printed.printedUnit || row.unit : row.unit;
        const level = limited ? "Valor informado como límite" : biomarkerLevel(row).label;
        return `<li><button type="button" class="system-result" data-system-result="${escapeHtml(row.field)}">` +
          `<span class="system-result-name">${escapeHtml(BIOMARKERS[row.field]?.label || row.field)}</span>` +
          `<strong>${escapeHtml(value)} <small>${escapeHtml(displayUnit(unit))}</small></strong>` +
          `<span class="system-result-position">${limited ? "" : Plots.positionStrip(row)}<small>${escapeHtml(level)}</small></span>` +
          `<span class="system-result-source">${escapeHtml(limited ? "Conserva el límite del informe" : percentileLabel(row))}</span>` +
          `</button></li>`;
      }).join("");
      return `<article class="system-card surface ${systemStateKey(system)}" data-system="${escapeHtml(system.id)}">` +
        `<header><div><h2>${icon(system.id)}${escapeHtml(systemLabel(system.id))}</h2>` +
        `<p class="system-coverage">${system.coverage} de ${system.total} resultados con referencia poblacional</p></div></header>` +
        systemLevelsHtml(members) +
        `<div class="system-evidence">${rows ? `<ul>${rows}</ul>` : `<p>No hay resultados disponibles en este grupo.</p>`}</div>` +
        (system.outside_established_target > 0 ? `<p class="system-target-note">${system.outside_established_target} resultado${system.outside_established_target===1?'':'s'} fuera de una meta clínica establecida. Puedes consultar el criterio en el detalle del resultado.</p>` : "") +
        `<details class="score-explainer"><summary>Dato técnico: distancia promedio al centro del grupo</summary>` +
        `<div class="score-explainer-body">` +
        `<p class="system-score">${system.score == null ? "—" : fmt(system.score)}` +
        `<small>${system.score == null ? "sin datos suficientes" : escapeHtml(meta.unitLabel) + " de distancia a la mediana (P50)"}</small></p>` +
        (explanation ? `<p><b>En este sistema.</b> ${escapeHtml(explanation.focus)}</p>` : "") +
        `<p><b>Qué es.</b> ${escapeHtml(meta.whatIs)}</p>` +
        `<p><b>Si el número es alto.</b> ${escapeHtml(meta.high)}</p>` +
        `<p><b>Si el número es bajo.</b> ${escapeHtml(meta.low)}</p>` +
        `<p class="score-limit"><b>Qué no indica.</b> ${escapeHtml(meta.notMeaning)}</p>` +
        `<p class="review-flag">Esta explicación todavía no ha sido revisada por profesionales de la salud.</p>` +
        `</div></details>` +
        `<footer>Cada resultado cuenta por igual. Este resumen no mide la gravedad ni el riesgo.</footer></article>`;
    }).join("");
    desk?.systems(state.derived.systems);
    container.querySelectorAll('[data-system-result]').forEach(button => button.addEventListener('click', () => {
      const field = button.dataset.systemResult;
      $("#biomarkerSystemFilter").value = "all";
      $("#biomarkerStatusFilter").value = "all";
      $("#biomarkerSearch").value = "";
      session?.setScope("all");
      state.ui.selectedBiomarker = field;
      routeTo("biomarcadores");
      openBiomarkerDetail(field);
    }));
  }

  function signedYears(value) {
    const number = finite(value);
    return number == null ? "—" : `${number >= 0 ? "+" : ""}${fmt(number)} años`;
  }

  /**
   * Llena el arco del medidor circular. Es SOLO una escala de dibujo: la edad
   * mostrada se sitúa sobre un eje fijo de 0 a 100 años. No introduce ningún
   * umbral, referencia ni juicio sobre el valor — el número, el delta y el
   * margen de error siguen siendo los que calcula el backend.
   */
  const GAUGE_AGE_SCALE = 100;

  function setGauge(selector, years) {
    const node = $(selector);
    if (!node) return;
    const value = finite(years);
    node.style.setProperty("--pct", value == null ? 0 : clamp(value / GAUGE_AGE_SCALE * 100, 0, 100).toFixed(1));
  }

  /**
   * Registro único de relojes (backend/clock_registry.json, servido en
   * /api/reference-data). Todas las vistas lo recorren en el mismo orden,
   * PhenoAge primero, y presentan cada reloj por separado: ninguna función de
   * este bloque mezcla un reloj con otro.
   */
  function clockRegistry() {
    return state.referenceData?.clocks || null;
  }

  function clockList() {
    return (clockRegistry()?.clocks || []).slice().sort((left, right) => left.order - right.order);
  }

  function clockSummary(clock, derived) {
    return (derived?.method_comparison || []).find(item => item.id === clock.id) || null;
  }

  function clockResult(clock, derived) {
    return derived?.[clock.result.field] || null;
  }

  function clockAvailable(summary) {
    return summary?.status === "disponible";
  }

  // Regla de presentación del modelo: fuera de sus límites se informa «<20» o «>90».
  function clockOutsidePresentation(clock, result) {
    return Boolean(clock.result.display) && !/^\d+$/.test(String(result?.[clock.result.display] ?? ""));
  }

  function clockValueText(clock, summary, result) {
    if (!clockAvailable(summary)) return "—";
    if (clock.result.display) return String(result?.[clock.result.display] ?? "—");
    return fmt(summary.result, clock.result.decimals);
  }

  function clockSigned(clock, value) {
    const number = finite(value);
    return number == null ? "—" : `${number >= 0 ? "+" : ""}${fmt(number, clock.result.decimals)} años`;
  }

  function clockMetaTexts(clock, summary, result) {
    const shown = clockAvailable(summary) && !clockOutsidePresentation(clock, result);
    return [`Delta ${clockSigned(clock, shown ? summary.delta : null)}`].concat(clock.result.extra.map(item => {
      const value = shown ? result?.[item.key] : null;
      if (item.format === "signed_years") return `${item.label} ${clockSigned(clock, value)}`;
      if (item.format === "percentile") return `${item.label} ${value == null ? "—" : `P${fmt(value, 0)}`}`;
      if (item.format === "percent") return `${item.label} ${value == null ? "—" : `${fmt(value, 0)}%`}`;
      return `${item.label} ${fmt(value)}`;
    }));
  }

  // Mismas etiquetas en español que Confirmación (BIOMARKERS), no las claves internas.
  function clockMissingText(summary) {
    const missing = summary?.missing || [];
    return missing.length ? `Faltan: ${missing.map(field => BIOMARKERS[field]?.label || field).join(", ")}.` : "";
  }

  function clockMetricDisplay(clock) {
    return clock.metric.status === "disponible" ? clock.metric.display : "pendiente";
  }

  function clockReadiness(clock, snapshot) {
    const requirement = clock.requirement;
    if (requirement.kind === "coverage") {
      const needed = Math.ceil(requirement.min_fraction * snapshot.total);
      const ready = snapshot.count >= needed;
      return {
        ready,
        detail: ready
          ? `${snapshot.count} de ${snapshot.total} resultados confirmados`
          : `Necesita ${needed} resultados; hay ${snapshot.count} confirmados`
      };
    }
    const missing = requirement.fields.filter(field => !snapshot.available.includes(field));
    const total = requirement.fields.length;
    return {
      ready: missing.length === 0,
      detail: missing.length
        ? `Faltan: ${missing.map(field => BIOMARKERS[field]?.label || field).join(", ")}`
        : `${total} de ${total} resultados necesarios confirmados`
    };
  }

  function clockReadinessHtml(snapshot) {
    return clockList().map(clock => {
      const readiness = clockReadiness(clock, snapshot);
      return `<li id="${clock.id}Readiness" data-clock="${escapeHtml(clock.id)}">` +
        `<i class="readiness-dot ${readiness.ready ? "ready" : "pending"}" aria-hidden="true"></i>` +
        `<span><b>${escapeHtml(clock.name)}</b><small>${escapeHtml(readiness.detail)}</small></span></li>`;
    }).join("");
  }

  function clockExplainerHtml() {
    return `<details class="clock-guide"><summary>En qué se diferencian estos métodos</summary>` +
      `<ul class="clock-explainer-list" role="list">` + clockList().map(clock =>
      `<li data-clock="${escapeHtml(clock.id)}"><strong>${escapeHtml(clock.name)}</strong> ${escapeHtml(clockPlainLead(clock))}</li>`
    ).join("") + `</ul></details>`;
  }

  function clockMetricHtml(clock) {
    const metric = clock.metric;
    const display = clockMetricDisplay(clock);
    const source = `<details class="metric-source-detail"><summary>Fuente del dato</summary><small class="metric-source">Fuente: ${escapeHtml(metric.source.path)}</small></details>`;
    if (metric.kind === "MAE" && metric.status === "disponible") {
      return `<div class="error-visual" role="group" aria-label="${escapeHtml(metric.label)}: ${escapeHtml(clock.name)} ${escapeHtml(display)}">` +
        `<span>${escapeHtml(metric.label)}</span>` +
        `<strong>${escapeHtml(display)}</strong>${source}</div>`;
    }
    return `<div class="error-visual metric-visual" data-metric-kind="${escapeHtml(metric.kind)}">` +
      `<span>${escapeHtml(metric.label)}</span><strong>${escapeHtml(display)}</strong>` +
      (metric.detail ? `<small>${escapeHtml(metric.detail)}</small>` : "") +
      (metric.warning ? `<p class="metric-warning">${escapeHtml(metric.warning)}</p>` : "") +
      `${source}</div>`;
  }

  function clockMetricCaveat(clock) {
    return clock.id === "chrona" ? "La métrica documentada corresponde al modelo histórico auditado. Falta evaluar el comparador que usa la plataforma." : "";
  }

  /** Margen de error en palabras simples, a partir de la métrica del registro (sin cifras nuevas). */
  function clockErrorPlain(clock) {
    const metric = clock.metric;
    if (clock.id === "chrona") return "Comparador experimental. Su precisión individual no está establecida.";
    if (metric.kind === "MAE" && metric.status === "disponible" && finite(metric.value) != null) {
      return "Una edad equivalente de investigación. No evalúa tu salud individual.";
    }
    if (metric.kind === "C_HARRELL") {
      return "Este método se construyó para ordenar el riesgo entre personas, no para acercarse a su edad. Por eso no tiene un margen de error en años.";
    }
    return "Su margen de error todavía no está disponible.";
  }

  function clockPlainLead(clock) {
    const leads = {
      phenoage: "Usa nueve resultados y la edad para expresar un riesgo poblacional en años.",
      chrona: "Estima una edad a partir del patrón de los resultados de sangre.",
      chrona_age: "Expresa en años una señal de riesgo estudiada con datos de Chile."
    };
    return leads[clock.id] || String(clock.plain_language?.text || clock.explainer || "").replace(/^En palabras simples:\s*/i, "");
  }

  function clockCardHtml(clock, derived) {
    const summary = clockSummary(clock, derived);
    const result = clockResult(clock, derived);
    const available = clockAvailable(summary);
    const age = finite(derived?.age);
    // Lectura para todos: cifra, edad del examen y margen de error. El detalle técnico va aparte.
    const resultHtml = !derived || available
      ? `<div class="signal-result">` +
        `<div class="clock-reading">` +
        `<strong>${escapeHtml(clockValueText(clock, summary, result))}</strong><small>${escapeHtml(clock.value_unit)}</small></div>` +
        (age != null ? `<p class="clock-context">Tu edad el día del examen: ${escapeHtml(fmtSmart(Math.floor(age)))} años.</p>` : "") +
        (summary?.out_of_model_range
          ? `<p class="signal-warning" role="note" data-out-of-range="true">${escapeHtml(clock.out_of_range_warning)}</p>`
          : "") +
        `</div>`
      : `<p class="signal-unavailable">${escapeHtml([clock.result.unavailable_text, clockMissingText(summary)].filter(Boolean).join(" "))}</p>`;
    const explain = [
      ["Qué pregunta responde", clock.question],
      ["De dónde sale", clock.origin],
      ["Qué necesita", clock.requires],
      ["Su límite principal", clock.limit]
    ].map(([term, text]) => `<div><dt>${term}</dt><dd>${escapeHtml(text)}</dd></div>`).join("");
    return `<article class="signal-card signal-${escapeHtml(clock.id)} surface" data-clock="${escapeHtml(clock.id)}" data-order="${clock.order}">` +
      `<header><span class="method-tag is-${escapeHtml(clock.tag_style)}">${escapeHtml(clock.tag)}</span><h2>${escapeHtml(clock.name)}</h2>` +
      `<p class="signal-plain" data-needs-clinical-review="${clock.plain_language.needs_clinical_review ? "true" : "false"}">` +
      `${escapeHtml(clockPlainLead(clock).replace(/^\p{Ll}/u, letter => letter.toLocaleUpperCase("es")))}</p></header>` +
      resultHtml +
      `<p class="clock-error">${escapeHtml(clockErrorPlain(clock))}</p>` +
      (state.history.length ? `<button type="button" class="clock-history-link" data-clock-history="${escapeHtml(clock.id)}">Ver su evolución ${icon("chart-no-axes-combined")}</button>` : "") +
      `<details class="clock-technical"><summary>Detalle técnico de este método</summary><div class="clock-technical-body">` +
      `<p><span class="method-tag is-${escapeHtml(clock.tag_style)}">${escapeHtml(clock.tag)}</span> ${escapeHtml(clock.subtitle)}</p>` +
      (!derived || available
        ? `<div class="signal-meta">${clockMetaTexts(clock, summary, result).map(text => `<span>${escapeHtml(text)}</span>`).join("")}</div>` : "") +
      clockMetricHtml(clock) +
      (clockMetricCaveat(clock) ? `<p class="metric-warning">${escapeHtml(clockMetricCaveat(clock))}</p>` : "") +
      `<dl class="signal-explain">${explain}</dl>` +
      `<footer>${escapeHtml(clock.footer)}</footer></div></details></article>`;
  }

  function clockCardsHtml(derived) {
    return clockList().map(clock => clockCardHtml(clock, derived)).join("");
  }

  function renderSignals() {
    if (!clockList().length) return;
    if ($("#clockExplainer")) $("#clockExplainer").innerHTML = clockExplainerHtml();
    if ($("#clockCards")) $("#clockCards").innerHTML = clockCardsHtml(state.derived);
    $$("[data-clock-history]").forEach(button=>button.addEventListener("click",()=>{
      const id=button.dataset.clockHistory;
      routeTo("trayectoria");
      desk?.evolve("clocks");
      $("#clockTrendPanel").open=true;
      refreshClockPlots();
      const card=document.querySelector(`[data-clock-trend="${id}"]`);
      card?.focus(); card?.scrollIntoView({block:"start",behavior:"instant"});
    }));
    desk?.clocks(clockList(),state.derived);
    setText("#clockCount", String(clockList().length));
  }

  const METHOD_GUIDE = {
    phenoage: {
      type: "Fórmula publicada",
      purpose: "Expresa un riesgo observado en estudios como una edad equivalente.",
      limit: "Sin PCR no se puede calcular. Falta validación externa en población latinoamericana."
    },
    chrona: {
      type: "Modelo interno",
      purpose: "Estima una edad a partir del patrón de resultados de sangre.",
      limit: "Su error cambia según la edad. Falta validación externa en población latinoamericana."
    },
    chrona_age: {
      type: "Modelo estudiado en Chile",
      purpose: "Expresa en años una señal de riesgo estudiada en población chilena.",
      limit: "La evaluación es interna y se revisó varias veces. Falta comprobarlo con datos externos."
    }
  };

  function methodRequirementText(clock) {
    const requirement = clock.requirement;
    if (requirement?.kind === "coverage") {
      const total = PlatformData.coreBiomarkerCount;
      return `Al menos ${Math.ceil(total * requirement.min_fraction)} de los ${total} resultados incluidos (${fmtSmart(requirement.min_fraction * 100)} %).`;
    }
    const count = requirement?.fields?.length;
    if (clock.id === "phenoage" && count) return `Edad y los ${count} resultados necesarios, incluida la proteína C reactiva (PCR).`;
    if (clock.id === "chrona_age" && count) return `Edad, sexo y los ${count} resultados necesarios. No se completan los datos que falten.`;
    return clock.requires;
  }

  function methodOverviewHtml(derived) {
    return clockList().map((clock, index) => {
      const guide = METHOD_GUIDE[clock.id];
      const summary = clockSummary(clock, derived);
      const result = clockResult(clock, derived);
      const value = clockAvailable(summary) ? `${clockValueText(clock, summary, result)} años` : derived ? "No disponible con estos datos" : "Sin informe abierto";
      return `<article class="method-model" data-clock="${escapeHtml(clock.id)}">` +
        `<header><span class="method-model-number" aria-hidden="true">${String(index + 1).padStart(2,"0")}</span><div><h3>${escapeHtml(clock.name)}</h3><span class="method-model-type">${escapeHtml(guide?.type || clock.tag)}</span></div></header>` +
        `<div class="method-model-content"><p class="method-model-purpose">${escapeHtml(guide?.purpose || clock.question)}</p>` +
        `<dl><div><dt>Qué datos necesita</dt><dd>${escapeHtml(methodRequirementText(clock))}</dd></div>` +
        `<div><dt>Su límite principal</dt><dd>${escapeHtml(guide?.limit || clock.limit)}</dd></div>` +
        `<div class="method-model-result"><dt>Con tu informe</dt><dd>${escapeHtml(value)}</dd></div></dl></div></article>`;
    }).join("");
  }

  function methodMetricTilesHtml() {
    return clockList().map(clock => {
      const metric = clock.metric;
      const interpretation = metric.kind === "MAE"
        ? "MAE es el error absoluto medio observado en el estudio, expresado en años. Este promedio no es un margen de error garantizado para una persona."
        : metric.kind === "C_HARRELL"
          ? "C de Harrell evalúa cómo el modelo distingue desenlaces en los datos del estudio. No mide años de error y no se compara directamente con MAE."
          : metric.detail;
      return `<article class="method-metric" data-clock="${escapeHtml(clock.id)}"><header><h3>${escapeHtml(clock.name)}</h3><span>${escapeHtml(metric.short_label)}</span></header>` +
        `<p class="method-metric-value"><span data-method-metric-value>${escapeHtml(metric.status === "disponible" ? metric.value_display : "Pendiente de evaluación")}</span>` +
        (metric.status === "disponible" && metric.kind === "MAE" ? `<span class="method-metric-unit"> años de error medio</span>` : "") + `</p>` +
        `<p>${escapeHtml(interpretation || "")}</p>` +
        (metric.detail ? `<p class="method-metric-detail">${escapeHtml(metric.detail)}</p>` : "") +
        (metric.warning ? `<p class="method-metric-warning">${escapeHtml(metric.warning)}</p>` : "") +
        (clockMetricCaveat(clock) ? `<p class="method-metric-warning">${escapeHtml(clockMetricCaveat(clock))}</p>` : "") +
        `<p class="method-metric-source"><strong>Archivo de evaluación</strong><code>${escapeHtml(metric.source.path)}</code></p></article>`;
    }).join("");
  }

  function methodTableHtml(derived) {
    return clockList().map(clock => {
      const summary = clockSummary(clock, derived);
      const result = clockResult(clock, derived);
      const value = clockAvailable(summary)
        ? `${clockValueText(clock, summary, result)} años`
        : derived ? "No disponible" : "Sin informe abierto";
      return `<tr data-clock="${escapeHtml(clock.id)}"><th>${escapeHtml(clock.name)}</th>` +
        `<td>${escapeHtml(clock.question)}</td><td>${escapeHtml(clock.requires)}</td><td>${escapeHtml(value)}</td>` +
        `<td>${escapeHtml(clock.evidence)}<small>${escapeHtml(clockMetricDisplay(clock))}</small></td>` +
        `<td>${escapeHtml(clock.limit)}</td></tr>`;
    }).join("");
  }

  function renderMethod() {
    const registry = clockRegistry();
    if (!registry) return;
    if ($("#methodOverview")) $("#methodOverview").innerHTML = methodOverviewHtml(state.derived);
    if ($("#clockMetricTiles")) $("#clockMetricTiles").innerHTML = methodMetricTilesHtml();
    if ($("#methodTable")) $("#methodTable").innerHTML = methodTableHtml(state.derived);
    setText("#referenceRangesNote", registry.reference_ranges_note);
  }

  /** Resumen de un reloj para Consulta y export; cada reloj queda en su propia entrada. */
  function consultationClock(clock, derived) {
    const summary = clockSummary(clock, derived);
    const result = clockResult(clock, derived);
    const available = clockAvailable(summary);
    const shown = available && !clockOutsidePresentation(clock, result);
    return {
      id: clock.id,
      order: clock.order,
      name: clock.name,
      status: available ? "disponible" : "no disponible",
      value: available ? clockValueText(clock, summary, result) : null,
      unit: "años",
      delta: shown ? clockSigned(clock, summary.delta) : null,
      metric: {
        kind: clock.metric.kind,
        status: clock.metric.status,
        display: clockMetricDisplay(clock),
        detail: clock.metric.detail,
        warning: [clock.metric.warning, clockMetricCaveat(clock)].filter(Boolean).join(" ") || null,
        source: clock.metric.source.path
      },
      out_of_model_range_warning: summary?.out_of_model_range ? clock.out_of_range_warning : null,
      unavailable: available ? null : [clock.result.unavailable_text, clockMissingText(summary)].filter(Boolean).join(" ")
    };
  }

  function consultationSignalsHtml(data) {
    if (!data.clocks.length) return "<p>No hay estimaciones disponibles.</p>";
    return data.clocks.map(item =>
      `<article data-clock="${escapeHtml(item.id)}"><h3>${escapeHtml(item.name)}</h3>` +
      (item.status === "disponible"
        ? `<dl class="summary-signal-values"><div><dt>Estimación</dt><dd>${escapeHtml(item.value)} años</dd></div><div><dt>Diferencia con la edad registrada</dt><dd>${escapeHtml(item.delta || "No disponible")}</dd></div></dl>`
        : `<p>No disponible. ${escapeHtml(item.unavailable)}</p>`) +
      `<p><strong>Evaluación del método:</strong> ${escapeHtml(item.metric.display)}</p>` +
      (item.metric.detail ? `<p class="summary-support-text">${escapeHtml(item.metric.detail)}</p>` : "") +
      (item.metric.warning ? `<p class="summary-support-text">${escapeHtml(item.metric.warning)}</p>` : "") +
      (item.out_of_model_range_warning ? `<p class="signal-warning" data-out-of-range="true">${escapeHtml(item.out_of_model_range_warning)}</p>` : "") +
      `<p class="summary-support-text">Fuente: <code>${escapeHtml(item.metric.source)}</code></p></article>`
    ).join("");
  }

  function consultationLabText(row, data) {
    const reference = data.laboratoryReferences?.[row.field];
    if (!reference?.texto) return "No disponible";
    const text = String(reference.texto);
    const unit = String(reference.originalUnit || reference.unit || row.unit || "");
    return `${text}${unit && !text.toLowerCase().includes(unit.toLowerCase()) ? ` ${unit}` : ""}`;
  }

  function consultationRowHtml(row, data) {
    const spec = bioSpec(row.field);
    const presentation = statePresentation(row);
    const evidence = data.inputEvidence?.[row.field];
    const reference = data.laboratoryReferences?.[row.field];
    return `<tr role="row" data-summary-field="${escapeHtml(row.field)}"><th scope="row" role="rowheader">${escapeHtml(spec?.label || row.field)}</th>` +
      `<td role="cell" data-summary-cell="value"><span class="summary-confirmed-value">${fmtSmart(row.value)} ${escapeHtml(displayUnit(row.unit || spec?.unit))}</span>` +
      (evidence?.conversion ? `<small class="field-pdf-detail">Impreso: ${escapeHtml(evidence.printedValue)} ${escapeHtml(evidence.printedUnit)}</small>` : "") + `</td>` +
      `<td role="cell" data-summary-cell="population"><span class="summary-cell-label" aria-hidden="true">Con el grupo</span><span>${escapeHtml(percentileLabel(row, "No disponible"))}</span><small class="summary-position">${escapeHtml(presentation.label)}</small>` +
      (row.reference_provenance ? `<details class="summary-row-source"><summary>Ver grupo y fuente</summary><p>${escapeHtml(provenanceText(row.reference_provenance))}</p></details>` : "") + `</td>` +
      `<td role="cell" data-summary-cell="laboratory"><span class="summary-cell-label" aria-hidden="true">Rango del laboratorio</span><span>${escapeHtml(consultationLabText(row, data))}</span>` +
      (reference?.flag ? `<small>Marca del laboratorio: ${escapeHtml(reference.flag)}</small>` : "") + `</td></tr>`;
  }

  function historyEntryFromState() {
    if (!state.derived) return null;
    function confirmedItems(items){
      const clean=createBiomarkerState(Object.keys(items));
      for(const [key,item] of Object.entries(items)){
        if(!item?.confirmed||item.unitError||item.conflict||item.pending||item.value==null)continue;
        clean[key]={...deepClone(item),pending:null};
      }
      return clean;
    }
    return {
      id: state.ui.analysisId || `analysis-${Date.now()}`,
      savedAt: timestamp(),
      labDate: state.profile.labDate || today(),
      profile: deepClone(state.profile),
      biomarkers: confirmedItems(state.biomarkers),
      labReferences: deepClone(Object.fromEntries(Object.entries(state.labReferences||{}).filter(([field])=>bioItem(field)?.confirmed))),
      inputEvidence: Object.fromEntries(Object.entries(state.inputEvidence || {}).filter(([field]) => bioItem(field)?.confirmed)),
      supplementary: confirmedItems(state.supplementary),
      derived: deepClone(state.derived)
    };
  }

  function saveActiveAnalysis(options) {
    const settings = options || {};
    if (!state.derived) {
      if (!settings.silent) showToast("Primero añade un informe y confirma sus resultados.");
      return false;
    }
    if (!state.consent.storage && !settings.sessionOnly) {
      if (!settings.silent) {
        showToast("Activa «Guardar mis exámenes en este navegador» en los ajustes de tu informe.");
        routeTo("analisis");
      }
      return false;
    }
    const entry = historyEntryFromState();
    const existing = state.history.findIndex(item => item.id === entry.id);
    if (existing >= 0) {
      if(state.history[existing].journal)entry.journal=state.history[existing].journal;
      state.history[existing] = entry;
    }
    else state.history.push(entry);
    state.history.sort((a, b) => String(a.labDate).localeCompare(String(b.labDate)));
    if(!settings.sessionOnly)persistLocalState();
    renderHistory();
    updatePrivacyIndicator();
    if (!state.consent.storage && !settings.sessionOnly) return false;
    if (!settings.silent) showToast("Análisis guardado en este navegador.");
    return true;
  }

  function historyTrendPolicy(pointCount) {
    return {
      drawLine: Number(pointCount) >= 3,
      message: Number(pointCount) >= 3
        ? "La línea conecta mediciones observadas; no extiende una proyección."
        : "Se necesitan al menos 3 mediciones para observar una trayectoria."
    };
  }

  function historyValue(entry, field) {
    const item = entry.biomarkers?.[field] || entry.supplementary?.[field];
    return item?.confirmed ? finite(item.value) : null;
  }

  /**
   * Nivel de un punto histórico. Es el MISMO criterio de 3 tramos de la vista
   * Biomarcadores (Paso 10, punto 3), escrito sobre el valor en vez del
   * percentil — son equivalentes porque la interpolación es monótona:
   *   fuera de P2,5–P97,5  -> outrange
   *   dentro de P25–P75    -> optimal
   *   el resto             -> suboptimal
   * No se define ninguna banda nueva: son las mismas 7 anclas de siempre.
   */
  function historyPointState(anchors, value) {
    if (!anchors) return "unknown";
    const low = finite(anchors.p2_5);
    const high = finite(anchors.p97_5);
    const optimalLow = finite(anchors.p25);
    const optimalHigh = finite(anchors.p75);
    if (low == null || high == null) return "unknown";
    if (value < low || value > high) return "outrange";
    if (optimalLow == null || optimalHigh == null) return "unknown";
    return value >= optimalLow && value <= optimalHigh ? "optimal" : "suboptimal";
  }

  const HISTORY_LEVEL_LABEL = {
    optimal: "50 % central (P25–P75)",
    suboptimal: "Fuera del 50 % central",
    outrange: "Fuera de los límites del grupo",
    unknown: "Sin referencia"
  };

  /** Encabezado del panel: sistema, nombre, valor más reciente, nivel y delta. */
  function chartGap(before, after) {
    if (before && after && (before.order+1!==after.order || before.date>=after.date)) return 'Falta una toma intermedia o coinciden las fechas.';
    return Workflow.comparisonReason(before,after);
  }

  function renderTrendHeadline(field, points, anchors) {
    const headline = $("#historyTrendHeadline");
    if (!headline) return;
    const spec = bioSpec(field);
    if (!points.length) {
      headline.innerHTML = `<div class="trend-identity"><span class="trend-system">` +
        `${escapeHtml(systemLabel(spec.primarySystem))}</span><h3>${escapeHtml(spec.label)}</h3></div>`;
      return;
    }
    const chosenIndex = points.findIndex(point=>state.ui.historyPointField===field && point.id===state.ui.historyPointId);
    const position = chosenIndex < 0 ? points.length-1 : chosenIndex;
    const last = points[position];
    const previous = points[position-1];
    const level = historyPointState(last.anchors, last.value);
    const reason = previous ? chartGap(previous, last) : "";
    const delta = previous && !reason ? last.value - previous.value : null;
    const deltaClass = delta == null ? "" : (delta > 0 ? "is-up" : (delta < 0 ? "is-down" : "is-flat"));
    headline.innerHTML =
      `<div class="trend-identity">` +
      `<span class="trend-system">${escapeHtml(systemLabel(spec.primarySystem))}</span>` +
      `<h3>${escapeHtml(spec.label)}</h3>` +
      `<small>${escapeHtml(Reading.collectionDateLabel(last.date))} · ${position===points.length-1?"medición más reciente":"medición seleccionada"}</small></div>` +
      `<div class="trend-figure">` +
      `<strong>${escapeHtml(last.limited ? last.printedValue || 'Límite no especificado' : fmtSmart(last.value))}<span>${escapeHtml(displayUnit((last.limited ? last.printedUnit : '') || last.unit || spec.unit))}</span></strong>` +
      `<span class="reference-chip ${level}">${escapeHtml(HISTORY_LEVEL_LABEL[level])}</span></div>` +
      `<div class="trend-delta ${deltaClass}">` +
      (delta == null
        ? `<b>${previous ? "Comparabilidad no verificada" : "Primera medición"}</b><small>${escapeHtml(reason || "Sin punto anterior con que comparar")}</small>`
        : `<b>${delta===0 ? "Sin cambio" : `${delta>0?"Aumentó":"Disminuyó"} ${fmtSmart(Math.abs(delta))} ${escapeHtml(displayUnit(last.unit || spec.unit))}`}</b><small>desde el ${escapeHtml(Reading.collectionDateLabel(previous.date))}</small>`) +
      `</div>`;
  }

  function drawHistoryChart(field) {
    if(HAS_DOM) session?.history(field);
    const container = $("#historyChart");
    if (!container) return;
    const spec = bioSpec(field);
    const points = state.history.map((entry,order) => {
      const p=Workflow.measurement(entry,field);
      return p&&{...p,order};
    }).filter(Boolean)
      .filter(point => Number.isFinite(Date.parse(`${point.date}T12:00:00Z`)))
      .sort((a,b) => a.date.localeCompare(b.date));
    const table = $("#historyDataTable");
    if (table) table.innerHTML = Evidence.alternative(spec.label, ["Fecha", "Valor y unidad", "Referencia de esta medición"], points.map(point => [Reading.collectionDateLabel(point.date), historyMeasurementText(point), provenanceText(point.provenance) || "Sin referencia"]));
    const policy = historyTrendPolicy(points.length);
    const reasons = [...new Set(points.slice(1).map((point,index) => chartGap(points[index],point)).filter(Boolean))];
    setText("#historyTrendRule", reasons.length ? `Las mediciones sin comparabilidad verificada permanecen separadas. ${reasons.join(" ")}` : policy.message);
    const anchors = Workflow.commonAnchors(points);
    renderTrendHeadline(field,points,anchors);
    if (!points.length) {
      container.innerHTML = `<div class="empty-state"><p>No hay resultados confirmados de este análisis en el historial.</p></div>`;
      return;
    }
    // Distinct units never share a numerical axis. Keep every original reading.
    if (points.some(point=>point.limited || point.unitError || !point.unit || point.unit!==points[0].unit)) {
      const note = points.some(point=>point.limited) ? 'Hay resultados expresados como límites. Conservamos lo informado sin dibujarlos como valores exactos.' : 'Estas mediciones no comparten una unidad verificada. Se muestran por separado.';
      container.innerHTML = `<p class="comparison-unavailable">${note}</p><ol class="history-unit-readings">` +
        points.map((point,index)=>`<li><div><span>${escapeHtml(Reading.collectionDateLabel(point.date))}</span><strong>${escapeHtml(historyMeasurementText(point))}</strong></div><button type="button" class="button button-quiet" data-history-reading-exam="${index}">Ver examen<span class="sr-only"> del ${escapeHtml(Reading.collectionDateLabel(point.date))}</span></button></li>`).join("")+`</ol>`;
      container.querySelectorAll('[data-history-reading-exam]').forEach(button=>button.addEventListener('click',()=>{loadHistoryEntry(points[Number(button.dataset.historyReadingExam)].id);routeTo('inicio');}));
      return;
    }
    const fontScale = parseFloat(getComputedStyle(document.documentElement).fontSize)/16;
    const width = Math.max(140,(container.clientWidth || 700)/fontScale);
    const geometry = Plots.timelineGeometry(points,anchors,width);
    if (!geometry) return;
    const {height,margin,plotWidth,plotHeight,low,high} = geometry;
    const bottom = margin.top+plotHeight;
    const coordinate = n=>n.toFixed(2);
    const ticks = geometry.ticks.map(value=>{
      const y=margin.top+(high-value)/(high-low)*plotHeight;
      return `<line class="trend-grid-line" x1="${margin.left}" x2="${width-margin.right}" y1="${coordinate(y)}" y2="${coordinate(y)}"/><text class="trend-tick" x="${margin.left-10}" y="${coordinate(y+4)}" text-anchor="end">${escapeHtml(Plots.axisFormat(value))}</text>`;
    }).join("");
    const band = geometry.band ? `<rect class="trend-band-optimal" x="${margin.left}" y="${coordinate(geometry.band.top)}" width="${plotWidth}" height="${Math.max(geometry.band.bottom-geometry.band.top,1)}"/>` : "";
    const line = policy.drawLine ? points.slice(1).map((point,index)=>chartGap(points[index],point)?"":`<polyline class="trend-line" vector-effect="non-scaling-stroke" points="${coordinate(geometry.points[index].x)},${coordinate(geometry.points[index].y)} ${coordinate(geometry.points[index+1].x)},${coordinate(geometry.points[index+1].y)}"/>`).join("") : "";
    const chosen = points.findIndex(point=>state.ui.historyPointField===field && point.id===state.ui.historyPointId);
    const selected = chosen<0?points.length-1:chosen;
    const dots = points.map((point,index)=>{
      const {x,y}=geometry.points[index];
      return `<g class="trend-point${index===selected?" is-selected":""}" data-plot-point="${index}"><circle class="trend-point-halo" cx="${coordinate(x)}" cy="${coordinate(y)}" r="10"/><circle class="trend-point-dot" cx="${coordinate(x)}" cy="${coordinate(y)}" r="4.5"/></g>`;
    }).join("");
    const dates = geometry.dateIndices.map(index=>{
      const date=points[index].date.split("-");
      return `<text class="trend-date" x="${coordinate(geometry.points[index].x)}" y="${bottom+25}" text-anchor="${index===0?"start":index===points.length-1?"end":"middle"}">${date[2]}/${date[1]}</text>`;
    }).join("");
    const controls = points.map((point,index)=>`<button class="trend-point-control" type="button" data-history-point="${index}" aria-pressed="${index===selected}" aria-label="${escapeHtml(localeDate(point.date))}: ${escapeHtml(fmtSmart(point.value))} ${escapeHtml(displayUnit(point.unit))}" style="left:${geometry.points[index].x/width*100}%;top:${geometry.points[index].y/height*100}%"></button>`).join("");
    container.innerHTML = `<div class="history-plot-meta"><span>${escapeHtml(displayUnit(points[0].unit))}</span><span>${escapeHtml(localeDate(points[0].date))} a ${escapeHtml(localeDate(points.at(-1).date))}</span></div>` +
      `<div class="history-plot" role="group" aria-label="Seleccionar una medición de ${escapeHtml(spec.label)}"><svg class="trend-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(spec.label)}: ${points.length} mediciones en sus fechas reales">` +
      band+ticks+`<line class="plot-crosshair" x1="${coordinate(geometry.points[selected].x)}" x2="${coordinate(geometry.points[selected].x)}" y1="${margin.top}" y2="${bottom}"/>`+line+dots+dates+`</svg>${controls}<div class="plot-inspector" aria-hidden="true"></div></div>` +
      `<div class="history-plot-key"><span><i class="key-measurement"></i>Mediciones</span>${anchors?`<span><i class="key-reference"></i>Mitad central de la población</span>`:""}</div>` +
      (anchors && points[0].provenance ? `<p class="history-reference-caption">${escapeHtml(provenanceText(points[0].provenance))}</p>` : "") +
      `<p class="history-plot-hint">Selecciona un punto o recorre el gráfico.</p><div class="history-point-readout" id="historyPointReadout"><div data-selected-measurement aria-live="polite" aria-atomic="true"></div><button class="button button-quiet" type="button" data-open-point-exam>Ver este examen ${icon("arrow-right")}</button></div>`;
    const buttons = [...container.querySelectorAll('[data-history-point]')];
    let activeIndex=selected;
    const selectPoint = (index,preview=false)=>{
      activeIndex=index;
      const point=points[index];
      state.ui.historyPointField=field; state.ui.historyPointId=point.id;
      renderTrendHeadline(field,points,anchors);
      buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(index===i)));
      container.querySelectorAll('[data-plot-point]').forEach((group,i)=>group.classList.toggle('is-selected',index===i));
      const readout=container.querySelector('[data-selected-measurement]');
      readout.setAttribute('aria-live',preview?'off':'polite');
      readout.innerHTML = `<span>${escapeHtml(Reading.collectionDateLabel(point.date))}</span><strong>${fmtSmart(point.value)} <small>${escapeHtml(displayUnit(point.unit))}</small></strong><small>${escapeHtml(point.laboratory || "Laboratorio no informado")}</small>`;
      positionPlotInspector(container.querySelector('.history-plot'),geometry,index,localeDate(point.date),fmtSmart(point.value),displayUnit(point.unit));
    };
    buttons.forEach((button,index)=>{
      button.addEventListener('click',()=>selectPoint(index));
      button.addEventListener('focus',()=>selectPoint(index));
      button.addEventListener('keydown',event=>{
        let next=event.key==='ArrowLeft'?index-1:event.key==='ArrowRight'?index+1:event.key==='Home'?0:event.key==='End'?buttons.length-1:null;
        if(next!=null){event.preventDefault();buttons[Math.max(0,Math.min(buttons.length-1,next))].focus();}
      });
    });
    container.querySelector('[data-open-point-exam]').addEventListener('click',()=>{loadHistoryEntry(points[activeIndex].id);routeTo('inicio');});
    Plots.bindInspection(container.querySelector('.history-plot'),geometry.points,width,selectPoint,()=>activeIndex);
    selectPoint(selected);
  }

  function historyMeasurementText(point) {
    if (!point) return "Sin valor confirmado";
    const value = point.limited ? point.printedValue || 'Límite no especificado' : fmtSmart(point.value);
    return `${value} ${displayUnit((point.limited ? point.printedUnit : '') || point.unit)}`.trim();
  }

  function historyComparisonRows(from, to) {
    if (!from || !to) return [];
    return INPUT_KEYS.map(field => {
      const before = Workflow.measurement(from, field);
      const after = Workflow.measurement(to, field);
      if (!before && !after) return null;
      const reason = Workflow.comparisonReason(before, after);
      return {field,before,after,reason,delta:reason?null:after.value-before.value};
    }).filter(Boolean);
  }

  function renderHistoryComparison() {
    const fromId = $("#historyCompareFrom")?.value;
    const toId = $("#historyCompareTo")?.value;
    const from = state.history.find(item => item.id === fromId);
    const to = state.history.find(item => item.id === toId);
    const container = $("#historyComparison");
    const valid = Boolean(from && to && from.id!==to.id);
    if ($("#historyComparisonTools")) $("#historyComparisonTools").hidden = !valid;
    if ($("#historyComparisonMethod")) $("#historyComparisonMethod").hidden = !valid;
    setText("#historyComparisonCount", "");
    if (!container || !from || !to || from.id === to.id) {
      if (container) container.innerHTML = "<p>Elige dos exámenes distintos para compararlos.</p>";
      return;
    }
    const all = historyComparisonRows(from,to);
    const query = $("#historyComparisonSearch")?.value || "";
    const hideEqual = $("#historyHideEqual")?.checked;
    const first=all.filter(r=>r.before&&!r.after).length;
    const added=all.filter(r=>r.after&&!r.before).length;
    const aligned=all.filter(r=>r.delta!==null);
    const facts=`${aligned.length} comparables · ${aligned.filter(r=>r.delta!==0).length} con cambios · ${added} solo en el final · ${first} solo en el inicial`;
    const changes = all.filter(row => matchesMarkerSearch(row.field,query) && (!hideEqual || row.delta!==0));
    setText("#historyComparisonCount", changes.length===all.length ? plural(all.length,'resultado','resultados') : `${changes.length} de ${all.length} resultados`);
    if (!changes.length) {
      container.innerHTML = `<div class="history-comparison-empty"><h3>${all.length?'No hay coincidencias con estos filtros':'No hay resultados confirmados para comparar'}</h3><p>${all.length?'Prueba otro nombre o vuelve a mostrar todos los valores.':'Los valores deben estar confirmados en al menos uno de estos exámenes.'}</p>${all.length?'<button type="button" class="button button-secondary" data-clear-history-filters>Mostrar todos</button>':''}</div>`;
      return;
    }
    const flagAt=(exam,key)=>{
      const r=exam.labReferences?.[key];
      if(!r)return '';
      const mark=r.flag==='H'?'Alto':r.flag==='L'?'Bajo':r.flag?'Marcado':'';
      return `<small class="pair-lab">${escapeHtml([r.texto,mark].filter(Boolean).join(' · '))}</small>`;
    };
    container.innerHTML = `<p class="series-headline">${facts}</p><table class="history-comparison-table" role="table"><caption class="sr-only">Valores del examen inicial y final, diferencia observada y límites de comparación. El nombre abre su evolución.</caption><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Resultado</th><th scope="col" role="columnheader">Inicial<small>${escapeHtml(Reading.collectionDateLabel(from.labDate))}</small></th><th scope="col" role="columnheader">Final<small>${escapeHtml(Reading.collectionDateLabel(to.labDate))}</small></th><th scope="col" role="columnheader">Diferencia</th></tr></thead><tbody role="rowgroup">` +
      changes.map(change => `<tr role="row" data-comparison-field="${change.field}"><th scope="row" role="rowheader"><button type="button" data-view-history-field="${change.field}">${escapeHtml(bioSpec(change.field).label)}<span class="sr-only">. Ver evolución</span></button></th>` +
        `<td role="cell" data-comparison-cell="before"><span class="comparison-cell-label" aria-hidden="true">Inicial</span><span>${escapeHtml(historyMeasurementText(change.before))}${flagAt(from,change.field)}</span></td><td role="cell" data-comparison-cell="after"><span class="comparison-cell-label" aria-hidden="true">Final</span><span>${escapeHtml(historyMeasurementText(change.after))}${flagAt(to,change.field)}</span></td>` +
        `<td role="cell" data-comparison-cell="delta"><span class="comparison-cell-label" aria-hidden="true">Diferencia</span><strong>${change.delta==null?'Sin comparación':change.delta===0?'Sin cambio':`${change.delta>0?'+':''}${fmtSmart(change.delta)} ${escapeHtml(displayUnit(change.before.unit))}`}</strong>${change.delta!==null&&change.before.value>0&&Math.abs(change.delta/change.before.value)>=.0005?`<small>${change.delta>0?'+':''}${fmt(change.delta*100/change.before.value)} %</small>`:''}${change.reason?`<small>${escapeHtml(change.reason)}</small>`:''}</td></tr>`).join("") + `</tbody></table>`;
  }

  function renderHistory() {
    const gate = $("#historyGate");
    const dashboard = $("#historyDashboard");
    const comparison = $("#historyComparisonPanel");
    const empty = $("#historyEmpty");
    if (!gate || !dashboard) return;
    const historyAvailable = state.history.length>0 || state.consent.storage || Boolean(exampleCase);
    gate.hidden = historyAvailable;
    dashboard.hidden = !historyAvailable || !state.history.length;
    ["#exportHistoryBtn","#clearHistoryBtn"].forEach(selector=>{if($(selector))$(selector).disabled=!state.history.length;});
    if (!historyAvailable) {
      if (comparison) comparison.hidden = true;
      if (empty) empty.hidden = true;
      if ($("#clockTrendPanel")) $("#clockTrendPanel").hidden = true;
      desk?.history();
      return;
    }
    setText("#historyCount", String(state.history.length));
    const timeline = $("#historyTimeline");
    if (timeline) {
      timeline.innerHTML = state.history.map(entry => {
        const active = entry.id === state.ui.analysisId;
        const total = Reading.confirmedCounts(entry.biomarkers,entry.supplementary).total;
        return `<li class="${active ? "is-active" : ""}"><button type="button" data-history-entry="${entry.id}" aria-pressed="${active}">` +
          `<strong>${escapeHtml(Reading.collectionDateLabel(entry.labDate))}</strong><span>${escapeHtml(String(entry.profile.ageYears))} años al tomar la muestra</span>` +
          `<small>${total} resultados${active ? " · Examen abierto" : ""}</small></button></li>`;
      }).join("");
    }
    if (empty) empty.hidden = state.history.length > 0;
    if ($("#saveFirstAnalysisBtn")) $("#saveFirstAnalysisBtn").hidden = !state.derived;
    if ($("#historyEmptyAdd")) $("#historyEmptyAdd").hidden = Boolean(state.derived);
    setText("#historyEmptyMessage", state.derived ? 'Puedes guardar el examen abierto en este navegador. Cuando añadas otro, podrás comparar sus valores.' : 'Añade y confirma un examen para iniciar tu historial.');
    if (comparison) comparison.hidden = state.history.length < 2;
    const select = $("#historyBiomarkerSelect");
    if (select) {
      const fields = INPUT_KEYS.filter(field=>state.history.some(entry=>Workflow.measurement(entry,field)));
      if (!fields.includes(state.ui.selectedHistoryBiomarker) && fields.length) state.ui.selectedHistoryBiomarker=fields[0];
      const groups = Object.keys(SYSTEMS).concat('additional');
      select.innerHTML = groups.map(group=>{
        const members=fields.filter(field=>(bioSpec(field).primarySystem||'additional')===group);
        return members.length?`<optgroup label="${escapeHtml(group==='additional'?'Resultados adicionales':systemLabel(group))}">${members.map(field=>`<option value="${field}">${escapeHtml(bioSpec(field).label)}</option>`).join('')}</optgroup>`:'';
      }).join('');
      select.value = state.ui.selectedHistoryBiomarker;
    }
    const optionHtml = state.history.map(entry =>
      `<option value="${entry.id}">${escapeHtml(Reading.collectionDateLabel(entry.labDate))}</option>`
    ).join("");
    ["#historyCompareFrom", "#historyCompareTo"].forEach((selector, index) => {
      const element = $(selector);
      if (!element) return;
      const previous = element.value;
      element.innerHTML = optionHtml;
      if (state.history.some(entry => entry.id === previous)) element.value = previous;
      else if (state.history.length) element.selectedIndex = index === 0 ? 0 : state.history.length - 1;
    });
    drawHistoryChart(state.ui.selectedHistoryBiomarker);
    renderHistoryComparison();
    renderClockTrends();
    desk?.history();
    $$("#historyTimeline [data-history-entry]").forEach(button => {
      button.addEventListener("click", () => loadHistoryEntry(button.dataset.historyEntry));
    });
  }

  /* ------------------------------------------------------------------------
     Edad biológica en el tiempo (plataforma-v2): un gráfico por reloj, en el
     orden del registro (PhenoAge primero), nunca combinados. Cada punto es un
     examen guardado en el historial, ubicado en su fecha de toma. Chrona Age va
     marcado como investigacional. Fuera de los límites del modelo («<20»,
     «>90») el punto no se dibuja: se informa como texto.
     ------------------------------------------------------------------------ */
  function clockTrendPoints(clock) {
    return state.history.map(entry => {
      const summary = clockSummary(clock, entry.derived);
      const result = clockResult(clock, entry.derived);
      const available = clockAvailable(summary);
      const outside = available && clockOutsidePresentation(clock, result);
      return {
        date: entry.labDate,
        value: available && !outside ? finite(summary.result) : null,
        display: available && outside ? String(result?.[clock.result.display] ?? "") : null,
        age: finite(entry.derived?.age ?? entry.profile?.ageYears),
        version: entry.derived?.analysis_versions?.clocks?.[clock.id] || null,
        comparisonKey: Workflow.clockComparisonKey(entry, clock)
      };
    }).filter(point => point.date && Number.isFinite(Date.parse(point.date+"T12:00:00Z")))
      .sort((a,b)=>a.date.localeCompare(b.date));
  }

  function positionPlotInspector(plot,geometry,index,date,value,unit) {
    const x=geometry.points[index].x;
    const cursor=plot.querySelector('.plot-crosshair');
    if(cursor){cursor.setAttribute('x1',x);cursor.setAttribute('x2',x);}
    const inspector=plot.querySelector('.plot-inspector');
    if(!inspector)return;
    const percent=x/geometry.width*100;
    inspector.innerHTML=`<span>${escapeHtml(date)}</span><strong>${escapeHtml(value)} <small>${escapeHtml(unit)}</small></strong>`;
    inspector.style.left=Math.max(0,Math.min(plot.clientWidth-inspector.offsetWidth,percent/100*plot.clientWidth-inspector.offsetWidth/2))+'px';
  }

  function clockTrendSvg(clock, points, width = 700) {
    const geometry = Plots.clockTimelineGeometry(points,width);
    if (!geometry) return `<div class="empty-state"><p>Sin valores calculados en el historial.</p></div>`;
    const {height,margin,plotHeight,low,high} = geometry;
    const coord = n=>n.toFixed(2);
    const y = v=>margin.top+(high-v)/(high-low)*plotHeight;
    const selected = clockSelectedPoint(clock,points);
    const ticks=geometry.ticks;
    const drawLine=historyTrendPolicy(points.filter(p=>p.value!=null).length).drawLine;
    return `<svg class="clock-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(clock.name)} en el tiempo, en años. La línea punteada representa la edad cronológica.">` +
      ticks.map(tick=>`<line class="grid" x1="${margin.left}" x2="${width-margin.right}" y1="${coord(y(tick))}" y2="${coord(y(tick))}"/><text class="axis" x="${margin.left-10}" y="${coord(y(tick)+4)}" text-anchor="end">${escapeHtml(Plots.axisFormat(tick))}</text>`).join("") +
      `<line class="plot-crosshair" x1="${coord(geometry.points[selected].x)}" x2="${coord(geometry.points[selected].x)}" y1="${margin.top}" y2="${margin.top+plotHeight}"/>` +
      geometry.dateIndices.map(index=>`<text class="axis" x="${coord(geometry.points[index].x)}" y="${margin.top+plotHeight+25}" text-anchor="${index===0?'start':index===points.length-1?'end':'middle'}">${escapeHtml(points[index].date.split('-').reverse().slice(0,2).join('/'))}</text>`).join("") +
      points.slice(1).map((point,index)=>{
        const prev=points[index],a=geometry.points[index],b=geometry.points[index+1];
        return (a.ageY!=null&&b.ageY!=null ? `<polyline class="age-line" vector-effect="non-scaling-stroke" points="${coord(a.x)},${coord(a.ageY)} ${coord(b.x)},${coord(b.ageY)}"/>` : "") +
          (drawLine && point.value!=null && prev.value!=null && point.comparisonKey && point.comparisonKey===prev.comparisonKey ? `<polyline class="clock-line" vector-effect="non-scaling-stroke" points="${coord(a.x)},${coord(a.y)} ${coord(b.x)},${coord(b.y)}"/>` : "");
      }).join("") +
      points.map((point,index)=>{
        const pos=geometry.points[index];
        return (pos.ageY!=null ? `<circle class="age-dot" cx="${coord(pos.x)}" cy="${coord(pos.ageY)}" r="3"/>` : "") +
          (pos.y!=null ? `<g class="clock-point${index===selected?' is-selected':''}" data-clock-dot="${index}"><circle class="clock-point-halo" cx="${coord(pos.x)}" cy="${coord(pos.y)}" r="10"/><circle class="clock-dot" cx="${coord(pos.x)}" cy="${coord(pos.y)}" r="4.5"><title>${escapeHtml(localeDate(point.date))}: ${fmt(point.value,clock.result.decimals)} años</title></circle></g>` : "");
      }).join("") + `</svg>`;
  }

  function clockSelectedPoint(clock, points) {
    const selected = points.findIndex(p=>p.date===state.ui.clockPointDates?.[clock.id]);
    return selected<0 ? points.length-1 : selected;
  }

  function clockPointReadingHtml(clock,point) {
    if (!point) return "";
    const value=point.display || (point.value==null ? "Sin cálculo" : fmt(point.value,clock.result.decimals));
    return `<div class="clock-point-reading" aria-live="polite" aria-atomic="true"><span>${escapeHtml(localeDate(point.date))}</span>` +
      `<strong>${escapeHtml(value)}${point.value!=null||point.display ? ' <small>años</small>' : ''}</strong>` +
      `<span>Edad al tomar la muestra: ${point.age==null?'no disponible':escapeHtml(fmtSmart(point.age))+' años'}</span>` +
      (point.display ? `<p class="signal-warning">${escapeHtml(clock.out_of_range_warning || 'Fuera de los límites del modelo. No se representa como una edad exacta.')}</p>` : "") + `</div>`;
  }

  function clockTrendPlotHtml(clock,points,width=700) {
    const selected=clockSelectedPoint(clock,points);
    return `<div class="history-plot-meta"><span>Años</span><span>${escapeHtml(localeDate(points[0]?.date))} a ${escapeHtml(localeDate(points.at(-1)?.date))}</span></div>` +
      `<div class="clock-plot">${clockTrendSvg(clock,points,width)}<div class="plot-inspector" aria-hidden="true"></div></div>` +
      `<div class="history-plot-key"><span><i></i>Estimación de este método</span><span><i class="key-chronological"></i>Edad cronológica</span></div>` +
      `<p class="history-plot-hint">Recorre el gráfico o elige una fecha.</p>` +
      `<div class="clock-date-controls" role="group" aria-label="Exámenes de ${escapeHtml(clock.name)}">` +
      points.map((point,index)=>`<button type="button" data-clock-point="${index}" aria-pressed="${index===selected}" aria-label="${escapeHtml(localeDate(point.date))}: ${escapeHtml(point.display || (point.value==null?'Sin cálculo':fmt(point.value,clock.result.decimals)+' años'))}">${escapeHtml(localeDate(point.date))}</button>`).join("") + `</div>` + clockPointReadingHtml(clock,points[selected]);
  }

  function clockTrendCardHtml(clock) {
    const points = clockTrendPoints(clock);
    const shown = points.filter(point => point.value != null);
    const outside = points.filter(point => point.display);
    const latest = points.at(-1);
    const first = points[0];
    const change = points.length>=2 && first.value!=null && latest.value!=null && first.comparisonKey && points.every(point=>point.value!=null && point.comparisonKey===first.comparisonKey)
      ? latest.value-first.value : null;
    const investigational = clock.tag_style === "investigational";
    return `<article class="clock-trend-card${investigational ? " is-investigational" : ""}" data-clock-trend="${escapeHtml(clock.id)}" tabindex="-1">` +
      `<header><div><span class="method-tag is-${escapeHtml(clock.tag_style)}">${escapeHtml(clock.tag)}</span>` +
      `<h3>${escapeHtml(clock.name)}</h3><p>${escapeHtml(clockPlainLead(clock))}</p></div>` +
      `<div class="clock-latest"><span>Último examen · ${escapeHtml(localeDate(latest?.date))}</span>` +
      `<strong>${escapeHtml(latest?.display || (latest?.value!=null ? fmt(latest.value,clock.result.decimals) : "Sin cálculo"))}` +
      `${latest?.value!=null||latest?.display ? `<small> ${escapeHtml(clock.value_unit || "años")}</small>` : ""}</strong></div></header>` +
      `<div class="clock-plot-host">${clockTrendPlotHtml(clock,points)}</div>` +
      Evidence.alternative(clock.name, ["Fecha", "Edad del reloj (años)", "Edad cronológica (años)"], points.map(point => [Reading.collectionDateLabel(point.date), point.display || fmtSmart(point.value), fmtSmart(point.age)])) +
      `<p class="tiny-note">${shown.length} de ${points.length} exámenes con cálculo representable` +
      (change != null ? ` · cambio observado entre el primero y el último: ${change >= 0 ? "+" : ""}${fmt(change, clock.result.decimals)} años` : "") +
      (outside.length ? ` · ${outside.length} fuera de los límites del modelo (${escapeHtml(outside.map(point => point.display).join(", "))})` : "") +
      `.</p><p class="tiny-note">Cada punto conserva su cálculo original. Solo conectamos estimaciones cuando se puede comprobar que usan el mismo método y referencias.</p>` +
      (investigational ? `<p class="review-flag">Investigacional: señal de riesgo expresada en años, validación interna; no es un diagnóstico.</p>` : "") + `</article>`;
  }

  function refreshClockPlots() {
    const panel=$("#clockTrendPanel");
    if (!panel?.open || !panel.getClientRects().length) return;
    clockList().forEach(clock=>{
      const card=panel.querySelector(`[data-clock-trend="${clock.id}"]`);
      const host=card?.querySelector('.clock-plot-host');
      if (!host) return;
      const points=clockTrendPoints(clock);
      const focused=host.contains(document.activeElement) ? document.activeElement.dataset.clockPoint : null;
      const scale=parseFloat(getComputedStyle(document.documentElement).fontSize)/16;
      const width=Math.max(140,host.clientWidth/scale);
      const geometry=Plots.clockTimelineGeometry(points,width);
      host.innerHTML=clockTrendPlotHtml(clock,points,width);
      const controls=[...host.querySelectorAll('[data-clock-point]')];
      const choose=(index,preview=false)=>{
        state.ui.clockPointDates ||= {};
        state.ui.clockPointDates[clock.id]=points[index].date;
        controls.forEach((control,i)=>control.setAttribute('aria-pressed',String(i===index)));
        host.querySelectorAll('[data-clock-dot]').forEach(dot=>dot.classList.toggle('is-selected',Number(dot.dataset.clockDot)===index));
        const next=document.createElement('template');
        next.innerHTML=clockPointReadingHtml(clock,points[index]);
        const reading=host.querySelector('.clock-point-reading');
        reading.setAttribute('aria-live',preview?'off':'polite');
        reading.innerHTML=next.content.firstElementChild.innerHTML;
        if(geometry)positionPlotInspector(host.querySelector('.clock-plot'),geometry,index,localeDate(points[index].date),points[index].display || (points[index].value==null?'Sin cálculo':fmt(points[index].value,clock.result.decimals)),points[index].value!=null||points[index].display?'años':'');
      };
      controls.forEach((button,index)=>{
        button.addEventListener('click',()=>choose(index));
        button.addEventListener('keydown',event=>{
          const next=event.key==='ArrowRight'?Math.min(index+1,controls.length-1):event.key==='ArrowLeft'?Math.max(0,index-1):event.key==='Home'?0:event.key==='End'?controls.length-1:null;
          if(next!=null){event.preventDefault();choose(next);controls[next].focus();}
        });
      });
      if(geometry)Plots.bindInspection(host.querySelector('.clock-plot'),geometry.points,width,choose,()=>clockSelectedPoint(clock,points));
      if(points.length)choose(clockSelectedPoint(clock,points));
      if(focused!=null)controls[Number(focused)]?.focus({preventScroll:true});
    });
  }

  function renderClockTrends() {
    const panel = $("#clockTrendPanel");
    const grid = $("#clockTrendGrid");
    if (!panel || !grid) return;
    const clocks = clockList();
    panel.hidden = state.history.length === 0 || clocks.length === 0;
    if (panel.hidden) return;
    grid.innerHTML = clocks.map(clockTrendCardHtml).join("");
    refreshClockPlots();
  }

  function loadHistoryEntry(entryId, options = {}) {
    const entry = state.history.find(item => item.id === entryId);
    if (!entry) return;
    intake?.park();releaseSessionPdfs();
    state.pdfSources = [];
    state.derived = deepClone(entry.derived);
    state.ui.analysisId = entry.id;
    state.profile = Object.assign(createInitialState().profile, deepClone(entry.profile), {labDate: entry.labDate});
    state.labReferences = deepClone(entry.labReferences || {});
    state.inputEvidence = deepClone(entry.inputEvidence || {});
    state.extraction = emptyExtraction();
    state.pdfReview = emptyPdfReview();
    state.supplementary = deepClone(entry.supplementary || createBiomarkerState(SUPPLEMENTARY_KEYS));
    renderPdfDemographics();
    state.biomarkers = createBiomarkerState();
    Object.keys(state.biomarkers).forEach(field => {
      if (entry.biomarkers?.[field]) state.biomarkers[field] = deepClone(entry.biomarkers[field]);
    });
    if ($("#labDate")) $("#labDate").value = entry.labDate;
    setText("#activeProfileLabel", entry.profile?.label || "Análisis");
    renderAllResults();
    renderEditors();
    renderCoverageLive();
    if (!options.silent) showToast(`Examen del ${localeDate(entry.labDate)} abierto.`);
  }

  function consultationData() {
    if (!state.derived) return null;
    const rows = allBiomarkerRows().filter(row => row.value != null);
    const clocks = clockList().map(clock => consultationClock(clock, state.derived));
    const unavailable = clocks
      .filter(item => item.status !== "disponible")
      .map(item => `${item.name}: ${item.unavailable}`);
    return {
      ...(exampleCase ? {synthetic: true, exampleId: exampleCase.id} : {}),
      generatedAt: timestamp(),
      profile: deepClone(state.profile),
      coverage: deepClone(state.derived.coverage),
      biomarkers: rows,
      supplementaryBiomarkers: supplementaryRows().filter(row => row.value != null),
      inputEvidence: Object.fromEntries(Object.entries(state.inputEvidence || {}).filter(([field]) => bioItem(field)?.confirmed)),
      laboratoryReferences: deepClone(state.labReferences || {}),
      systems: deepClone(state.derived.systems),
      clocks,
      phenoage: deepClone(state.derived.phenoage),
      chrona: deepClone(state.derived.chrona),
      chrona_age: deepClone(state.derived.chrona_age),
      unavailable,
      highlights: consultationHighlights(),
      questions: consultationQuestionPlan().selected
    };
  }

  function consultationDraftKey() {
    return state.ui.analysisId || JSON.stringify([state.profile.id,state.profile.labDate]);
  }

  function consultationQuestionPlan() {
    const personal = personalQuestions();
    const general = PlatformData.consultationQuestions;
    const defaults = personal.length ? personal.slice(0,2).concat(general.slice(0,1)) : general.slice(0,3);
    return Consultation.questionPlan(personal.concat(general), state.ui.consultationDrafts?.[consultationDraftKey()], defaults);
  }

  function consultationQuestionDraft() {
    const drafts = state.ui.consultationDrafts ||= {};
    const key = consultationDraftKey();
    return drafts[key] ||= {selected: consultationQuestionPlan().selected, custom: []};
  }

  function renderConsultationQuestions(updateOptions = true) {
    const plan = consultationQuestionPlan();
    const questions = $("#consultationQuestions");
    if (questions) questions.innerHTML = plan.selected.map(item => `<li>${escapeHtml(item)}</li>`).join("");
    if ($("#consultationQuestionsEmpty")) $("#consultationQuestionsEmpty").hidden = Boolean(plan.selected.length);
    setText("#consultationQuestionCount", `${plan.selected.length} ${plan.selected.length===1?'pregunta':'preguntas'} en tu resumen`);
    const options = $("#consultationQuestionOptions");
    if (options && updateOptions) options.innerHTML = plan.options.map((item,index) =>
      `<label class="summary-question-option"><input type="checkbox" data-consultation-question="${index}"${item.selected?' checked':''}><span>${escapeHtml(item.text)}${item.custom?'<small>Tu pregunta</small>':''}</span></label>`
    ).join("");
  }

  /**
   * Lo destacado del resumen: resultados fuera de la mitad central o de los límites
   * del grupo y resultados marcados por el laboratorio. Usa los niveles ya calculados.
   */
  function consultationHighlights() {
    return allBiomarkerRows().concat(supplementaryRows())
      .filter(row => row.value != null)
      .map(row => ({row, level: biomarkerLevel(row), labFlag: state.labReferences?.[row.field]?.flag || null}))
      .filter(item => item.level.key === "outrange" || item.level.key === "suboptimal" || item.labFlag)
      .sort((a, b) => {
        const ra = alterationRank(a.row), rb = alterationRank(b.row);
        if (Boolean(b.labFlag) !== Boolean(a.labFlag)) return b.labFlag ? 1 : -1;
        for (let index = 0; index < ra.length; index += 1) if (ra[index] !== rb[index]) return ra[index] - rb[index];
        return 0;
      })
      .map(({row, level, labFlag}) => ({
        field: row.field,
        label: bioSpec(row.field)?.label || row.field,
        value: row.value,
        unit: row.unit || bioSpec(row.field)?.unit || "",
        level: level.key,
        levelLabel: level.label,
        laboratoryFlag: labFlag ? (LAB_FLAG_TEXT[labFlag] || `marca del laboratorio: ${labFlag}`) : null
      }));
  }

  /** Preguntas con los propios resultados; plantillas sin interpretación clínica. */
  function personalQuestions() {
    const highlights = consultationHighlights();
    const strong = highlights.filter(item => item.level === "outrange" || item.laboratoryFlag).slice(0, 4);
    const questions = strong.map(item => {
      const result = `${item.label} (${fmtSmart(item.value)} ${displayUnit(item.unit)})`;
      return item.laboratoryFlag
        ? `Mi resultado de ${result} aparece ${item.laboratoryFlag}. ¿Qué significa en mi caso?`
        : `Mi resultado de ${result} está ${item.levelLabel.toLocaleLowerCase("es")}. ¿Qué aporta esta comparación en mi caso?`;
    });
    const rest = highlights.filter(item => !strong.includes(item)).map(item => item.label);
    if (rest.length) {
      const names = rest.length > 4 ? `${rest.slice(0, 4).join(", ")} y ${rest.length - 4} más` : rest.join(", ");
      questions.push(`Algunos resultados quedan fuera de la mitad central del grupo (${names}). ¿Alguno merece atención?`);
    }
    return questions;
  }

  /**
   * Un sistema cuenta como "con patrón alterado" si el propio backend lo
   * etiquetó así en `label_state`: quedó fuera de la banda de referencia
   * empírica o fuera de un criterio clínico respaldado. No se define ningún
   * umbral nuevo aquí.
   */
  function alteredSystems(systems) {
    return (systems || []).filter(system =>
      system.label_state === "outside_reference" ||
      system.label_state === "outside_established_target");
  }

  function renderSpecialtySuggestions(data) {
    const container = $("#consultationSpecialties");
    const section = $("#consultationSpecialtySection");
    if (!container || !section) return;
    const altered = alteredSystems(data.systems);
    const map = PlatformData.systemSpecialtyMap || {};
    const disclaimer = PlatformData.specialtyDisclaimer;

    if (!altered.length) {
      container.innerHTML =
        `<p class="specialty-empty">En este análisis ningún sistema quedó con un patrón alterado, ` +
        `así que no hay un hallazgo que sugiera consultar una especialidad puntual. ` +
        `${escapeHtml(disclaimer)}</p>`;
      return;
    }

    container.innerHTML = altered.map(system => {
      const entry = map[system.id];
      if (!entry) return "";
      const reason = system.label_state === "outside_reference"
        ? "quedó con valores fuera de la banda de referencia"
        : "quedó con valores fuera de un criterio clínico respaldado";
      return `<article class="specialty-card">` +
        `<header><strong>${escapeHtml(systemLabel(system.id))}</strong>` +
        `<span>${escapeHtml(systemStatusText(system))}</span></header>` +
        `<p class="specialty-reason">Aparece aquí porque ${escapeHtml(reason)}.</p>` +
        `<ul class="specialty-list">${entry.specialties.map(name =>
          `<li>${escapeHtml(name)}</li>`).join("")}</ul>` +
        `</article>`;
    }).join("") +
      `<p class="specialty-disclaimer">${escapeHtml(disclaimer)}</p>` +
      `<p class="review-flag">Tabla de especialidades en borrador · pendiente de revisión clínica</p>`;
  }

  /**
   * "Qué dice la literatura". Sección SEPARADA de la de especialidades: misma
   * fuente de sistemas alterados, distinto contenido y distinto disclaimer.
   * El disclaimer obligatorio va siempre visible junto a la sección, no solo
   * en el pie del documento.
   */
  function renderLiterature(data) {
    const container = $("#consultationLiterature");
    if (!container) return;
    const altered = alteredSystems(data.systems);
    const map = PlatformData.systemLiterature || {};
    const disclaimer = PlatformData.literatureDisclaimer;
    const scope = PlatformData.literatureScopeNote;

    if (!altered.length) {
      container.innerHTML =
        `<p class="literature-empty">En este análisis ningún sistema quedó con un patrón alterado, ` +
        `así que no se muestra ninguna línea general de la literatura.</p>` +
        `<p class="literature-disclaimer">${escapeHtml(disclaimer)}</p>`;
      return;
    }

    container.innerHTML =
      `<p class="literature-scope">${escapeHtml(scope)}</p>` +
      altered.map(system => {
        const entry = map[system.id];
        if (!entry) return "";
        return `<article class="literature-card">` +
          `<header><strong>${escapeHtml(systemLabel(system.id))}</strong>` +
          `<span class="literature-bodies">${escapeHtml(entry.bodies)}</span></header>` +
          `<p>${escapeHtml(entry.summary)}</p>` +
          (entry.verifiableInRepo
            ? `<p class="literature-verified"><b>Verificable en esta plataforma.</b> ${escapeHtml(entry.verifiedNote)}</p>`
            : `<p class="literature-unverified"><b>Sin documento en esta plataforma.</b> La sociedad se nombra solo como orientación de dónde buscar; aquí no hay ningún contenido suyo con el que contrastar.</p>`) +
          `</article>`;
      }).join("") +
      `<p class="literature-disclaimer">${escapeHtml(disclaimer)}</p>` +
      `<p class="review-flag">Resúmenes de literatura en borrador · pendientes de revisión clínica</p>`;
  }

  function renderConsultation() {
    const data = consultationData();
    if ($("#consultationSummary")) $("#consultationSummary").hidden = !data;
    if ($("#consultationEmpty")) $("#consultationEmpty").hidden = Boolean(data);
    if ($("#summaryExportActions")) $("#summaryExportActions").hidden = !data;
    setText("#summaryExportStatus", "");
    ["#copySummaryBtn", "#exportTxtBtn", "#exportJsonBtn", "#printSummaryBtn"].forEach(selector => { if ($(selector)) $(selector).disabled = !data; });
    const fallback = $("#summaryCopyFallback");
    if (fallback) fallback.hidden = true;
    if ($("#summaryCopyText")) $("#summaryCopyText").value = "";
    if (!data) return;
    const referenceLabel = data.profile.sex === "female" ? "Femenina" : "Masculina";
    const counts=Reading.rowCounts(data.biomarkers,data.supplementaryBiomarkers);
    setText("#consultationPersonName", data.profile.label);
    const profile = $("#consultationProfile");
    if (profile) {
      profile.innerHTML = `<div><span>Fecha de toma</span><strong>${escapeHtml(Reading.collectionDateLabel(data.profile.labDate))}</strong></div>` +
        `<div><span>Laboratorio</span><strong>${escapeHtml(Reading.laboratoryLabel(data.inputEvidence)||'No registrado')}</strong></div>` +
        `<div><span>Resultados confirmados</span><strong>${counts.total}</strong>${counts.additional?`<small>${counts.core} del panel principal · ${counts.additional} adicionales</small>`:''}</div>` +
        `<div><span>Referencia</span><strong>${referenceLabel} · ${fmtSmart(data.profile.ageYears)} años</strong></div>`;
    }
    const biomarkers = $("#consultationBiomarkers");
    if (biomarkers) biomarkers.innerHTML = data.biomarkers.map(row => consultationRowHtml(row, data)).join("");
    const supplementary = $("#consultationSupplementary");
    const supplementarySection = $("#consultationSupplementarySection");
    if (supplementarySection) supplementarySection.hidden = !data.supplementaryBiomarkers.length;
    if (supplementary) supplementary.innerHTML = data.supplementaryBiomarkers.map(row => consultationRowHtml(row, data)).join("");
    const systems = $("#consultationSystems");
    if (systems) {
      systems.innerHTML = data.systems.map(system =>
        `<article><h3>${escapeHtml(systemLabel(system.id))}</h3><p>${escapeHtml(systemStatusText(system))}</p>` +
        `<p>${(system.contributors || []).map(row => `${BIOMARKERS[row.field]?.label || row.field} ${row.percentile_label || ""}`).map(escapeHtml).join(" · ") || "Cobertura insuficiente"}</p></article>`
      ).join("");
    }
    const signals = $("#consultationSignals");
    if (signals) {
      signals.innerHTML = consultationSignalsHtml(data);
    }
    renderSpecialtySuggestions(data);
    renderLiterature(data);
    const unavailable = $("#consultationUnavailable");
    if (unavailable) {
      unavailable.innerHTML = data.unavailable.length
        ? data.unavailable.map(item => `<li>${escapeHtml(item)}</li>`).join("")
        : "<li>No hay cálculos secundarios bloqueados por datos faltantes.</li>";
    }
    renderConsultationQuestions();
    const groups = Consultation.groupHighlights(data.highlights);
    const highlights = $("#consultationHighlights");
    if (highlights) {
      highlights.innerHTML = groups.laboratory.length
        ? groups.laboratory.map(item => `<li><div><strong>${escapeHtml(item.label)}</strong><span>${escapeHtml(item.laboratoryFlag)}</span></div><b>${escapeHtml(fmtSmart(item.value))} <span>${escapeHtml(displayUnit(item.unit))}</span></b></li>`).join("")
        : `<li class="highlight-none">No hay marcas del laboratorio registradas. Puedes consultar los rangos disponibles en la tabla de resultados.</li>`;
    }
    setText("#consultationPopulationLabel", `Comparación poblacional · ${groups.population.length} ${groups.population.length===1?'resultado':'resultados'}`);
    if ($("#consultationPopulation")) $("#consultationPopulation").innerHTML = groups.population.map(item => `<li><strong>${escapeHtml(item.label)}</strong> ${escapeHtml(fmtSmart(item.value))} ${escapeHtml(displayUnit(item.unit))}<span>${escapeHtml(item.levelLabel)}</span></li>`).join("") || '<li class="highlight-none">No hay resultados fuera de la mitad central entre las comparaciones disponibles.</li>';
    const hasLab = [...data.biomarkers, ...data.supplementaryBiomarkers].some(row => data.laboratoryReferences?.[row.field]);
    $$(".summary-table-wrap").forEach(wrap => wrap.classList.toggle("has-no-lab-reference", !hasLab));
    if ($("#consultationNoLabNote")) $("#consultationNoLabNote").hidden = hasLab;
    setText("#consultationGeneratedAt", `Generado en CHRONA · ${new Date(data.generatedAt).toLocaleString("es-CL")}`);
  }

  function consultationText() {
    const data = consultationData();
    if (!data) return "CHRONA\nSin informe abierto.\n";
    const lines = [
      "CHRONA · Resumen de análisis de sangre",
      "Para conversar con un profesional de salud. Las comparaciones no dicen si tienes una enfermedad.",
      "",
      `Perfil: ${data.profile.label}`,
      `Edad: ${data.profile.ageYears} años`,
      `Referencia: ${data.profile.sex === "female" ? "femenina" : "masculina"}`,
      `Fecha de laboratorio: ${data.profile.labDate || "sin fecha"}`,
      `Resultados confirmados: ${Reading.rowCounts(data.biomarkers,data.supplementaryBiomarkers).total}`,
      "",
      "MARCAS DEL LABORATORIO"
    ];
    if (data.synthetic) lines.splice(1, 0, `Resumen de ${exampleCase.personName}`);
    const groups = Consultation.groupHighlights(data.highlights);
    groups.laboratory.forEach(item => lines.push(`- ${item.label}: ${fmtSmart(item.value)} ${displayUnit(item.unit)} · ${item.laboratoryFlag}`));
    if (!groups.laboratory.length) lines.push("- No hay marcas del laboratorio registradas; esto no indica que todos los resultados estén dentro de sus rangos.");
    lines.push("", "COMPARACIÓN POBLACIONAL", "Estar fuera de la mitad central del grupo no equivale a estar fuera del rango del laboratorio ni a tener una enfermedad.");
    groups.population.forEach(item => lines.push(`- ${item.label}: ${fmtSmart(item.value)} ${displayUnit(item.unit)} · ${item.levelLabel}`));
    if (!groups.population.length) lines.push("- No hay resultados fuera de la mitad central entre las comparaciones disponibles.");
    lines.push("", "PREGUNTAS PARA TU CONSULTA");
    data.questions.forEach(item => lines.push(`- ${item}`));
    if (!data.questions.length) lines.push("- No seleccionaste preguntas para este resumen.");
    lines.push("", "RESULTADOS CONFIRMADOS");
    data.biomarkers.forEach(row => {
      lines.push(`- ${BIOMARKERS[row.field].label}: ${fmtSmart(row.value)} ${displayUnit(row.unit || BIOMARKERS[row.field].unit)} · ${percentileLabel(row, "sin percentil")}` +
        `${row.reference_provenance ? ` · ${provenanceText(row.reference_provenance)}` : ""}`);
      if (data.laboratoryReferences[row.field]?.texto) lines.push(`  Rango del laboratorio: ${consultationLabText(row, data)}`);
    });
    if (data.supplementaryBiomarkers.length) {
      lines.push("", "TIROIDES Y MICRONUTRIENTES · SUBGRUPO PROVISIONAL", "Fuera de los seis sistemas, la cobertura y el comparador.");
      data.supplementaryBiomarkers.forEach(row => lines.push(`- ${bioSpec(row.field).label}: ${fmtSmart(row.value)} ${displayUnit(row.unit || bioSpec(row.field).unit)} · ${percentileLabel(row, "sin percentil")}${data.laboratoryReferences[row.field]?.texto ? ` · Rango del laboratorio: ${consultationLabText(row, data)}` : ""}`));
    }
    lines.push("", "PATRONES POR SISTEMA");
    data.systems.forEach(system => {
      lines.push(`- ${systemLabel(system.id)}: ${systemStatusText(system)}`);
      (system.contributors || []).forEach(row => {
        lines.push(`  · ${BIOMARKERS[row.field]?.label || row.field}: ${percentileLabel(derivedRow(row.field) || row, "sin percentil")}`);
      });
    });
    lines.push("", "SEÑALES SECUNDARIAS · TRES RELOJES POR SEPARADO, NUNCA COMBINADOS");
    data.clocks.forEach(item => {
      lines.push(`- ${item.name}: ${item.status === "disponible"
        ? `${item.value} años · delta ${item.delta || "—"}`
        : `no disponible. ${item.unavailable}`}`);
      lines.push(`  Métrica: ${item.metric.display}${item.metric.detail ? ` · ${item.metric.detail}` : ""} Fuente: ${item.metric.source}`);
      if (item.metric.warning) lines.push(`  ${item.metric.warning}`);
      if (item.out_of_model_range_warning) lines.push(`  ${item.out_of_model_range_warning}`);
    });
    lines.push("", "CON QUIÉN CONVERSAR PRIMERO");
    const altered = alteredSystems(data.systems);
    if (!altered.length) {
      lines.push("- Ningún sistema quedó con un patrón alterado en este análisis.");
    } else {
      altered.forEach(system => {
        const entry = PlatformData.systemSpecialtyMap?.[system.id];
        if (!entry) return;
        lines.push(`- ${systemLabel(system.id)} (${systemStatusText(system)}): ${entry.specialties.join(" · ")}`);
      });
    }
    lines.push(`  ${PlatformData.specialtyDisclaimer}`);
    lines.push("  [Tabla de especialidades pendiente de revisión clínica]");
    lines.push("", "QUÉ DICE LA LITERATURA");
    if (!altered.length) {
      lines.push("- Ningún sistema quedó con un patrón alterado en este análisis.");
    } else {
      lines.push(`  ${PlatformData.literatureScopeNote}`);
      altered.forEach(system => {
        const entry = PlatformData.systemLiterature?.[system.id];
        if (!entry) return;
        lines.push(`- ${systemLabel(system.id)} — ${entry.bodies}`);
        lines.push(`  ${entry.summary}`);
        lines.push(entry.verifiableInRepo
          ? `  Verificable en esta plataforma: ${entry.verifiedNote}`
          : "  Sin documento en esta plataforma: la sociedad se nombra solo como orientación.");
      });
    }
    lines.push(`  ${PlatformData.literatureDisclaimer}`);
    lines.push("  [Resúmenes de literatura pendientes de revisión clínica]");
    lines.push("", "QUÉ NO SE PUDO CALCULAR");
    data.unavailable.forEach(item => lines.push(`- ${item}`));
    lines.push("", "Este documento organiza resultados confirmados y referencias poblacionales; no establece causas ni indica tratamientos.");
    return `${lines.join("\n")}\n`;
  }

  /**
   * Misma regla que el backend (chrona_ranges._find_band): edad en años
   * cumplidos y, si una banda ENS contiene la edad, gana sobre NHANES.
   */
  function referenceBand(field, sex, age) {
    const ranges = referenceSpec(field)?.ranges?.[sex] || [];
    const years = Math.floor(Number(age));
    const matches = ranges.filter(band => {
      const minimum = finite(band.age_min);
      const maximum = band.age_max == null ? Infinity : finite(band.age_max);
      return years >= minimum && years <= maximum;
    });
    return matches.find(band => band.source === ENS_SOURCE) || matches[0] || null;
  }

  function renderGenderComparison() {
    const field = $("#genderBiomarkerSelect")?.value || "hemoglobin";
    const container = $("#genderCompareChart");
    if (!container || !state.referenceData) return;
    const age = state.profile.ageYears || 45;
    const current = state.biomarkers[field]?.value;
    const fallback = referenceBand(field, state.profile.sex || "female", age)?.p50;
    const value = current == null ? fallback : current;
    const rows = ["female", "male"].map(sex => {
      const band = referenceBand(field, sex, age);
      if (!band) {
        return `<div class="gender-row ${sex}"><span>${sex === "female" ? "Referencia femenina" : "Referencia masculina"}</span>` +
          `<div class="quantile-ribbon unavailable"><p>Referencia no disponible</p></div><strong>—</strong></div>`;
      }
      const anchors = band.anchors || PERCENTILE_KEYS.reduce((result, key) => {
        result[key] = band[key];
        return result;
      }, {});
      const percentile = empiricalPercentile(anchors, value);
      const provenance = provenanceFromBand(referenceSpec(field), band);
      return `<div class="gender-row ${sex}"><span>${sex === "female" ? "Referencia femenina" : "Referencia masculina"} · ${escapeHtml(band.age_band)}` +
        `<small class="reference-provenance" data-provenance="${escapeHtml(provenance.state)}">${escapeHtml(provenanceText(provenance))}</small></span>` +
        `${quantileRibbon({anchors, value, reference_status: "within"}, true)}` +
        `<strong>P${fmt(percentile, 0)} · referencia ${band.source === ENS_SOURCE ? "ENS" : "NHANES"}</strong></div>`;
    });
    container.innerHTML = `<p class="gender-value">Mismo valor${current == null ? " (ejemplo: centro del grupo)" : ""}: <strong>${fmtSmart(value)} ${escapeHtml(displayUnit(BIOMARKERS[field].unit))}</strong></p>${rows.join("")}` +
      `<p class="tiny-note">Comparación descriptiva con anclas reales de la misma banda etaria.</p>` +
      Evidence.alternative("Comparación por sexo", ["Referencia", "Valor", "Percentil", "Procedencia"], ["female", "male"].map(sex => {
        const band = referenceBand(field, sex, age);
        return [sex === "female" ? "Femenina" : "Masculina", fmtSmart(value), band ? `P${fmt(empiricalPercentile(band.anchors || band, value), 0)}` : "Sin referencia", band?.source || "No disponible"];
      }));
  }

  function renderContexts() {
    const container = $("#femaleContextList");
    if (!container) return;
    container.innerHTML = Object.values(PlatformData.physiologicalContexts).map(context =>
      `<article><strong>${escapeHtml(context.label)}</strong><p>${escapeHtml(context.summary)}</p>` +
      `<small>${context.affectedBiomarkers.map(field => BIOMARKERS[field]?.label).filter(Boolean).map(escapeHtml).join(" · ")}</small></article>`
    ).join("");
  }

  function renderAllResults() {
    if (!state.derived) return;
    const counts=Reading.confirmedCounts(state.biomarkers,state.supplementary);
    const additional=counts.additional;
    setText("#coverageValue", counts.total);
    setText("#coverageText", `${state.derived.coverage.available} del panel principal` + (additional ? ` · ${additional} adicionales` : ""));
    if ($("#coverageBar")) $("#coverageBar").style.width = `${state.derived.coverage.pct}%`;
    renderBiomarkers();
    // The anatomical figure and its assets are only needed on the systems screen.
    if(normalizeRoute(window.location.hash)==="sistemas")renderSystems();
    renderSignals();
    renderMethod();
    renderConsultation();
    renderHistory();
    renderGenderComparison();
    renderHome();
    renderOpenExamContext();
    desk?.report();
  }

  async function analyze() {
    updateProfileFromForm();
    const error = $("#formError");
    if (error) error.textContent = "";
    ["#age", "#sex", "#labDate"].forEach(selector => { const field = $(selector); field?.removeAttribute("aria-invalid"); field?.removeAttribute("aria-describedby"); });
    $("#sex")?.setAttribute("aria-describedby", "sexHelp");
    if (!state.consent.investigational) {
      if (error) error.textContent = "Confirma que CHRONA no reemplaza una consulta, en «Antes de leer tu informe».";
      return;
    }
    if (intake?.blocked() || (intake&&!intake.compatible())) {
      if(error)error.textContent="Comprueba las fechas y los datos personales de las tomas antes de continuar.";
      $("#ownerCheck")?.focus();
      return;
    }
    if (Workflow.pdfSourceIssues(state.pdfSources).length) {
      if (error) error.textContent = "Quita los informes de otra toma o con datos incompatibles. No se pueden combinar cambiando la fecha global.";
      $("#pdfSources")?.focus();
      return;
    }
    if (state.profile.ageYears == null || state.profile.ageYears < 18 || state.profile.ageYears > 100) {
      if (error) error.textContent = "Ingresa una edad entre 18 y 100 años.";
      $("#age")?.setAttribute("aria-invalid", "true"); $("#age")?.setAttribute("aria-describedby", "formError"); $("#age")?.focus();
      return;
    }
    if (!state.profile.sex) {
      if (error) error.textContent = "Elige con qué grupo, femenino o masculino, se compara tu examen.";
      $("#sex")?.setAttribute("aria-invalid", "true"); $("#sex")?.setAttribute("aria-describedby", "formError sexHelp"); $("#sex")?.focus();
      return;
    }
    if (!state.profile.labDate) {
      if (error) error.textContent = "Ingresa la fecha del laboratorio.";
      $("#labDate")?.setAttribute("aria-invalid", "true"); $("#labDate")?.setAttribute("aria-describedby", "formError"); $("#labDate")?.focus();
      return;
    }
    if (state.pdfReview.active && !state.pdfReview.confirmed) {
      if (error) error.textContent = "Revisa y confirma la fecha del examen, la fecha de nacimiento, la edad y el sexo leídos del informe.";
      return;
    }
    const biomarkers = confirmedValues();
    if (!Object.keys(biomarkers).length) {
      if (error) error.textContent = "Confirma al menos un resultado de tu informe.";
      return;
    }
    const button = $("#analyze");
    const reviewed=state.biomarkers;
    const layout=$(".analysis-layout");
    if(layout)layout.inert=true;
    if (button) {
      button.disabled = true;
      button.textContent = "Analizando…";
      button.setAttribute("aria-busy", "true");
    }
    try {
      const response = await apiFetch("/api/analyze", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
          age: state.profile.ageYears,
          sex: state.profile.sex,
          biomarkers,
          unit_errors: {}
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "No fue posible completar el análisis.");
      if(state.biomarkers!==reviewed||!state.consent.investigational)return;
      state.derived = result;
      state.ui.analysisId = `analysis-${Date.now()}`;
      state.profile.label = state.pdfReview.active ? "Informe de laboratorio" : state.profile.label === "Sin perfil" ? "Entrada manual" : state.profile.label;
      setText("#activeProfileLabel", state.profile.label);
      renderAllResults();
      if(!exampleCase)saveActiveAnalysis({silent:true,sessionOnly:!state.consent.storage});
      intake?.complete();renderHome();
      routeTo("inicio");
      showToast("Análisis listo. Ya puedes consultar tus resultados.");
    } catch (analysisError) {
      if (error) error.textContent = analysisError.message;
    } finally {
      if(layout)layout.inert=false;
      if (button) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        button.innerHTML = `Ver mis resultados ${icon("arrow-right")}`;
      }
      renderCoverageLive();
    }
  }

  function updatePrivacyIndicator() {
    const count = state.history.length;
    const active = state.consent.storage;
    vault?.status();
    setText("#privacyIndicatorText", active
      ? `Historial activo (${count} análisis)`
      : (count?"Solo en esta pestaña ("+count+")":"Historial desactivado"));
    setText("#scopePrivacyStatus", active
      ? `Historial activo con ${count} análisis guardado${count === 1 ? "" : "s"}.`
      : "Los resultados de los informes están disponibles hasta cerrar o recargar esta pestaña.");
    const indicator = $("#privacyIndicator");
    if (indicator) indicator.classList.toggle("is-active", active);
    if (exampleCase) {
      setText("#privacyIndicatorText", "Exámenes disponibles en esta sesión");
      setText("#scopePrivacyStatus", "Los datos de ejemplo están disponibles para consultar y exportar.");
    }
  }

  function restoreExampleCase(navigate = true) {
    if (!exampleCase?.entries?.length) return;
    $("#toastRegion")?.replaceChildren();
    const referenceData = state.referenceData;
    releaseSessionPdfs();
    state = createInitialState();
    state.referenceData = referenceData;
    state.consent.investigational = true;
    state.history = deepClone(exampleCase.entries);
    loadHistoryEntry(state.history[state.history.length - 1].id, {silent: true});
    updatePrivacyIndicator();
    if (navigate) routeTo("inicio"); else renderRoute("inicio", false);
  }

  function configureExampleCase(payload) {
    exampleCase = payload;
    document.body.classList.add("is-example-demo");
    $$("[data-demo-only]").forEach(element => { element.hidden = false; });
    $$("[data-personal-only]").forEach(element => { element.hidden = true; });
    ["#saveAnalysisBtn", "#clearHistoryBtn", "#clearAllBtn", "#scopeClearBtn"].forEach(selector => { if ($(selector)) $(selector).hidden = true; });
    const personal = new URL("/app/?entrada=pdf#analisis", window.location.href);
    personal.port = "8942";
    $$("[data-personal-app]").forEach(link => { link.href = personal.href; });
    const publicSite = new URL("/", personal);
    $$(".back-to-site, .mobile-site-link").forEach(link => { link.href = publicSite.href; });
    $("#restoreExample")?.addEventListener("click", () => restoreExampleCase());
    if(payload.custom){
      setText("#accountFirstName","Demo");
      setText("#accountFullName","Perfil de práctica");
      setText("#accountInitials","D");
      $("#accountMenuTrigger").setAttribute("aria-label","D Demo, menú de cuenta");
      $(".real-reading-entry").hidden=true;
    }
    setText("#workspaceDataDescription", "Las descargas contienen datos de ejemplo y se guardan sin cifrar.");
    setText("#historyHint", payload.entries.length>1?"Elige un resultado y consulta sus valores en las fechas disponibles.":"Este ejemplo contiene una sola medición.");
    restoreExampleCase(false);
  }

  function reloadEmpty(){
    if(switching)return;
    resetWorkspace();
    window.location.replace("/app/?reinicio=1#inicio");
  }

  function clearLocalData(){
    if(!HAS_DOM||account?.kind!=="personal"||switching)return;
    if(!window.confirm("¿Borrar el historial, las preferencias de esta cuenta y las revisiones abiertas en las pestañas de este navegador? Se conservarán las descargas y las copias de otros dispositivos."))return;
    if(!vault.erase())return;
    channel?.postMessage('erased');
    reloadEmpty();
  }

  function exportAllData() {
    if(!exampleCase&&!confirm("¿Descargar los resultados y las notas guardadas en un archivo JSON sin cifrar? Para una copia protegida, elige Crear respaldo."))return;
    const approved=historyEntryFromState();
    const payload = {
      ...(exampleCase ? {synthetic: true, exampleId: exampleCase.id} : {}),
      version: "chrona-export-v1",
      exportedAt: timestamp(),
      profile: deepClone(state.profile),
      biomarkers: approved?.biomarkers||{},
      supplementary: approved?.supplementary||{},
      laboratoryReferences: approved?.labReferences||{},
      inputEvidence: Object.fromEntries(Object.entries(state.inputEvidence || {}).filter(([field]) => bioItem(field)?.confirmed)),
      derived: deepClone(state.derived),
      history: deepClone(state.history),
      privacy: {
        rawPdfTextRetained: false,
        localStorageEnabled: state.consent.storage
      }
    };
    downloadText("chrona_export.json", `${JSON.stringify(payload, null, 2)}\n`, "application/json");
  }

  function bindEvents() {
    session?.bind();intake?.bind();
    desk?.bind();vault?.bind();protection?.bind();recovery?.bind();
    window.matchMedia("(max-width:560px)").addEventListener("change",fitVisitDate);
    if(typeof MutationObserver!=="undefined")new MutationObserver(fitVisitDate).observe(document.documentElement,{attributes:true,attributeFilter:["data-a11y-text"]});
    let plotWidth = 0;
    let plotFrame = null;
    const refreshVisiblePlot = () => {
      const chart = $("#historyChart");
      if (!chart?.getClientRects().length) return;
      cancelAnimationFrame(plotFrame);
      plotFrame = requestAnimationFrame(() => { drawHistoryChart(state.ui.selectedHistoryBiomarker); refreshClockPlots(); });
    };
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(entries => {
      const width = entries[0].contentRect.width;
      if (width > 0 && Math.abs(width-plotWidth) > 1) { plotWidth=width; refreshVisiblePlot(); }
    }).observe($("#historyChart"));
    let clockWidth = 0;
    $("#clockTrendPanel")?.addEventListener("toggle", () => requestAnimationFrame(refreshClockPlots));
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(entries => {
      const width = entries[0].contentRect.width;
      if (width > 0 && Math.abs(width-clockWidth)>1) { clockWidth=width; requestAnimationFrame(refreshClockPlots); }
    }).observe($("#clockTrendGrid"));
    if (typeof MutationObserver !== "undefined") new MutationObserver(refreshVisiblePlot).observe(document.documentElement,{attributes:true,attributeFilter:["data-a11y-text","style"]});
    $("#logoutAccount")?.addEventListener("click", async event => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        const saved=await vault.flush();
        if(!saved&&vault.dirty()&&!confirm("Quedan cambios sin guardar. ¿Salir de todas formas?")){button.disabled=false;return}
        const response = await apiFetch("/api/auth/logout", {method: "POST"});
        if (!response.ok && response.status !== 403) throw new Error("logout");
        if (response.status === 403 && await checkAccount()) throw new Error("logout");
        leaveWorkspace(true);
      } catch (_) { button.disabled = false; showToast("No pudimos cerrar la sesión. Vuelve a intentarlo."); }
    });
    $("#importLegacyHistory")?.addEventListener("click", () => {
      const legacy = loadLegacyHistory();
      if (!legacy?.history?.length) return;
      try{
        recovery.legacy(legacy.history,()=>{
          localStorage.removeItem(LEGACY_STORAGE_KEY);$("#legacyHistoryNotice").hidden=true;
        });
      }catch(_){showToast("No pudimos leer el formato del historial anterior. Conservamos la copia.")}
    });
    document.addEventListener("click", event => {
      const menu = $("#accountMenu");
      if (menu?.open && (!menu.contains(event.target) || event.target.closest(".account-popover a, .account-popover button"))) menu.open = false;
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && $("#accountMenu")?.open) { $("#accountMenu").open = false; $("#accountMenuTrigger").focus(); }
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) checkAccount(); });
    $("#pdfManualFallback")?.addEventListener("click", () => {
      resetBiomarkers();
      state.ui.pdfManualMode = true;
      state.profile = createInitialState().profile;
      if ($("#age")) $("#age").value = "";
      if ($("#sex")) $("#sex").value = "";
      if ($("#labDate")) $("#labDate").value = state.profile.labDate;
      setIngestTab("manual"); renderEditors(); renderCoverageLive(); renderPdfDemographics();
      $("#age")?.focus();
    });
    document.addEventListener("click", event => {
      const filter=event.target.closest('[data-remove-result-filter]');
      if(filter)clearResultFilters(filter.dataset.removeResultFilter);
      if(event.target.closest('[data-clear-result-filters]'))clearResultFilters();
      const marker = event.target.closest("[data-highlight-field]");
      if (marker) {
        const field = marker.dataset.highlightField;
        state.ui.comparisonView="both";
        routeTo("biomarcadores");
        clearResultFilters();
        openBiomarkerDetail(field);
        return;
      }
      const date = event.target.closest("[data-summary-date]");
      if (date && date.dataset.summaryDate !== state.ui.analysisId) {
        loadHistoryEntry(date.dataset.summaryDate, {silent:true});
        $(".visit-plot button[aria-pressed=true]")?.focus({preventScroll:true});
      }
      const route = event.target.closest("[data-summary-route]");
      if (route) { event.preventDefault(); routeTo(route.dataset.summaryRoute); }
      if(event.target.closest('[data-change-exam]')){
        state.ui.examReturnRoute=normalizeRoute(window.location.hash);
        $("#examDateFilter").value='';
        routeTo('examenes');
      }
      if(event.target.closest('[data-cancel-exam-change]'))routeTo(state.ui.examReturnRoute||'biomarcadores');
      const exam = event.target.closest("[data-open-exam]");
      if (exam) {
        const destination=state.ui.examReturnRoute||'biomarcadores';
        if (exam.dataset.openExam !== state.ui.analysisId) loadHistoryEntry(exam.dataset.openExam);
        routeTo(destination);
      }
      const button = event.target.closest("[data-view-pdf]");
      if (button) {
        originalReturnTarget = {node: button, route: normalizeRoute(window.location.hash), field: button.dataset.pdfField,
          area: button.closest("#biomarkerDetail, #pdfReviewGrid, #pdfSources, #reportSummary")?.id, source: button.dataset.viewPdf};
        if (normalizeRoute(window.location.hash) !== "analisis") routeTo("analisis");
        setIngestTab("pdf");
        viewPdfSource(button.dataset.viewPdf,button.dataset.pdfPage||1,button.dataset.pdfField);
        $("#pdfOriginalReturn").hidden=false;
        $("#pdfOriginalPanel").scrollIntoView({block:"start",behavior:"instant"});
        $("#pdfOriginalTitle").focus({preventScroll:true});
      }
    });
    $("#pdfOriginalReturn")?.addEventListener("click", () => {
      if (!originalReturnTarget) return;
      const target = originalReturnTarget;
      if (normalizeRoute(window.location.hash) !== target.route) routeTo(target.route);
      const area = target.area ? document.getElementById(target.area) : document;
      const node = target.node.isConnected ? target.node : Array.from(area?.querySelectorAll("[data-view-pdf]") || [])
        .find(button => button.dataset.viewPdf === target.source && button.dataset.pdfField === target.field);
      node?.scrollIntoView({block:"center",behavior:"instant"});
      node?.focus({preventScroll:true});
    });
    $(".skip-link")?.addEventListener("click", event => {
      event.preventDefault();
      $("#mainContent")?.focus();
    });
    $("#examDateFilter")?.addEventListener("change", renderExamLibrary);
    $("#examClearFilter")?.addEventListener("click", () => { $("#examDateFilter").value = ""; renderExamLibrary(); $("#examDateFilter").focus(); });
    window.addEventListener("pagehide",()=>{if(!switching){intake?.clear();releaseSessionPdfs()}});
    window.addEventListener("pageshow", async event => {
      if (event.persisted && account?.kind==="demo") {
        document.body.style.visibility = "hidden";
        if (await checkAccount()) { renderEditors(); renderPdfSources(); renderHome(); document.body.style.visibility = ""; }
      }
    });
    $$('[data-analysis-target]').forEach(button => button.addEventListener('click', () => {
      const target=document.getElementById(button.dataset.analysisTarget);
      target?.focus(); target?.scrollIntoView({block:"start",behavior:"instant"});
    }));

    $("#resumeAnalysisLink")?.addEventListener("click", () => {
      if (!state.derived && state.history.length) loadHistoryEntry(state.history[state.history.length - 1].id);
    });
    $("#retryConnection")?.addEventListener("click", () => window.location.reload());
    $$("[data-home-ingest]").forEach(link => link.addEventListener("click", event => {
      event.preventDefault();
      if (link.dataset.homeIngest === "pdf" && state.derived) {
        if (!state.consent.storage && !state.history.some(h=>h.id===state.ui.analysisId) && !window.confirm("¿Empezar otro examen? El análisis abierto no está guardado. Puedes cancelar y exportarlo primero.")) return;
        releaseSessionPdfs(); state.pdfSources = []; resetBiomarkers(); state.profile = createInitialState().profile;
        if ($("#age")) $("#age").value = "";
        if ($("#sex")) $("#sex").value = "";
        if ($("#labDate")) $("#labDate").value = state.profile.labDate;
        setText("#activeProfileLabel", "Sin perfil");
        renderEditors(); renderCoverageLive();
      }
      routeTo("analisis"); setIngestTab(link.dataset.homeIngest);
    }));
    $$("[data-review-filter]").forEach(button => button.addEventListener("click", () => {
      state.ui.reviewFilter = button.dataset.reviewFilter; updateReviewStatus();
    }));
    $('#pdfReviewSearch')?.addEventListener('input',updateReviewStatus);
    $('#clearPdfReviewSearch')?.addEventListener('click',()=>{
      $('#pdfReviewSearch').value='';state.ui.reviewFilter='all';updateReviewStatus();$('#pdfReviewSearch').focus();
    });
    $('#confirmPdfVisible')?.addEventListener('click',()=>{confirmAllVisible();$('#pdfReviewSearch').focus({preventScroll:true});});
    $('#pdfReviewNext')?.addEventListener('click',event=>{
      const action=event.currentTarget.dataset.reviewAction;
      let target;
      if(action==='sources')target=$('#pdfSources');
      else if(action==='profile')target=$('#pdfDemographics');
      else if(action==='continue'){ $('#analyze')?.click();return; }
      else {
        const findPending=()=> $$('#pdfReviewGrid [data-editor-field]').find(editor=>!editor.hidden&&!PdfReview.fieldState(bioItem(editor.dataset.editorField)).confirmed);
        let editor=findPending();
        if(!editor){$('#pdfReviewSearch').value='';state.ui.reviewFilter='pending';updateReviewStatus();editor=findPending();}
        target=editor?.querySelector('[data-pending-answer], [data-reset-field]') || editor?.querySelector('[data-bio-value]');
      }
      target?.focus({preventScroll:true});target?.scrollIntoView({block:'start',behavior:'instant'});
    });
    $$("[data-route]").forEach(link => {
      link.addEventListener("click", event => {
        const route = link.dataset.route;
        if (!ROUTES.includes(route)) return;
        event.preventDefault();
        routeTo(route);
        const details = link.closest("details");
        if (details) details.open = false;
      });
    });
    window.addEventListener("hashchange", () => {
      if (window.location.hash === "#mainContent") $("#mainContent")?.focus();
      else renderRoute(window.location.hash);
    });
    $$("[data-ingest-tab]").forEach(button => {
      button.addEventListener("click", () => setIngestTab(button.dataset.ingestTab));
      button.addEventListener("keydown", event => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const tabs = $$("[data-ingest-tab]");
        const index = tabs.indexOf(button);
        const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs[tabs.length - 1] : event.key === "ArrowRight"
          ? tabs[(index + 1) % tabs.length]
          : tabs[(index - 1 + tabs.length) % tabs.length];
        next.focus();
        setIngestTab(next.dataset.ingestTab);
      });
    });
    $("#consent")?.addEventListener("change", event => {
      state.consent.investigational = event.target.checked;
      state.consent.timestamp = event.target.checked ? timestamp() : null;
      setText("#consentStatus", event.target.checked
        ? "Puedes añadir tu informe."
        : "Confirma el uso de CHRONA para continuar.");
      const pdfStatus = $("#pdfStatus");
      if (event.target.checked && pdfStatus?.dataset.consentRequired) {
        pdfStatus.textContent = ""; pdfStatus.className = "pdf-status"; delete pdfStatus.dataset.consentRequired;
      }
      renderCoverageLive();
    });
    ["#age", "#sex", "#labDate"].forEach(selector => {
      $(selector)?.addEventListener("change", () => {
        updateProfileFromForm();
        renderCoverageLive();
        renderGenderComparison();
      });
    });
    $$("#contextFlags input[type=checkbox]").forEach(input => {
      input.addEventListener("change", updateProfileFromForm);
    });
    $("#confirmAllVisibleBtn")?.addEventListener("click", confirmAllVisible);
    $("#analyze")?.addEventListener("click", analyze);
    $("#extractPdf")?.addEventListener("click", () => extractPdf());
    $("#extractPdfOcr")?.addEventListener("click", () => extractPdf('ocr'));
    $("#pdfFile")?.addEventListener("change", () => {
      const input = $("#pdfFile"), files = Array.from(input.files || []);
      input.removeAttribute("aria-invalid");
      setText("#pdfStatus", "");
      if ($("#pdfStatus")) delete $("#pdfStatus").dataset.consentRequired;
      const read = state.pdfSources.length;
      const replacesData = !read && INPUT_KEYS.some(field => bioItem(field).value != null);
      const chosen = files.length === 1
        ? `${files[0].name} · ${files[0].size < 1048576 ? Math.ceil(files[0].size / 1024).toLocaleString("es-CL") + " KB" : (files[0].size / 1048576).toLocaleString("es-CL", {maximumFractionDigits: 2}) + " MB"}.`
        : `${files.length} informes seleccionados.`;
      const next = read && !state.derived
        ? "Los informes del mismo día se revisarán juntos. Las otras fechas quedarán pendientes."
        : replacesData ? "Al leerlo, se reemplazarán los datos abiertos." : "Listo para leer.";
      setText("#pdfSelection", files.length ? `${chosen} ${next}` : "");
    });
    $("#manualSearch")?.addEventListener("input", filterManualResults);
    $("#clearManualSearch")?.addEventListener("click", () => {
      $("#manualSearch").value = ""; filterManualResults(); $("#manualSearch").focus();
    });
    $("#importData")?.addEventListener("click", () => {
      try {
        const parsed = parseImportText($("#csvJsonInput")?.value || "");
        const source = ($("#csvJsonInput")?.value || "").trim().startsWith("{") ? "json" : "csv";
        applyImportedData(parsed, source);
        setIngestTab("manual");
        showToast(`${Object.keys(parsed.values || {}).length} resultados importados. Revisa los valores y sus unidades.`);
        setText("#dataImportStatus", `${Object.keys(parsed.values || {}).length} resultados preparados para revisar y confirmar.`);
      } catch (error) {
        setText("#dataImportStatus", error.message);
      }
    });
    $("#dataFile")?.addEventListener("change", async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      if ($("#csvJsonInput")) $("#csvJsonInput").value = text;
      setText("#dataImportStatus", "Archivo cargado. Revisa el contenido y pulsa «Revisar los datos importados».");
    });
    $("#templateDownload")?.addEventListener("click", () => {
      downloadText(
        PlatformData.importTemplates.csv.filename,
        PlatformData.helpers.buildCsvTemplate(),
        "text/csv;charset=utf-8"
      );
    });
    ["#biomarkerSystemFilter", "#biomarkerStatusFilter"].forEach(selector => {
      $(selector)?.addEventListener("change", renderBiomarkers);
    });
    $("#biomarkerSearch")?.addEventListener("input", renderBiomarkers);
    ["#saveAnalysisBtn","#saveFirstAnalysisBtn"].forEach(selector=>$(selector)?.addEventListener("click", () => saveActiveAnalysis()));
    $("#enableHistoryBtn")?.addEventListener("click", () => routeTo("analisis"));
    $("#historyBiomarkerSelect")?.addEventListener("change", event => {
      state.ui.selectedHistoryBiomarker = event.target.value;
      state.ui.historyPointField=event.target.value; state.ui.historyPointId=state.ui.analysisId;
      drawHistoryChart(event.target.value);
    });
    ["#historyCompareFrom", "#historyCompareTo"].forEach(selector => {
      $(selector)?.addEventListener("change", renderHistoryComparison);
    });
    $("#historyComparisonSearch")?.addEventListener("input", renderHistoryComparison);
    $("#historyHideEqual")?.addEventListener("change", renderHistoryComparison);
    $("#historySwapDates")?.addEventListener("click", () => {
      const from=$("#historyCompareFrom"),to=$("#historyCompareTo");
      [from.value,to.value]=[to.value,from.value];
      renderHistoryComparison();
    });
    $("#historyComparison")?.addEventListener("click", event => {
      if(event.target.closest('[data-clear-history-filters]')) {
        $("#historyComparisonSearch").value=''; $("#historyHideEqual").checked=false;
        renderHistoryComparison(); $("#historyComparisonSearch").focus();
      }
      const button=event.target.closest('[data-view-history-field]');
      if(!button)return;
      state.ui.selectedHistoryBiomarker=button.dataset.viewHistoryField;
      state.ui.historyPointField=button.dataset.viewHistoryField;
      state.ui.historyPointId=$("#historyCompareTo").value;
      desk?.evolve("one");
      $("#historyBiomarkerSelect").value=button.dataset.viewHistoryField;
      drawHistoryChart(button.dataset.viewHistoryField);
      $("#historyBiomarkerSelect").scrollIntoView({block:'start'});
      $("#historyBiomarkerSelect").focus({preventScroll:true});
    });
    $("#genderBiomarkerSelect")?.addEventListener("change", renderGenderComparison);
    ["#exportAllBtn", "#scopeExportBtn"].forEach(selector => $(selector)?.addEventListener("click", exportAllData));
    ["#clearAllBtn", "#scopeClearBtn"].forEach(selector => $(selector)?.addEventListener("click", clearLocalData));
    $("#exportHistoryBtn")?.addEventListener("click", () => {
      downloadText("chrona_historial.json", `${JSON.stringify(state.history, null, 2)}\n`, "application/json");
    });
    $("#clearHistoryBtn")?.addEventListener("click", () => {
      if (!window.confirm("¿Borrar todo el historial local?")) return;
      state.history = [];
      persistLocalState();
      renderHistory();
      updatePrivacyIndicator();
    });
    $("#consultationQuestionOptions")?.addEventListener("change", event => {
      const input = event.target.closest("[data-consultation-question]");
      if (!input || !state.derived) return;
      const option = consultationQuestionPlan().options[Number(input.dataset.consultationQuestion)];
      if (!option) return;
      const draft = consultationQuestionDraft();
      draft.selected = input.checked ? [...new Set(draft.selected.concat(option.text))] : draft.selected.filter(text => text!==option.text);
      renderConsultationQuestions(false);
      setText("#summaryExportStatus", "Preguntas actualizadas en el resumen.");
    });
    $("#consultationQuestionForm")?.addEventListener("submit", event => {
      event.preventDefault();
      if (!state.derived) return;
      const input = $("#consultationCustomQuestion");
      const text = input.value.trim();
      if (!text) { input.setCustomValidity("Escribe tu pregunta antes de añadirla."); input.reportValidity(); return; }
      const draft = consultationQuestionDraft();
      if (!draft.custom.includes(text)) draft.custom.push(text);
      draft.selected = [...new Set(draft.selected.concat(text))];
      renderConsultationQuestions();
      input.value = ""; input.focus();
      setText("#summaryExportStatus", "Tu pregunta ya está en el resumen.");
    });
    $("#consultationCustomQuestion")?.addEventListener("input", event => event.target.setCustomValidity(""));
    $("#copySummaryBtn")?.addEventListener("click", async () => {
      const text = consultationText();
      try {
        if (!navigator.clipboard?.writeText) throw new Error("manual-copy");
        await navigator.clipboard.writeText(text);
        $("#summaryCopyFallback").hidden = true;
        setText("#summaryExportStatus", "Resumen copiado.");
      } catch (_error) {
        const field = $("#summaryCopyText");
        field.value = text;
        $("#summaryCopyFallback").hidden = false;
        field.focus(); field.select();
        setText("#summaryExportStatus", "Puedes copiar el texto seleccionado o descargar el archivo de texto.");
      }
    });
    $("#closeSummaryCopyBtn")?.addEventListener("click", () => {
      $("#summaryCopyFallback").hidden = true;
      $("#summaryCopyText").value = "";
      $("#copySummaryBtn")?.focus();
    });
    $$("[data-summary-target]").forEach(button => button.addEventListener("click", () => {
      const target = document.getElementById(button.dataset.summaryTarget);
      if (!target) return;
      if (target.tagName === "DETAILS") {
        target.open = true;
        target.scrollIntoView({block:"start"}); target.querySelector("summary").focus({preventScroll:true});
      } else {
        target.scrollIntoView({block:"start"}); target.focus({preventScroll:true});
      }
    }));
    let summaryPrintState;
    window.addEventListener("beforeprint", () => {
      if (!summaryPrintState) summaryPrintState = $$("#consultationSummary details").map(element => ({element,open:element.open}));
      summaryPrintState.forEach(({element}) => { element.open = true; });
    });
    window.addEventListener("afterprint", () => {
      summaryPrintState?.forEach(({element,open}) => { element.open = open; });
      summaryPrintState = undefined;
    });
    $("#exportTxtBtn")?.addEventListener("click", () => {
      downloadText("chrona_resumen.txt", consultationText(), "text/plain;charset=utf-8");
    });
    $("#exportJsonBtn")?.addEventListener("click", () => {
      downloadText("chrona_resumen.json", `${JSON.stringify(consultationData(), null, 2)}\n`, "application/json");
    });
    $("#printSummaryBtn")?.addEventListener("click", () => window.print());
  }

  /** Nombres completos y alias para buscar; si fallan, la búsqueda usa el nombre visible. */
  async function loadMarkerNames() {
    try {
      const response = await apiFetch("/api/marker-names");
      if (!response.ok) return;
      markerNames = await response.json();
      renderEditors();
      filterManualResults();
      if (state.derived) renderBiomarkers();
    } catch (_) { /* La búsqueda sigue funcionando con el nombre visible. */ }
  }

  async function initialize() {
    if (!HAS_DOM) return;
    try {
      const response = await fetch("/api/auth/me", {credentials: "same-origin", cache: "no-store"});
      if (!response.ok) throw new Error("session");
      const identity = await response.json();
      if (!identity.authenticated) { leaveWorkspace(); return; }
      configureAccount(identity);
    } catch (_) {
      setText("#connectionStatus span", "No pudimos verificar tu sesión. Recarga la página para volver a intentarlo.");
      return;
    }
    const resetNotice=new URLSearchParams(window.location.search).get("reinicio")==="1";
    if(resetNotice)window.history.replaceState(null,"","/app/#inicio");
    watchWorkspace();
    if(account.kind==="personal"&&vault?.exists()){
      try{vault.attach(await vault.unlock())}
      catch(_){showToast("No pudimos abrir los datos protegidos. Puedes continuar sin modificar la copia.")}
    }
    if(switching)return;
    if ($("#storageConsent")) $("#storageConsent").checked = state.consent.storage;
    if ($("#labDate")) $("#labDate").value = state.profile.labDate;
    bindEvents();
    setIngestTab(state.ui.ingestTab);
    renderEditors();
    renderCoverageLive();
    renderContexts();
    updatePrivacyIndicator();
    try {
      const [profileResponse, referenceResponse, exampleResponse] = await Promise.all([
        apiFetch("/api/profiles"),
        apiFetch("/api/reference-data"),
        apiFetch("/api/demo-case")
      ]);
      if (!profileResponse.ok) throw new Error("No se pudieron cargar los ejemplos.");
      profiles = decorateProfiles(await profileResponse.json());
      if (!referenceResponse.ok) throw new Error("No se pudieron cargar las referencias. Reintenta antes de analizar.");
      state.referenceData = await referenceResponse.json();
      if ($("#connectionStatus")) $("#connectionStatus").hidden = true;
      loadMarkerNames();
      renderCoverageLive();
      renderSignals();
      renderMethod();
      renderProfiles();
      renderGenderComparison();
      if (!exampleResponse.ok) throw new Error("No se pudo cargar la configuración de esta página.");
      const example = await exampleResponse.json();
      if (example.enabled) {
        let selected;
        try{selected=await practice.choose(example)}
        catch(_){
          if(switching)return;
          const notice=$("#connectionStatus");notice.hidden=false;
          notice.querySelector("span").textContent="No se pudo cargar el perfil. Vuelve a intentarlo.";
          $("#retryConnection").hidden=false;
          return;
        }
        configureExampleCase(selected);
        renderRoute(window.location.hash, false);
        return;
      }
    } catch (error) {
      setText("#formError", error.message);
      const banner = $("#connectionStatus");
      if (banner) { banner.hidden = false; banner.querySelector("span").textContent = "No pudimos cargar los datos de referencia. Comprueba la conexión y reintenta."; }
      if ($("#retryConnection")) $("#retryConnection").hidden = false;
      if ($("#profileList")) $("#profileList").innerHTML = `<p class="tiny-note">Los perfiles estarán disponibles al restablecer la conexión.</p>`;
    }
    const params=new URLSearchParams(window.location.search);
    if(resetNotice){
      showToast("Se borraron los datos de esta cuenta en este navegador. Las descargas siguen en tu equipo.");
    }
    const entry = params.get("entrada");
    if(state.history.length&&entry!=="pdf"&&entry!=="demo")loadHistoryEntry(state.history.at(-1).id,{silent:true});
    renderHistory();
    if (entry === "pdf" || entry === "demo") {
      setIngestTab(entry);
      renderRoute("analisis", false);
      window.history.replaceState(null, "", window.location.pathname + "#analisis");
      return;
    }
    renderRoute(window.location.hash, false);
  }

  if (HAS_DOM) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initialize);
    else initialize();
  }

  return {
    formatValue: fmtSmart,
    createInitialState,
    sanitizeForStorage,
    loadPersistentState,
    normalizeRoute,
    parseImportText,
    parseCsv,
    parseJson,
    pdfStatusClass,
    pdfStatusMessage,
    quantileLayout,
    empiricalPercentile,
    coverageSnapshot,
    historyTrendPolicy,
    historyComparisonRows,
    historyMeasurementText,
    consultationText,
    consultationData,
    // Registro de relojes: funciones puras de las vistas (tests de vistas y export).
    clockList,
    clockReadinessHtml,
    clockExplainerHtml,
    clockCardsHtml,
    methodMetricTilesHtml,
    methodOverviewHtml,
    methodRequirementText,
    methodTableHtml,
    consultationSignalsHtml,
    consultationRowHtml,
    consultationLabText,
    // Fase 3: procedencia de la referencia (funciones puras, usadas por los tests de UI).
    panelRows: () => allBiomarkerRows().concat(supplementaryRows()),
    biomarkerCardHtml,
    biomarkerDetailHtml,
    biomarkerLevel,
    systemRows,
    systemLevelsHtml,
    provenanceText,
    provenanceHtml,
    rowProvenance,
    percentileLabel,
    referenceBand,
    // plataforma-v2: revisión del PDF, banda del laboratorio y relojes en el tiempo (funciones puras).
    ageBetween,
    applyPdfExtraction,
    applyPdfSources,
    mergePdfExtractions,
    labBandGeometry,
    distributionCurve,
    clockTrendPoints,
    clockTrendCardHtml,
    historyPointState,
    historyEntryFromState,
    pdfSourceIssues: Workflow.pdfSourceIssues,
    historyMeasurement: Workflow.measurement,
    comparisonReason: Workflow.comparisonReason,
    commonHistoryAnchors: Workflow.commonAnchors,
    // Lectura para público general (funciones puras, usadas por test_plain_reading.js).
    statePresentation,
    displayUnit,
    matchesMarkerSearch,
    markerFullName,
    resultsOverviewData,
    resultNavigation,
    consultationHighlights,
    personalQuestions,
    _setMarkerNames: names => { markerNames = names || {}; },
    _state: () => state
  };
}));
