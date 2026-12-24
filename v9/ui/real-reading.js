(function () {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
  let manifest, specs = {}, rows = [], page = 1, csrf = "", result = null, revision = 0;
  const initial = new Map();
  const selectedRows = () => rows.filter(row => row.page === page);
  const fields = ["label", "value", "unit", "reference", "mapped_key"];
  const changed = row => !initial.has(row.id) || fields.some(key => row[key] !== initial.get(row.id)[key]);
  const valid = row => Boolean(row.label.trim() && row.value.trim());

  function status(message, error = false) {
    $("#readingStatus").textContent = message;
    $("#readingStatus").classList.toggle("is-error", error);
  }
  let fixture;
  function compareReview(){
    if(!$("#confirmPerson").checked||rows.some(row=>!row.confirmed||!valid(row)))throw Error("Falta confirmar la revisión.");
    if(!rows.some(changed))return fixture.result;
    const unmatched=[...rows], missing=[], different=[];
    const plain=s=>String(s??'').toLowerCase().replace(/[\s:]/g,'');
    const token=s=>plain(s).normalize("NFD").replace(/[^a-z0-9]/g,"");
    for(const [page,label,value,unit,reference] of fixture.control){
      const i=unmatched.findIndex(r=>r.page===page&&token(r.label)===token(label));
      if(i<0){missing.push({page,label});continue;}
      const [r]=unmatched.splice(i,1);
      if([value,unit,reference].some((v,j)=>plain(v)!==plain(r[["value","unit","reference"][j]])))different.push({page,label});
    }
    return {synthetic:true,reviewed_rows:rows.map(r=>Object.fromEntries(["id","page",...fields,"confirmed"].map(k=>[k,r[k]]))),
      control_check:{expected:fixture.control.length,missing,different,additional:unmatched.map(r=>r.id)}};
  }
  function modelOptions(row) {
    return '<option value="">Conservar sin usar en modelos</option>' + Object.entries(specs).map(([key, spec]) =>
      `<option value="${escape(key)}"${row.mapped_key === key ? " selected" : ""}>${escape(spec.label)} (${escape(spec.unit)})</option>`).join("");
  }
  function rowHTML(row) {
    const origin = initial.get(row.id);
    return `<article class="reading-row" data-row-id="${escape(row.id)}" data-kind="${row.kind}" data-confirmed="${row.confirmed}" data-corrected="${changed(row)}">
      <div class="reading-row-heading"><h3>${escape(row.label)}</h3><span class="reading-row-status">${row.confirmed ? (changed(row) ? "Corregido y confirmado" : "Confirmado") : "Por revisar"}</span></div>
      <div class="reading-value-unit"><label for="${row.id}-value">Resultado<input id="${row.id}-value" data-field="value" value="${escape(row.value)}" maxlength="250"${row.kind === "numeric" ? ' inputmode="decimal"' : ""} required></label><label class="reading-unit-field" for="${row.id}-unit">Unidad, si aparece<input id="${row.id}-unit" data-field="unit" value="${escape(row.unit)}" maxlength="80"></label></div>
      <p class="reading-lab-reference">Referencia impresa: <span data-reference>${escape(row.reference || "No informada")}</span>${row.flag ? ` · Bandera impresa: ${escape(row.flag)}` : ""}</p>
      <details><summary>Identificación y lectura inicial</summary><label for="${row.id}-label">Nombre en el informe<input id="${row.id}-label" data-field="label" value="${escape(row.label)}" maxlength="160" required></label>${row.kind !== "text" ? `<label for="${row.id}-model">Usar en los modelos como<select id="${row.id}-model" data-field="mapped_key">${modelOptions(row)}</select></label>` : ""}<label for="${row.id}-reference">Referencia del informe<input id="${row.id}-reference" data-field="reference" value="${escape(row.reference)}" maxlength="1000"></label><p class="reading-initial">${origin ? `Lectura inicial: ${escape(origin.label)} · ${escape(origin.value)} ${escape(origin.unit)} · página ${row.page}.` : "Resultado añadido durante la revisión."}</p><p class="reading-model-note">${row.kind === "text" ? "Esta observación se conserva y no entra a los modelos." : "La unidad original se conserva. Las conversiones y la compatibilidad se comprueban al confirmar."}</p></details>
      <label class="reading-check"><input type="checkbox" data-field="confirmed"${row.confirmed ? " checked" : ""}>Coincide con el informe</label>${origin ? "" : '<button class="button button-quiet" type="button" data-remove-added>Quitar resultado añadido</button>'}</article>`;
  }
  function updateProgress() {
    const count = rows.filter(row => row.confirmed).length;
    $("#readingProgress").textContent = `${count} de ${rows.length} resultados confirmados`;
    const pending = count !== rows.length || !rows.length || !$("#confirmPerson").checked;
    $("#finishReading").disabled = pending;
    $("#finishReading").hidden = pending;
    $("#readPending").hidden = !pending;
    $("#readPending").textContent = !$("#confirmPerson").checked?"Revisar datos de la toma":"Siguiente pendiente";
    $("#readProgressBar").max=rows.length||1;
    $("#readProgressBar").value=count;
    const current = selectedRows();
    $("#readingPageCount").textContent = `Página ${page} de ${manifest.pages.length} · ${current.filter(row => row.confirmed).length} de ${current.length} confirmados`;
    $("#confirmPage").disabled = current.every(row => row.confirmed);
    $("#readingPage").querySelectorAll("option").forEach(option => {
      const section = manifest.pages.find(item => item.number === Number(option.value));
      const sectionRows = rows.filter(row => row.page === section.number);
      option.textContent = `${section.number}. ${section.label}${sectionRows.length && sectionRows.every(row => row.confirmed) ? " · revisado" : ""}`;
    });
  }
  function renderPage(focus = false) {
    const section = manifest.pages.find(item => item.number === page);
    $("#readingPage").value = page;
    $("#readingRows").innerHTML = selectedRows().map(rowHTML).join("");
    $("#fieldsTitle").textContent = section.label;
    $("#previousPage").disabled = page === 1;
    $("#nextPage").disabled = page === manifest.pages.length;
    const imageURL = `./datos/lectura/${page}.png`;
    $("#readingSourceImage").src = imageURL;
    $("#readingSourceImage").alt = `Página ${page}: ${section.label}. Los resultados están transcritos en el formulario de revisión.`;
    $("#sourceImageLink").href = imageURL;
    $("#openReadingPage").href = manifest.pdf_url + `#page=${page}`;
    updateProgress();
    if (focus) $("#fieldsTitle").focus();
  }
  function invalidate() {
    revision++;
    result = null;
    $("#readingResults").hidden = true;
  }
  async function start() {
    const button = $("#startReading");
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    status("Abriendo la lectura del PDF…");
    try {
      const data = structuredClone(fixture);
      rows = data.rows;
      rows.forEach(row => initial.set(row.id, structuredClone(row)));
      $("#readingIntro").hidden = true;
      $("#readingWorkspace").hidden = false;
      $("#readingPage").innerHTML = manifest.pages.map(section => `<option value="${section.number}">${escape(section.label)}</option>`).join("");
      if (window.matchMedia("(max-width:60em)").matches) $("#sourceDisclosure").open = false;
      renderPage(true);
      status(`${rows.length} resultados y observaciones leídos. Aún no están confirmados.`);
    } catch (error) { status(error.message, true); }
    finally { button.disabled = false; button.removeAttribute("aria-busy"); }
  }
  function updateRow(event) {
    const input = event.target.closest("[data-field]");
    const article = input?.closest("[data-row-id]");
    if (!article) return;
    const row = rows.find(item => item.id === article.dataset.rowId);
    const field = input.dataset.field;
    invalidate();
    if (field === "confirmed") {
      row.confirmed = input.checked && valid(row);
      input.checked = row.confirmed;
      if (!valid(row)) status("El resultado y el nombre necesitan un valor antes de confirmar.", true);
    } else {
      row[field] = field === "mapped_key" ? input.value || null : input.value;
      row.confirmed = false;
      article.querySelector('[data-field="confirmed"]').checked = false;
      if (field === "label") article.querySelector("h3").textContent = row.label;
      if (field === "reference") article.querySelector("[data-reference]").textContent = row.reference || "No informada";
    }
    article.dataset.confirmed = row.confirmed;
    article.dataset.corrected = changed(row);
    article.querySelector(".reading-row-status").textContent = row.confirmed ? (changed(row) ? "Corregido y confirmado" : "Confirmado") : changed(row) ? "Cambio por confirmar" : "Por revisar";
    updateProgress();
  }
  function pageChange(number) {
    page = Math.max(1, Math.min(manifest.pages.length, Number(number)));
    renderPage();
    $("#readingPage").focus();
    $(".reading-page-toolbar").scrollIntoView({block:"start"});
  }
  function renderResult(data) {
    $("#readingWorkspace").hidden = true;
    $("#readingResults").hidden = false;
    const keys = Object.keys(data.inputs?.biomarkers||{});
    $("#readingResultSummary").textContent = !data.analysis ? "Compara tus cambios con la transcripción del PDF. La demo no recalcula los modelos al editar." : `${data.reviewed_rows.length} resultados y observaciones revisados. ${keys.length} marcadores distintos tienen identificación y unidades compatibles para el análisis. Los demás siguen disponibles en la tabla.`;
    const check = data.control_check;
    $("#readingControlStatus").textContent = check.missing.length || check.different.length || check.additional.length
      ? `El cotejo con la transcripción de control encontró ${check.missing.length} resultados ausentes, ${check.different.length} con diferencias y ${check.additional.length} añadidos. Vuelve a la revisión para comprobarlos. Este cotejo solo corresponde a este documento.`
      : `Los ${check.expected} resultados y observaciones coinciden con la transcripción de control de este documento.`;
    $("#readingResultRows").innerHTML = '<table><caption class="sr-only">Resultados confirmados del informe ficticio de Carolina Muñoz</caption><thead><tr><th scope="col">Resultado</th><th scope="col">Valor y unidad</th><th scope="col">Referencia impresa</th></tr></thead><tbody>' + data.reviewed_rows.map(row => {
      const used = row.mapped_key && keys.includes(row.mapped_key) && row.normalized?.status === "ok";
      const reason = used ? `Para análisis: ${row.normalized.value} ${row.normalized.unit}` : row.normalized?.status==="method_unconfirmed"?"Método sin confirmar. Excluido del cálculo.":"Conservado sin usar en modelos";
      return `<tr><th scope="row">${escape(row.label)}<small>Página ${row.page}${row.status === "corrected" ? " · corregido" : ""}</small></th><td>${escape(row.value)} ${escape(row.unit)}<small>${escape(reason)}</small></td><td>${escape(row.reference || "No informada")}</td></tr>`;
    }).join("") + "</tbody></table>";
    $("#readingClockStatus").innerHTML = !data.analysis ? "Sin cálculo para valores editados." : data.analysis.method_comparison.map(clock => `<div class="reading-clock"><strong>${escape(clock.method)}: ${escape(clock.result_display)}</strong><p>${escape(clock.status === "disponible" ? clock.limit : clock.unavailable_text)}${clock.missing_labels?.length ? ` Faltan: ${escape(clock.missing_labels.join(", "))}.` : ""}</p></div>`).join("");
    status("Revisión completada. Puedes volver para corregirla o descargarla.");
    $("#resultsTitle").focus();
  }
  async function finish() {
    const button = $("#finishReading");
    const submittedRevision = revision;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    status("Comparando con el informe de ejemplo…");
    try {
      const data = compareReview();
      if (revision !== submittedRevision) { status("Hay cambios nuevos. Confírmalos antes de continuar."); return; }
      result = data;
      renderResult(data);
    } catch (error) { status(error.message, true); }
    finally { button.removeAttribute("aria-busy"); updateProgress(); }
  }
  $("#startReading").addEventListener("click", start);
  $("#readingRows").addEventListener("input", updateRow);
  $("#readingRows").addEventListener("click", event => {
    const article = event.target.closest("[data-remove-added]")?.closest("[data-row-id]");
    if (!article || initial.has(article.dataset.rowId)) return;
    rows = rows.filter(row => row.id !== article.dataset.rowId);
    invalidate(); renderPage();
    status("Se quitó el resultado añadido. Los resultados leídos del PDF se conservan.");
  });
  $("#confirmPerson").addEventListener("change", () => { invalidate(); updateProgress(); });
  $("#readingPage").addEventListener("change", event => pageChange(event.target.value));
  $("#previousPage").addEventListener("click", () => pageChange(page - 1));
  $("#nextPage").addEventListener("click", () => pageChange(page + 1));
  $("#confirmPage").addEventListener("click", () => {
    if (selectedRows().some(row => !valid(row))) { status("Completa el nombre y el resultado antes de confirmar esta página.", true); return; }
    invalidate(); selectedRows().forEach(row => { row.confirmed = true; }); renderPage();
    status(`Página ${page} confirmada. ${page < manifest.pages.length ? "Puedes pasar a la sección siguiente." : "Revisa que no quede ningún dato pendiente."}`);
  });
  $("#addReadingRow").addEventListener("submit", event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form));
    if (!values.label.trim() || !values.value.trim()) return;
    rows.push({id:"manual-" + crypto.randomUUID(), page, ...values, mapped_key:null, kind:"numeric", confirmed:false});
    invalidate(); form.reset(); renderPage();
    status("Resultado añadido. Revísalo y confirma que coincide con el informe.");
  });
  $("#readPending").addEventListener("click",()=>{
    const person=$("#confirmPerson");
    let target=person;
    if(person.checked){
      const remaining=rows.filter(r=>!r.confirmed);
      const pending=remaining.find(row=>row.page>=page)||remaining[0];
      if(!pending)return;
      if(pending.page!==page){page=pending.page;renderPage()}
      target=Array.from(document.querySelectorAll("[data-row-id]")).find(el=>el.dataset.rowId===pending.id);
    }
    target?.scrollIntoView({block:"center",behavior:"instant"});
    (target===person?target:target?.querySelector('[data-field="value"]'))?.focus({preventScroll:true});
  });
  $("#finishReading").addEventListener("click", finish);
  $("#backToReading").addEventListener("click", () => {
    $("#readingResults").hidden = true; $("#readingWorkspace").hidden = false; renderPage(true);
    status("Puedes corregir cualquier dato. Los cambios necesitan confirmación.");
  });
  $("#downloadReading").addEventListener("click", () => {
    if (!result) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], {type:"application/json"}));
    const link = document.createElement("a"); link.href = url; link.download = "chrona-revision-ejemplo.json"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  (async function boot() {
    try {
      const [bundle,reference]=await Promise.all(["lectura","referencias"].map(async name=>{
        const response=await fetch("./datos/"+name+".json",{credentials:"omit"});
        if(!response.ok)throw Error("No se pudo abrir el ejemplo. Recarga la página.");
        return response.json();
      }));
      fixture=bundle;
      const example=bundle.manifest;
      manifest = example; specs = {...reference.biomarkers, ...reference.supplementary_biomarkers};
      status(""); $("#readingIntro").hidden = false;
    } catch (error) { status(error.message, true); }
  }());
}());
