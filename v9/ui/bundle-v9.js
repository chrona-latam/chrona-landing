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

;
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

;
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

;
/* Presentation geometry only. References and percentiles come from the backend. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ChronaPlots = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const numeric = n => n == null || String(n).trim() === "" || !Number.isFinite(Number(n)) ? null : Number(n);
  const escape = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const format = n => new Intl.NumberFormat("es-CL", {maximumFractionDigits: 8, useGrouping: false}).format(n);
  const keys = ["p2_5","p10","p25","p50","p75","p90","p97_5"];

  function axisFormat(value) {
    const n=numeric(value);
    if(n==null)return "";
    return new Intl.NumberFormat("es-CL",{maximumSignificantDigits:4,useGrouping:false,
      notation:n!==0&&(Math.abs(n)<.001||Math.abs(n)>=100000)?"scientific":"standard"}).format(n);
  }

  function niceScale(values) {
    if(!values.length || values.some(v=>numeric(v)==null))return null;
    const minimum=Math.min(...values),maximum=Math.max(...values);
    const spread=Math.max(maximum-minimum,Math.max(Math.abs(minimum),Math.abs(maximum))*.05,1e-9);
    const start=minimum-spread*.18,end=maximum+spread*.18;
    const raw=(end-start)/4,power=10**Math.floor(Math.log10(raw));
    const step=[1,2,2.5,5,10].find(n=>n*power>=raw)*power;
    if(!Number.isFinite(step)||step<=0)return null;
    const low=Math.max(minimum>=0?0:-Infinity,Math.floor(start/step)*step);
    const high=Math.ceil(end/step)*step;
    if(!Number.isFinite(low)||!Number.isFinite(high)||!(high>low))return null;
    const ticks=Array.from({length:Math.round((high-low)/step)+1},(_,i)=>Number((low+i*step).toPrecision(12)));
    return {low,high,ticks,step};
  }

  function nearestPointIndex(points,x) {
    if(!points.length||!Number.isFinite(x))return -1;
    let index=0,distance=Infinity;
    points.forEach((point,i)=>{const d=Math.abs(point.x-x);if(Number.isFinite(d)&&d<=distance){index=i;distance=d;}});
    return distance===Infinity?-1:index;
  }

  // Snap to observed dates only. Touch gestures retain native page scrolling.
  function bindInspection(element,points,width,onSelect,currentIndex) {
    if(!element||!points.length)return;
    let last=-1;
    const inspect=event=>{
      const rect=element.getBoundingClientRect();
      if(!rect.width)return;
      const index=nearestPointIndex(points,(event.clientX-rect.left)/rect.width*width);
      if(index>=0&&(event.type==='pointerdown'||index!==(currentIndex?currentIndex():last))){last=index;onSelect(index,event.type==='pointermove');}
    };
    element.addEventListener('pointermove',event=>{if(event.pointerType==='mouse')inspect(event);});
    element.addEventListener('pointerdown',event=>{if(event.button===0){last=-1;inspect(event);}});
  }

  function rangeGeometry(value, low, high, central) {
    value = numeric(value); low = numeric(low); high = numeric(high);
    if (value == null || (low == null && high == null) || (low != null && high != null && high <= low)) return null;
    if (central && (central.some(n=>numeric(n)==null) || central[0] > central[1] || central[1] > central[2] || central[0] < low || central[2] > high)) return null;
    const values = [value,low,high].filter(n=>n!=null);
    const start = Math.min(...values), end = Math.max(...values);
    const spread = Math.max(end-start, Math.abs(end)*.1, .000001);
    if (!Number.isFinite(spread)) return null;
    const raw = spread/4, power = 10 ** Math.floor(Math.log10(raw));
    const step = [1,2,5,10].find(n=>n*power>=raw)*power;
    const minimum = Math.max(start >= 0 ? 0 : -Infinity, Math.floor((start-spread*.16)/step)*step);
    const maximum = Math.ceil((end+spread*.16)/step)*step;
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || !(maximum>minimum)) return null;
    const x = n => (n-minimum)/(maximum-minimum)*100;
    return {minimum, maximum, marker:x(value), start:low==null?0:x(low), end:high==null?100:x(high),
      openStart:low==null, openEnd:high==null, central:central?central.map(x):null};
  }

  function intervalPlot({value, low, high, unit, central, label, formatter = format}) {
    value=numeric(value); low=numeric(low); high=numeric(high);
    const geometry = rangeGeometry(value,low,high,central);
    if (!geometry) return "";
    const css = n => Number(n).toFixed(3)+"%";
    const edge = geometry.marker<16 ? " is-near-start" : geometry.marker>84 ? " is-near-end" : "";
    const tick = (n, position, alignment) => `<span class="range-tick ${alignment}" style="left:${css(position)}">${escape(formatter(n))}</span>`;
    const bound=(text,position)=>`<span class="range-bound-label${position<18?' is-start':position>82?' is-end':''}" style="left:${css(position)}">${escape(text)}</span>`;
    const bounds=low!=null&&high!=null&&geometry.end-geometry.start<30
      ? bound(`${formatter(low)}–${formatter(high)}`,(geometry.start+geometry.end)/2)
      : (low==null?'':bound(formatter(low),geometry.start))+(high==null?'':bound(formatter(high),geometry.end));
    return `<div class="value-range ${central?"is-population":"is-laboratory"}" role="img" aria-label="${escape(label)}">` +
      `<div class="range-caption" aria-hidden="true"><span>${central?'Referencia poblacional':'Rango del laboratorio'}</span></div>` +
      `<div class="range-label-row" aria-hidden="true"><span class="range-value-label" style="left:clamp(0px,calc(${css(geometry.marker)} - 4.5rem),max(0px,calc(100% - 9rem)))"><small>Tu valor</small><strong>${escape(formatter(value))} <em>${escape(unit)}</em></strong></span></div>` +
      `<div class="range-track" aria-hidden="true">` +
      `<span class="range-interval${geometry.openStart?" is-open-start":""}${geometry.openEnd?" is-open-end":""}" style="left:${css(geometry.start)};width:${css(geometry.end-geometry.start)}"></span>` +
      (central ? `<span class="range-central" style="left:${css(geometry.central[0])};width:${css(geometry.central[2]-geometry.central[0])}"></span>` : "") +
      `<span class="range-person${edge}" style="left:${css(geometry.marker)}"></span></div>` +
      `<div class="range-boundaries" aria-hidden="true">${bounds}</div>` +
      `<div class="range-axis" aria-hidden="true">${tick(geometry.minimum,0,"is-start")}${tick((geometry.minimum+geometry.maximum)/2,50,"")}${tick(geometry.maximum,100,"is-end")}</div></div>`;
  }

  function populationPlot(row, formatter = format) {
    const anchors = row?.percentile_anchors || row?.anchors;
    const values = keys.map(key=>numeric(anchors?.[key]));
    if (!row?.range_available || values.some(n=>n==null) || values.some((n,i)=>i>0&&n<values[i-1])) return "";
    const unit = row.unit || anchors.unit || "";
    const central=[values[2],values[3],values[4]];
    const plot = intervalPlot({value:row.value,low:values[0],high:values[6],unit,central,formatter,
      label:`Tu valor: ${formatter(row.value)} ${unit}. Mitad central del grupo: ${formatter(values[2])} a ${formatter(values[4])}. Límites del grupo: ${formatter(values[0])} a ${formatter(values[6])}. Escala lineal en ${unit}.`});
    return plot ? plot + `<dl class="range-reading"><div class="is-central"><dt>Mitad central del grupo</dt><dd>${escape(formatter(values[2]))}–${escape(formatter(values[4]))} <span>${escape(unit)}</span></dd></div>` +
      `<div><dt>Límites del grupo</dt><dd>${escape(formatter(values[0]))}–${escape(formatter(values[6]))} <span>${escape(unit)}</span></dd></div></dl>` : "";
  }

  function laboratoryPlot(row, reference, formatter = format) {
    if (!reference || (reference.unit && row.unit && reference.unit!==row.unit)) return "";
    const unit = row.unit || reference.unit || "";
    return intervalPlot({value:row.value,low:reference.min,high:reference.max,unit,formatter,
      label:`Tu valor: ${formatter(row.value)} ${unit}. Rango del laboratorio: ${reference.texto || ""}. Escala lineal en ${unit}.`});
  }

  function positionStrip(row) {
    const p = numeric(row?.age_sex_percentile);
    if (!row?.range_available || p==null || p<0 || p>100) return "";
    const a=row.percentile_anchors || row.anchors;
    const values=keys.map(key=>numeric(a?.[key]));
    if(values.some(n=>n==null) || values.some((n,i)=>i>0&&n<values[i-1]))return "";
    const geometry=rangeGeometry(row.value,values[0],values[6],[values[2],values[3],values[4]]);
    if(!geometry)return "";
    return `<span class="position-strip" aria-hidden="true"><span class="strip-limits" style="left:${geometry.start.toFixed(3)}%;width:${(geometry.end-geometry.start).toFixed(3)}%"></span><span class="strip-central" style="left:${geometry.central[0].toFixed(3)}%;width:${(geometry.central[2]-geometry.central[0]).toFixed(3)}%"></span><i style="left:${geometry.marker.toFixed(3)}%"></i></span>`;
  }
  function timelineGeometry(points, anchors, width = 700) {
    if (!points.length || points.some(p=>numeric(p.value)==null || !Number.isFinite(Date.parse(p.date+'T12:00:00Z')))) return null;
    const context = [numeric(anchors?.p25),numeric(anchors?.p75)].filter(n=>n!=null);
    const values = points.map(p=>Number(p.value)).concat(context);
    const scale=niceScale(values);
    if(!scale)return null;
    const {low,high,ticks}=scale;
    const longest=Math.max(...ticks.map(v=>axisFormat(v).length));
    const height=width<180?320:width<300?280:340, margin={left:Math.min(Math.max(44,longest*6.5+12),width*.4),right:24,top:width<180?140:100,bottom:38};
    const plotWidth=width-margin.left-margin.right, plotHeight=height-margin.top-margin.bottom;
    const dates=points.map(p=>Date.parse(p.date+'T12:00:00Z'));
    const span=dates.at(-1)-dates[0];
    const x=i=>margin.left+(span?(dates[i]-dates[0])/span:.5)*plotWidth;
    const y=n=>margin.top+(high-n)/(high-low)*plotHeight;
    const dateIndices=[0];
    for(let i=1;i<points.length-1;i++)if(x(i)-x(dateIndices.at(-1))>66 && x(points.length-1)-x(i)>66)dateIndices.push(i);
    if(points.length>1)dateIndices.push(points.length-1);
    return {width,height,margin,low,high,ticks,plotWidth,plotHeight,dateIndices,points:points.map((p,i)=>({x:x(i),y:y(p.value)})),
      band:context.length===2?{top:y(anchors.p75),bottom:y(anchors.p25),median:numeric(anchors.p50)==null?null:y(anchors.p50)}:null};
  }
  function clockTimelineGeometry(points, width = 700) {
    const values = points.flatMap(p=>[numeric(p.value),numeric(p.age)]).filter(n=>n!=null);
    if (!values.length) return null;
    // Placeholder coordinates only locate dates; missing estimates stay null.
    const geometry = timelineGeometry(points.map(p=>({...p,value:numeric(p.value) ?? numeric(p.age) ?? values[0]})),
      {p25:Math.min(...values),p75:Math.max(...values)},width);
    if (!geometry) return null;
    const y = v => v==null ? null : geometry.margin.top+(geometry.high-v)/(geometry.high-geometry.low)*geometry.plotHeight;
    return {...geometry,band:null,points:geometry.points.map((point,index)=>({x:point.x,
      y:y(numeric(points[index].value)),ageY:y(numeric(points[index].age))}))};
  }
  return {rangeGeometry, intervalPlot, populationPlot, laboratoryPlot, positionStrip, timelineGeometry, clockTimelineGeometry, niceScale, axisFormat, nearestPointIndex, bindInspection};
}));

;
/* Display facts only. Analysis coverage and scientific outputs stay unchanged. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ChronaReading=api;
}(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const validValue=value=>value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value));
  function confirmedCounts(primary={},additional={}){
    const core=Object.entries(primary).filter(([,row])=>row?.confirmed===true&&validValue(row.value)).length;
    const extra=Object.entries(additional).filter(([key,row])=>!(key in primary)&&row?.confirmed===true&&validValue(row.value)).length;
    return {core,additional:extra,total:core+extra};
  }
  function rowCounts(primary=[],additional=[]){
    const core=new Set(primary.filter(row=>validValue(row.value)).map(row=>row.field));
    const extra=new Set(additional.filter(row=>validValue(row.value)&&!core.has(row.field)).map(row=>row.field));
    return {core:core.size,additional:extra.size,total:core.size+extra.size};
  }
  function collectionDateLabel(value){
    if(!value)return 'Fecha no registrada';
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return 'Fecha por confirmar';
    const date=new Date(value+'T12:00:00Z');
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)return 'Fecha por confirmar';
    return new Intl.DateTimeFormat('es-CL',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(date);
  }
  function laboratoryLabel(evidence={}){
    const names=[...new Set(Object.values(evidence).map(row=>String(row?.laboratory||'').trim()).filter(Boolean))];
    return names.length>1?'Varios laboratorios':names[0]||'';
  }
  return {confirmedCounts,rowCounts,collectionDateLabel,laboratoryLabel};
}));

;
/* Session-only preparation of questions. No clinical interpretation or storage. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ChronaConsultation=api;
}(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const clean=value=>typeof value==='string'?value.trim().slice(0,500):'';
  const unique=values=>[...new Set((Array.isArray(values)?values:[]).map(clean).filter(Boolean))];
  function questionPlan(suggestions=[],draft,defaults=[]){
    const suggested=unique(suggestions),custom=unique(draft?.custom).filter(text=>!suggested.includes(text));
    const available=suggested.concat(custom);
    const selected=new Set(unique(draft?draft.selected:defaults));
    return {
      options:available.map(text=>({text,selected:selected.has(text),custom:custom.includes(text)})),
      selected:available.filter(text=>selected.has(text))
    };
  }
  function groupHighlights(highlights=[]){
    return {
      laboratory:highlights.filter(item=>item.laboratoryFlag),
      population:highlights.filter(item=>item.level==='outrange'||item.level==='suboptimal')
    };
  }
  return {questionPlan,groupHighlights};
}));

;
/* Reading progress only. Eligibility and scientific calculations stay in the application. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ChronaPdfReview=api;
}(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const valid=value=>value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value));
  function fieldState(item={},extracted){
    item ||= {};
    const issue=Boolean(item.unitError||item.conflict||item.pending);
    const corrected=Boolean(extracted&&valid(extracted.value)&&valid(item.value)&&Number(item.value)!==Number(extracted.value));
    const confirmed=Boolean(item.confirmed&&valid(item.value)&&!issue);
    return {issue,corrected,confirmed,eligible:valid(item.value)&&!issue,
      label:issue?'Necesita aclaración':corrected?(confirmed?'Corregido y confirmado':'Corregido, por confirmar'):(confirmed?'Confirmado':'Por confirmar')};
  }
  function progress(rows=[]){
    const states=rows.map(row=>fieldState(row.item,row.extracted));
    return {total:states.length,confirmed:states.filter(s=>s.confirmed).length,pending:states.filter(s=>!s.confirmed).length,issues:states.filter(s=>s.issue).length,eligible:states.filter(s=>s.eligible&&!s.confirmed).length};
  }
  function preserveEdit(previous,oldReading,current,newReading){
    return fieldState(previous,oldReading).corrected&&fieldState(previous,oldReading).eligible&&fieldState(current,newReading).eligible
      &&valid(newReading?.value)&&Number(oldReading.value)===Number(newReading.value)
      &&oldReading.unit===newReading.unit;
  }
  return {fieldState,progress,preserveEdit};
}));

;
/* The landing mascot, animated only while its educational panel is open. */
window.ChronaOrb=`<span class="neb-orb" aria-hidden="true">
        <canvas class="neb-canvas" width="160" height="160"></canvas><svg class="neb-face" viewBox="0 0 64 64" aria-hidden="true">
          <g class="mini-eyes">
            <ellipse cx="25" cy="31" rx="4.4" ry="5.4" fill="#fff"/>
            <ellipse cx="39" cy="31" rx="4.4" ry="5.4" fill="#fff"/>
            <g class="mini-pupils">
              <ellipse cx="25.4" cy="31.4" rx="2.3" ry="3" fill="#0b1030"/>
              <ellipse cx="38.6" cy="31.4" rx="2.3" ry="3" fill="#0b1030"/>
              <circle cx="26.3" cy="30" r=".8" fill="#fff"/><circle cx="39.5" cy="30" r=".8" fill="#fff"/>
            </g>
          </g>
          <path d="M29 39.5Q32 42 35 39.5" stroke="#9ff3ea" stroke-width="1.6" stroke-linecap="round" fill="none"/>
        </svg>
      </span>`;
window.paintChronaOrb=function(main){
  const ctx=main.getContext('2d');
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
  }
  let last=0;
  function frame(now){
    if(!main.isConnected)return;
    if(document.hidden||window.matchMedia('(prefers-reduced-motion: reduce)').matches||window.ChronaAccessibility?.isMotionReduced()){
      draw(4000);return;
    }
    if(now-last>=65){last=now;draw(now)}
    requestAnimationFrame(frame);
  }
  draw(4000);
  requestAnimationFrame(frame);
};

;
/* Consultation handout. The same object feeds the accessible preview and the local, single-page PDF. */
window.ChronaSheet=function(api){
  'use strict';
  const {state,spec,esc,date,fmt,unit,workflow,getRows,marked,flagged,series,open,favorites,drafts}=api;
  const $=s=>document.querySelector(s);
  const signed=n=>(n>0?'+':n<0?'−':'')+fmt(Math.abs(n));
  const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
  const title=key=>spec(key).label;
  const visit=()=>state().profile.labDate;
  const note='Selección para conversar en consulta. Lleva el informe original. CHRONA está en investigación y no realiza diagnósticos.';
  function reading(row){
    const evidence=state().inputEvidence[row.field];
    return /^\s*[<>≤≥]/.test(evidence?.printedValue||'')
      ?evidence.printedValue+' '+unit(evidence.printedUnit||row.unit):fmt(row.value)+' '+unit(row.unit||spec(row.field).unit);
  }
  function history(field,reduced){
    const entries=state().history,index=entries.findIndex(e=>e.id===state().ui.analysisId);
    const before=workflow.measurement(entries[index-1]||{},field),after=workflow.measurement(entries[index]||{},field);
    if(index<1)return {change:'Sin toma anterior en el historial',points:[]};
    const reason=workflow.comparisonReason(before,after);
    if(reason)return {change:'Sin diferencia calculada. '+reason.replace(';','.'),points:[]};
    const distance=days(before.date,after.date);
    if(!(distance>0))return {change:'Se necesitan dos fechas distintas.',points:[]};
    const prior=reduced?'hace '+distance+(distance===1?' día':' días'):date(before.date);
    const diff=after.value-before.value;
    const change='Anterior · '+fmt(before.value)+' '+unit(before.unit)+' ('+prior+') · '+(diff===0?'Sin cambio':'Cambio '+signed(diff)+' '+unit(after.unit));
    const samples=series(field);
    const points=samples.map(p=>({day:days(visit(),p.date),value:p.value}));
    return {change,points};
  }
  function resultRow(r,reduced){
    const {field}=r;
    const info=state().inputEvidence?.[field]||{};
    const ref=state().labReferences?.[field];
    const lab=api.lab(r,{laboratoryReferences:state().labReferences});
    // In the reduced view keep numeric ranges only. Never include free text from the file.
    const reference=reduced?((Number.isFinite(ref?.min)||Number.isFinite(ref?.max))?
      (Number.isFinite(ref.min)&&Number.isFinite(ref.max)?fmt(ref.min)+' – '+fmt(ref.max):
        Number.isFinite(ref.min)?'Límite inferior '+fmt(ref.min):'Límite superior '+fmt(ref.max))+
      ' '+unit(ref.unit||r.unit):'Ver informe original'):lab;
    const source=api.isDemo()?'Ejemplo':info.page?'Informe, pág. '+info.page:'Entrada confirmada';
    const origin=[source,...(reduced?[]:[info.laboratory,info.method])].filter(Boolean).join(' · ');
    const value=reading(r);
    return {field,name:title(field),value,ref:'Laboratorio · '+reference+(marked(r)?' · '+flagged(field):''),origin,...history(field,reduced)};
  }
  function graphXY(points,w,h){
    const values=points.map(p=>p.value);
    const low=Math.min(...values),high=Math.max(...values);
    return points.map(p=>[w*(p.day-points[0].day)/(-points[0].day),low===high?h/2:h-(p.value-low)/(high-low)*h]);
  }
  function mini(points){
    if(points.length<3)return '';
    const xy=graphXY(points,72,22);
    const desc=points.map(p=>'Día '+p.day+', '+fmt(p.value)).join('. ');
    return `<svg role="img" class="mini-trend" aria-label="${esc(desc)}" viewBox="-4 -4 80 30"><polyline fill="none" stroke="currentColor" stroke-width="1.6" points="${xy.join(' ')}"/>${xy.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.25" fill="currentColor"/>`).join('')}</svg>`;
  }
  function article(model){
    return `<div class="sheet-top"><h3>CHRONA</h3><b>${esc(model.title)}</b></div><p>${esc(model.visit)}</p>
      ${model.rows.map(r=>`<section><div><b>${esc(r.name)} · ${esc(r.value)}</b><small>${esc(r.ref)}</small>
      <small>${esc(r.change)}</small><small>${esc(r.origin)}</small></div>${mini(r.points)}</section>`).join('')}
      ${model.questions.length?'<h4>Mis preguntas</h4><ol>'+model.questions.map(q=>'<li>'+esc(q)+'</li>').join('')+'</ol>':''}
      ${model.caption?'<small>'+esc(model.caption)+'</small>':''}<small>${esc(note)}</small>`;
  }
  async function makePdf(model){
    const {PDFDocument,StandardFonts,rgb}=await import('../assets/pdf/pdf-lib-1.17.1.mjs');
    const doc=await PDFDocument.create({updateMetadata:false});
    doc.setTitle('CHRONA · Ficha de consulta');doc.setAuthor('CHRONA');doc.setLanguage('es-CL');
    const page=doc.addPage([595.28,841.89]);
    const [regular,bold]=await Promise.all([StandardFonts.Helvetica,StandardFonts.HelveticaBold].map(f=>doc.embedFont(f)));
    const ink=rgb(.06,.11,.24),mid=rgb(.22,.29,.41),violet=rgb(.32,.16,.68),sea=rgb(.01,.37,.4),line=rgb(.83,.85,.90);
    let y=788;
    const latin=text=>String(text).normalize('NFC').replace(/≤/g,'<=').replace(/≥/g,'>=').replace(/−/g,'-').replace(/μ/g,'µ').replace(/\s+/g,' ').trim();
    const draw=(text,x,y,size,font=regular,color=ink)=>page.drawText(latin(text),{x,y,size,font,color});
    function paragraph(text,size=10,font=regular,color=mid,width=506,x=44){
      const phrases=latin(text).split(' ');
      let current='';
      const flush=()=>{if(current){draw(current,x,y,size,font,color);y-=size*1.36;current=''}};
      for(let word of phrases){
        if(font.widthOfTextAtSize(current+' '+word,size)>width)flush();
        while(font.widthOfTextAtSize(word,size)>width){
          let step=1;
          while(step<word.length&&font.widthOfTextAtSize(word.slice(0,step+1),size)<=width)step++;
          current=word.slice(0,step);flush();word=word.slice(step);
        }
        current=(current+' '+word).trim();
      }
      flush();
    }
    const hr=()=>page.drawLine({start:{x:44,y},end:{x:551,y},color:line,thickness:.65});
    draw('CHRONA',44,y,19,bold,ink);draw(model.title,331,y+1,11,bold,violet);y-=30;
    paragraph(model.visit,12,bold,ink);y-=10;
    for(const r of model.rows){
      hr();y-=21;
      const top=y;
      const width=r.points.length>2?399:506;
      paragraph(r.name+' · '+r.value,12.2,bold,ink,width);y-=2;
      paragraph(r.ref,10,regular,ink,width);
      paragraph(r.change,9.8,regular,mid,width);
      paragraph(r.origin,9.2,regular,mid,width);
      if(r.points.length>2){
        const xy=graphXY(r.points,76,25).map(([a,b])=>({x:463+a,y:top-8-b}));
        xy.forEach((p,i)=>{
          if(i)page.drawLine({start:xy[i-1],end:p,color:sea,thickness:1.5});
          page.drawCircle({...p,size:2.25,color:sea});
        });
        draw(xy.length+' tomas',483,top-48,8,regular,mid);
      }
      y-=9;
    }
    if(model.questions.length){
      hr();y-=24;draw('Mis preguntas',44,y,13,bold,violet);y-=20;
      model.questions.forEach((q,i)=>{draw((i+1)+'.',44,y,10.7,bold,violet);paragraph(q,10.7,regular,ink,484,65);y-=6});
    }
    if(y<105)throw Error('page');
    y=83;hr();y-=16;
    if(model.caption)paragraph(model.caption,9);
    paragraph(note,9);
    return doc.save();
  }

  function brief(addField){
    const rows=getRows().filter(r=>r.value!=null);
    const byField=new Map(rows.map(r=>[r.field,r]));
    const key=api.key();
    const plan=api.questions();
    const questions=plan.selected;
    const customs=new Set(plan.options.filter(q=>q.custom).map(q=>q.text));
    const defaults=rows.filter(marked).concat(rows.filter(r=>favorites.has(r.field)));
    const start=defaults.length?defaults:rows.slice(0,1);
    const draft=drafts.get(key)||{items:new Set([...new Set(start.map(r=>r.field))].slice(0,4)),omit:new Set(),mode:'full'};
    draft.items=new Set([...draft.items].filter(f=>byField.has(f)));
    const full=addField&&!draft.items.has(addField)&&draft.items.size>=4;
    if(addField&&!full&&byField.has(addField))draft.items.add(addField);
    drafts.set(key,draft);
    const qset=new Set(questions.filter(q=>!draft.omit.has(q)).sort((a,b)=>Number(customs.has(b))-Number(customs.has(a))).slice(0,3));
    const checkbox=(attr,v,text,on)=>`<label><input type="checkbox" ${attr}="${esc(v)}" ${on?'checked':''}>${esc(text)}</label>`;
    open('Ficha para consulta',`<div class="sheet-builder"><div class="sheet-settings">
      <label for="sheetMode">Contenido del PDF</label>
      <select id="sheetMode"><option value="full">Para la consulta</option><option value="less">Datos reducidos</option></select>
      <p id="sheetNotice"></p>
      <details class="brief-options" ${full?'open':''}><summary>Elegir resultados <span id="briefCount"></span></summary>
        ${rows.map(r=>checkbox('data-pick',r.field,title(r.field)+' · '+reading(r),draft.items.has(r.field))).join('')}</details>
      <ol class="sheet-order" id="sheetOrder" aria-label="Orden de los resultados"></ol>
      <div id="sheetDetails">
      ${questions.length?`<details class="brief-options"><summary>Elegir preguntas <span id="briefQCount"></span></summary>${questions.map((q,i)=>checkbox('data-pick-q',i,q,qset.has(q))).join('')}</details>`:''}
      <button class="text-action" type="button" id="editBrief">Editar preguntas</button>
      <label class="sheet-consent"><input id="nameInSheet" type="checkbox">Incluir mi nombre</label>
      </div>
      <p id="briefAlert" role="status"></p></div>
      <div><div class="sheet-kicker">Contenido de la ficha · 1 página</div>
      <article id="briefPreview" class="brief-paper"></article></div></div>
      <div class="sheet-check"><label class="sheet-consent" id="sheetProof" hidden><input id="approveSheet" type="checkbox">Revisé el nombre y el texto personal que incluiré.</label>
      <small id="briefLength" role="status"></small></div>
      <div class="brief-bar"><button type="button" class="button button-primary" id="saveSheet">Descargar PDF sin cifrar</button>
      <button type="button" class="button button-quiet" id="printBrief">Imprimir ficha</button>
      <button type="button" class="button button-quiet" id="showSheet">Presentar</button></div>`);
    const mode=$('#sheetMode'),name=$('#nameInSheet'),alert=$('#briefAlert'),order=$('#sheetOrder');
    const proof=$('#approveSheet');
    mode.value=draft.mode;
    let model,dragged,generation=0;
    function buttons(){
      const empty=!model.rows.length&&!model.questions.length;
      const held=!$('#sheetProof').hidden&&!proof.checked;
      for(const s of ['#saveSheet','#printBrief','#showSheet'])$(s).disabled=empty||held;
    }
    function preview(){
      const reduced=mode.value==='less';
      draft.mode=mode.value;
      generation++;
      alert.textContent='';
      const rows=[...draft.items].map(f=>resultRow(byField.get(f),reduced));
      if(reduced)name.checked=false;
      const person=name.checked?api.personName():'';
      model={rows,title:reduced?'Ficha con menos datos':'Ficha para consulta',
        visit:[api.isDemo()?'Datos simulados':'',person,reduced?'Toma seleccionada · Día 0':date(visit())].filter(Boolean).join(' · '),
        questions:reduced?[]:[...qset],
        caption:rows.some(r=>r.points.length>=3)?'Cada línea tiene su propia escala y muestra hasta seis mediciones comparables, hasta la toma elegida.':''};
      $('#sheetDetails').hidden=reduced;
      $('#sheetNotice').textContent=reduced?'Se omiten nombre, centro, método, fechas exactas y preguntas. La ficha aún contiene datos personales.':'Hasta cuatro resultados y tres preguntas. Revisa las fechas y el texto antes de compartir.';
      $('#briefCount').textContent=rows.length+'/4';
      if($('#briefQCount'))$('#briefQCount').textContent=qset.size+'/3';
      $('#sheetProof').hidden=!person&&!model.questions.some(q=>customs.has(q));
      proof.checked=false;
      order.innerHTML=rows.map((r,i)=>`<li data-reorder="${i}" draggable="true"><span>${esc(r.name)}</span>
        <button type="button" aria-label="Subir ${esc(r.name)}" data-shift="-1" ${i===0?'disabled':''}>↑</button>
        <button type="button" aria-label="Bajar ${esc(r.name)}" data-shift="1" ${i===rows.length-1?'disabled':''}>↓</button>
        <button type="button" aria-label="Quitar ${esc(r.name)}" data-shift="0">×</button></li>`).join('');
      $('#briefPreview').innerHTML=article(model);
      $('#briefLength').textContent=model.questions.join('').length>620?'Para conservar una página, acorta las preguntas largas.':'El PDF se crea aquí y se descarga sin cifrar.';
      buttons();
    }
    function move(i,j){
      const values=[...draft.items],value=values.splice(i,1)[0];
      if(!value)return;
      if(j>=0)values.splice(j,0,value);else $('[data-pick="'+value+'"]').checked=false;
      draft.items=new Set(values);preview();
      (order.querySelector('[data-reorder="'+Math.max(0,Math.min(j,values.length-1))+'"] button:enabled')||$('.sheet-settings summary')).focus({preventScroll:true});
    }
    order.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      const i=Number(b.closest('li').dataset.reorder),shift=Number(b.dataset.shift);
      move(i,shift?i+shift:-1);
    };
    order.ondragstart=e=>{dragged=Number(e.target.closest('li').dataset.reorder);e.dataTransfer.setData('text/plain','CHRONA')};
    order.ondragover=e=>{if(dragged!=null)e.preventDefault()};
    order.ondragend=()=>{dragged=null};
    order.ondrop=e=>{e.preventDefault();const li=e.target.closest('li');if(li&&dragged!=null)move(dragged,Number(li.dataset.reorder));dragged=null};
    $('#guideDialog').onchange=e=>{
      const input=e.target;
      if(input===proof){buttons();return}
      if(input===mode||input===name){preview();return}
      const isQ=input.hasAttribute('data-pick-q');
      if(!isQ&&!input.hasAttribute('data-pick'))return;
      const group=isQ?qset:draft.items,item=isQ?questions[Number(input.dataset.pickQ)]:input.dataset.pick;
      if(input.checked&&group.size>=(isQ?3:4)){input.checked=false;alert.textContent='Quita una selección antes de añadir otra.';return}
      if(input.checked)group.add(item);else group.delete(item);
      if(isQ)draft.omit=new Set(questions.filter(q=>!qset.has(q)));
      preview();
    };
    $('#editBrief').onclick=()=>{$('#guideDialog').close();api.routeTo('consulta');$('#consultationQuestionEditor').open=true;$('#consultationCustomQuestion').focus()};
    $('#showSheet').onclick=()=>{
      const copy=model;
      open('Para conversar en consulta',`<article class="brief-paper sheet-present">${article(copy)}</article><button id="backToSheet" type="button" class="button button-secondary">Volver a editar</button>`);
      $('#backToSheet').onclick=()=>brief();
    };
    $('#printBrief').onclick=()=>{
      const paper=$('#printedBrief');paper.hidden=false;
      paper.innerHTML=article(model);paper.className='brief-paper';
      document.body.classList.add('print-brief');window.print();
    };
    $('#saveSheet').onclick=async e=>{
      const token=generation,btn=e.currentTarget;
      btn.disabled=true;btn.setAttribute('aria-busy','true');
      try{
        const bytes=await makePdf(model);
        if(!btn.isConnected||token!==generation||api.key()!==key)return;
        const file=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
        const a=document.createElement('a');a.href=file;a.download='chrona-ficha.pdf';
        document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(file),20000);
        $('#briefLength').textContent='Ficha preparada. El archivo descargado contiene información de salud.';
      }catch(e){
        if(!btn.isConnected||token!==generation)return;
        $('#briefLength').textContent=e.message==='page'?'La selección supera una página. Acorta las preguntas o quita un resultado. No se recortó el contenido.':'No se pudo crear el PDF. Para conservar caracteres especiales, usa «Imprimir ficha» y revisa la vista previa.';
      }finally{btn.removeAttribute('aria-busy');if(btn.isConnected)buttons()}
    };
    preview();
    if(full)alert.textContent='Ya hay cuatro resultados. Quita uno para añadir '+title(addField)+'.';
  }
  return brief;
};


;
/* Session actions. Preference storage is handled by the reading desk. */
window.ChronaSession = function (api) {
  "use strict";
  const {state, spec, esc, date, icon, fmt, unit, workflow, getRows} = api;
  const $ = sel => document.querySelector(sel);
  const favorites = new Set(), drafts = new Map();
  let scope = "all", opener;
  const dialog = () => $("#guideDialog");
  const star = '<svg class="ui-icon keep-star" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 3 6.6 7 .9-5.2 5 1.3 7-6.1-3.4-6.1 3.4 1.3-7-5.2-5 7-.9z"/></svg>';
  const eyes=window.ChronaOrb;
  const marked = row => row.value != null && Boolean(state().labReferences?.[row.field]?.flag);
  const flagged = field => {
    const flag=state().labReferences?.[field]?.flag;
    return flag === 'H' ? 'Alto según el informe' : flag === 'L' ? 'Bajo según el informe' : flag ? 'Marcado en el informe' : '';
  };
  const label = field => esc(spec(field).label);
  function result(row) {
    if (!row || row.value == null) return 'Sin dato en esta fecha';
    const e=state().inputEvidence?.[row.field];
    return esc(/^\s*[<>≤≥]/.test(e?.printedValue || '') ? e.printedValue+' '+unit(e.printedUnit || row.unit) : fmt(row.value)+' '+unit(row.unit || spec(row.field).unit));
  }
  function series(field) {
    // A miniature always stops at the open exam. Never bridge missing visits.
    const entries=state().history;
    const index=entries.findIndex(e=>e.id===state().ui.analysisId);
    if (index < 1) return [];
    const points=entries.slice(Math.max(0,index-5),index+1).map(e=>workflow.measurement(e,field));
    if (points.some((p,i)=>!p || !Number.isFinite(Date.parse(p.date)) || (i && (p.date<=points[i-1].date || workflow.comparisonReason(points[i-1],p))))) return [];
    return points;
  }
  function spark(points) {
    if(points.length<3)return '';
    const vals=points.map(p=>p.value), lo=Math.min(...vals), hi=Math.max(...vals);
    const start=Date.parse(points[0].date), range=Date.parse(points.at(-1).date)-start;
    const path=points.map(p=>[3+68*(Date.parse(p.date)-start)/range,hi===lo?14:23-18*(p.value-lo)/(hi-lo)]);
    const text=points.map(p=>date(p.date)+', '+fmt(p.value)+' '+unit(p.unit)).join('. ');
    return `<svg role="img" aria-label="${esc(text)}" class="mini-trend" viewBox="0 0 74 28"><polyline points="${path.join(' ')}" stroke="currentColor" stroke-width="1.65" fill="none"/>${path.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="2.4" fill="currentColor"/>`).join('')}</svg>`;
  }
  function pin(field,compact=false) {
    return `<button type="button" data-pin="${esc(field)}" aria-label="Favorito, ${label(field)}" aria-pressed="${favorites.has(field)}" title="${api.remember()?'Favorito en este navegador':'Favorito durante esta sesión'}">${star}${compact?'':'Favorito'}</button>`;
  }
  function actions(field) {
    return `<div class="reading-actions">${pin(field)}<button type="button" data-ask="${esc(field)}">${eyes} Ayuda de Chroni</button><button type="button" data-brief-item="${esc(field)}">${icon('consultation')} Para mi consulta</button></div>`;
  }
  function cardExtra(row) {
    return `<div class="row-actions">${pin(row.field,true)}${spark(series(row.field))}</div>`;
  }
  function favoritesHTML() {
    if(!favorites.size)return '';
    const rows=getRows();
    return `<section class="watch"><h2>${star} Tus favoritos <small>${api.remember()?"En este navegador":"Durante esta sesión"}</small></h2><div>${[...favorites].map(field=>{
      const row=rows.find(r=>r.field===field);
      return `<button type="button" data-highlight-field="${esc(field)}"><span>${label(field)}<strong>${result(row)}</strong></span>${spark(series(field))}${icon('arrow-right')}</button>`;
    }).join('')}</div></section>`;
  }
  function filters(empty) {
    const panel=$("#quickScope");
    panel.hidden=empty;
    if(empty)return;
    const count=getRows().filter(marked).length;
    panel.innerHTML=[['all','Todos'],['lab','Marcados · '+count],['pin','Favoritos · '+favorites.size]].map(([key,text])=>
      `<button type="button" data-scope="${key}" aria-pressed="${key===scope}">${text}</button>`).join('')+
      (scope==='pin'?'<p>Usa la estrella para seguir un resultado entre fechas. <button type="button" data-desk-tune>Personalizar vista</button></p>':'');
  }
  function setScope(value){scope=value}
  function matches(row){return scope==='pin'?favorites.has(row.field):scope==='lab'?marked(row):true}
  function open(title,content) {
    const modal=dialog();
    opener=document.activeElement;
    modal.innerHTML=`<header><h2 id="guideHeading">${title}</h2><button type="button" class="icon-button" aria-label="Cerrar" autofocus>${icon('x')}</button></header>${content}`;
    modal.querySelector('header button').onclick=()=>modal.close();
    modal.showModal();
    modal.scrollTop=0;
  }
  const brief=window.ChronaSheet({...api,marked,flagged,series,open,favorites,drafts});
  function bind() {
    window.addEventListener('afterprint',()=>{
      document.body.classList.remove('print-brief');
      $('#printedBrief').replaceChildren();
      $('#printedBrief').hidden=true;
    });
    $('#briefBtn').onclick=()=>brief();
    dialog().addEventListener('close',()=>{
      dialog().onchange=null;
      if(dialog().open)return;
      if(opener?.isConnected && !opener.closest('[hidden]') && (document.activeElement===document.body||dialog().contains(document.activeElement)))opener.focus({preventScroll:true});
      dialog().replaceChildren();
    });
    document.addEventListener('click',e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      const {pin:field,scope:which,ask,briefItem}=btn.dataset;
      if(field){
        if(favorites.has(field)) favorites.delete(field);else favorites.add(field);
        const keep=favorites.has(field);
        api.onFavorite();

        const inHistory=!!btn.closest('#historyDashboard');
        for(const elem of document.querySelectorAll('[data-pin="'+field+'"]'))elem.setAttribute('aria-pressed',String(keep));
        if(scope==='pin'&&!keep){
          api.renderBiomarkers();
          if(!inHistory)$('#quickScope [data-scope=pin]')?.focus({preventScroll:true});
        } else filters(false);
        const status=$('#favoriteStatus');
        status.textContent=keep?(api.remember()?'Favorito en este navegador.':'Favorito hasta recargar o salir.'):'Se quitó de favoritos.';
        btn.title=status.textContent;
      }
      if(which) {
        scope=which;
        delete $('#biomarkerDetail').dataset.userSelected;
        api.renderBiomarkers();
        $('#quickScope [data-scope="'+scope+'"]').focus({preventScroll:true});
      }
      if(btn.hasAttribute('data-open-marks')){
        api.clearResultFilters();scope='lab';state().ui.comparisonView='laboratory';api.routeTo('biomarcadores');
      }
      if(ask)api.guide(ask);
      if(briefItem)brief(briefItem);
    });
    const zone=$('.pdf-upload'), file=$('#pdfFile');
    for(const evt of ['dragover','drop'])zone.addEventListener(evt,e=>{
      e.preventDefault();
      zone.classList.toggle('dragging',evt==='dragover');
      if(evt!=='drop'||$('#extractPdf').disabled)return;
      const files=e.dataTransfer.files;
      if(!files.length||Array.from(files).some(f=>!/\.(?:pdf|png|jpe?g)$/i.test(f.name))){
        $('#pdfStatus').textContent='Elige archivos PDF, JPG o PNG. La selección anterior no cambió.';return;
      }
      file.files=files;file.dispatchEvent(new Event('change',{bubbles:true}));
      $('#extractPdf').focus();
    });
    zone.addEventListener('dragleave',e=>{if(!zone.contains(e.relatedTarget))zone.classList.remove('dragging')});
  }
  function history(field){
    const control=$('#historyBiomarkerSelect');
    if(!control||!spec(field))return;
    let box=$('#trendFavorite');
    if(!box){box=document.createElement('div');box.id='trendFavorite';control.closest('.panel-toolbar').append(box)}
    box.innerHTML=pin(field);
  }
  function reset(){favorites.clear();drafts.clear();scope='all'}
  return {open,pin,spark,series,result,list:()=>[...favorites],setList:fields=>{favorites.clear();fields.forEach(f=>favorites.add(f))},bind,filters,actions,matches,cardExtra,history,favoritesHTML,setScope,reset};
};

;
/* The vault encrypts snapshots before storage. Its non-extractable key only lives in this tab. */
window.ChronaVault=function(api){
  'use strict';
  const {state,user,esc,toast}=api,$=s=>document.querySelector(s);
  const encoding=new TextEncoder(),decoding=new TextDecoder('utf-8',{fatal:true});
  const prefix='chrona.v9.local.',slot=()=>prefix+user().id;
  const context=()=>'chrona-v9-history:'+user().id;
  const archive='chrona-v9-portable';
  const random=n=>crypto.getRandomValues(new Uint8Array(n));
  const supported=()=>Boolean(isSecureContext&&window.crypto?.subtle);
  let key=null,salt='',current='',queue=Promise.resolve(true),ticket=0,writes=0,broken=false,askActive=false;
  const personal=()=>user()?.kind==='personal';
  function b64(value){
    const bytes=new Uint8Array(value);
    let str='';
    for(let pos=0;pos<bytes.length;pos+=16384)str+=String.fromCharCode(...bytes.subarray(pos,pos+16384));
    return btoa(str);
  }
  function bytes(s){
    if(typeof s!=='string'||!s||s.length>24*1024*1024)throw Error('format');
    return Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  }
  async function derive(secret,salt){
    const data=encoding.encode(secret.normalize('NFC'));
    try{
      const base=await crypto.subtle.importKey('raw',data,'PBKDF2',false,['deriveKey']);
      return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,
        {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    }finally{data.fill(0)}
  }
  function options(iv,purpose){
    return {name:'AES-GCM',iv,additionalData:encoding.encode(purpose),tagLength:128};
  }
  async function seal(payload,k,s,purpose){
    const iv=random(12),data=encoding.encode(JSON.stringify(payload));
    try{
      const box=await crypto.subtle.encrypt(options(iv,purpose),k,data);
      return JSON.stringify({format:'chrona-encrypted-v1',salt:s,iv:b64(iv),content:b64(box)});
    }finally{data.fill(0)}
  }
  async function unseal(source,pass,purpose){
    const input=JSON.parse(source);
    if(input?.format!=='chrona-encrypted-v1')throw Error('format');
    const salt=bytes(input.salt),iv=bytes(input.iv);
    if(salt.length!==16||iv.length!==12)throw Error('format');
    const k=await derive(pass,salt);
    const decrypted=new Uint8Array(await crypto.subtle.decrypt(options(iv,purpose),k,bytes(input.content)));
    try{return {key:k,salt:input.salt,data:JSON.parse(decoding.decode(decrypted))}}
    finally{decrypted.fill(0)}
  }
  function exists(){
    try{return personal()&&!!localStorage.getItem(slot())}catch(_){return false}
  }
  function promptSecret({title,description,create=false,submit,verify,cancel='Cancelar',kind='de este navegador'}){
    if(!supported()){toast('Abre el enlace seguro de CHRONA en un navegador actualizado.');return Promise.resolve(null)}
    if(askActive)return Promise.resolve(null);
    askActive=true;
    const dlg=$('#privacyPrompt');
    const passwordField=(id,label)=>`<label>${label}<input id="${id}" type="password" required minlength="15" maxlength="180" autocomplete="off" spellcheck="false"></label>`;
    dlg.innerHTML=`<form class="safe-form"><h2 id="privacyPromptTitle">${esc(title)}</h2>
      <p>${esc(description)}</p>
      ${create?'<p>Usa 15 caracteres o más y guarda la clave aparte. Si la pierdes, CHRONA no podrá recuperarla.</p>':''}
      ${passwordField('vaultPass',(create?'Nueva clave ':'Clave ')+kind)}
      ${create?passwordField('vaultRepeat','Repite la clave '+kind):''}
      <p id="promptFeedback" role="alert"></p><div class="safe-actions">
        <button type="submit" class="button button-primary" id="vaultGo">${esc(submit)}</button>
        <button type="button" class="button button-quiet" id="skipVault">${esc(cancel)}</button></div></form>`;
    return new Promise(resolve=>{
      let active=true;
      const done=value=>{
        if(!active)return;
        active=false;askActive=false;
        dlg.oncancel=null;
        dlg.querySelector('form').reset();dlg.close();dlg.replaceChildren();resolve(value);
      };
      const confirm=$('#vaultGo'),msg=$('#promptFeedback');
      $('#skipVault').onclick=()=>done(null);
      dlg.oncancel=e=>{e.preventDefault();done(null)};
      dlg.querySelector('form').onsubmit=async e=>{
        e.preventDefault();
        if(confirm.disabled)return;
        const pass=$('#vaultPass').value;
        if(pass.trim().length<15){msg.textContent='Escribe una clave de 15 caracteres o más.';return}
        if(create&&pass!==$('#vaultRepeat').value){msg.textContent='Las claves deben coincidir.';return}
        confirm.disabled=true;confirm.setAttribute('aria-busy','true');msg.textContent='Preparando el cifrado…';
        try{done(await verify(pass))}
        catch(_){
          if(active){
            msg.textContent=create?'No pudimos preparar el cifrado. Revisa el navegador.':'La clave o el archivo no coinciden. Tus datos anteriores siguen intactos.';
            confirm.disabled=false;confirm.removeAttribute('aria-busy');$('#vaultPass').select();
          }
        }
      };
      dlg.showModal();$('#vaultPass').focus();
    });
  }
  async function createKey(){
    if(key)return true;
    if(exists()){
      toast('Ya existe un historial protegido. Ábrelo en Privacidad antes de guardar cambios en este equipo.');
      return false;
    }
    const result=await promptSecret({title:'Proteger en este navegador',create:true,submit:'Usar esta clave',
      description:'Elige una clave distinta de la contraseña de acceso. Tus datos se cifran en esta pestaña y la clave no se envía al servidor.',
      verify:async pass=>{const s=random(16);return {key:await derive(pass,s),salt:b64(s)}}});
    if(!result)return false;
    if(exists()){toast('Hay una copia nueva en este navegador. Ábrela antes de continuar.');return false}
    key=result.key;salt=result.salt;current='';broken=false;
    return true;
  }
  async function unlock(){
    if(!exists()||key)return null;
    const source=localStorage.getItem(slot()),purpose=context();
    const result=await promptSecret({title:'Abrir datos protegidos',submit:'Abrir en esta pestaña',cancel:'Continuar sin abrir',
      description:'Tu historial o tus preferencias están cifrados en este navegador. Si continúas sin abrirlos, la copia seguirá protegida.',
      verify:async pass=>{
        const opened=await unseal(source,pass,purpose);
        const local=opened.data;
        if(local?.schema!==1||!Array.isArray(local.history)||local.history.length>500)throw Error('format');
        return opened;
      }});
    if(!result)return null;
    if(localStorage.getItem(slot())!==source){toast('Otra pestaña cambió la copia. Vuelve a abrirla.');return null}
    key=result.key;salt=result.salt;current=source;broken=false;
    return result.data;
  }
  function status(){
    if(!personal())return;
    const el=$('#vaultState');
    if(el)el.textContent=broken?'No se guardaron los últimos cambios. Descarga un respaldo antes de salir.':writes?'Guardando la copia cifrada…':
      key?(state().consent.storage?'Historial cifrado en este navegador.':'Solo preferencias cifradas.'):exists()?'Copia local cerrada.':'Solo durante esta sesión.';
    const enable=$('#historyProtection');
    if(enable)enable.textContent=key&&state().consent.storage?'Dejar de guardar el historial':!key&&exists()?'Abrir datos protegidos':'Activar historial cifrado';
    if($('#storageConsent'))$('#storageConsent').checked=Boolean(state().consent.storage);
    if($('#privacySaveNote'))$('#privacySaveNote').textContent=el?.textContent||'';
    const hint=$('#localHint');
    if(hint){
      hint.hidden=!(state().history.length||state().derived||broken||writes);
      hint.textContent=broken?'Hay cambios sin guardar':writes?'Guardando…':key&&state().consent.storage?'Historial cifrado en este navegador':'Temporal · Se borra al recargar o salir';
    }
  }
  const serial=(key,fn)=>navigator.locks?.request?navigator.locks.request(key,fn):fn();
  function save(){
    if(!personal()||!key)return Promise.resolve(!state().consent.storage);
    const id=ticket,k=key,s=salt,loc=slot(),purpose=context();
    const prefs=api.settings();
    const keep=state().consent.storage;
    const data={schema:1,storage:keep,timestamp:state().consent.timestamp,
      history:keep?structuredClone(state().history):[],preferences:prefs.remember?prefs:null};
    const write=async()=>{
      try{
        if(id!==ticket)return false;
        const output=keep||data.preferences?await seal(data,k,s,purpose):'';
        return await serial(loc,()=>{
          if(id!==ticket)return false;
          if((localStorage.getItem(loc)||'')!==current)throw Error('race');
          if(output)localStorage.setItem(loc,output);else localStorage.removeItem(loc);
          current=output;broken=false;
          if(!output){key=null;salt=''}
          return true;
        });
      }catch(error){
        broken=true;
        toast(error.message==='race'?'Otra pestaña cambió el historial. Guarda un respaldo y vuelve a abrirlo.':'No se pudo guardar en este equipo. Descarga un respaldo cifrado antes de salir.');
        return false;
      }finally{writes--;status()}
    };
    writes++;status();queue=queue.then(write,write);return queue;
  }
  function release(){
    ticket++;key=null;salt='';current='';broken=false;
  }
  function erase(){
    release();
    try{
      if(personal()){
        for(const item of [slot(),'chrona.desk.'+user().id,api.legacyKey()])localStorage.removeItem(item);
        if(localStorage.getItem(slot()))throw Error();
      }
      status();return true;
    }catch(_){toast('El navegador impidió borrar la copia. Elimina los datos del sitio en los ajustes de tu navegador.');return false}
  }

  function attach(record){
    if(!record)return;
    if(record.preferences?.remember)api.apply(record.preferences);
    if(record.storage){
      const ids=new Set(state().history.map(e=>e.id));
      state().consent.storage=true;
      state().consent.timestamp=record.timestamp;
      state().history.push(...record.history.filter(e=>!ids.has(e.id)));
      state().history.sort((a,b)=>a.labDate.localeCompare(b.labDate));
    }
    status();
  }
  async function history(requested){
    if(!personal())return false;
    if(requested&&!key&&exists()){
      if(state().history.length&&!confirm('¿Abrir el historial protegido e incluir los exámenes confirmados durante esta sesión?')){status();return false}
      const stored=await unlock();
      if(!stored){status();return false}
      attach(stored);api.afterRestore();
      if(!stored.storage&&stored.preferences?.remember){
        toast('Abrimos tus preferencias. Para guardar también los exámenes, activa el historial cifrado.');
        status();return false;
      }
    }
    if(requested&&!await createKey()){status();return false}
    if(!requested&&state().consent.storage&&!confirm('¿Eliminar el historial cifrado de este navegador? Los resultados abiertos seguirán en esta pestaña hasta salir.')){status();return false}
    const former=state().consent.storage;
    state().consent.storage=requested;
    state().consent.timestamp=requested?new Date().toISOString():null;
    const current=api.current();
    if(requested&&current&&!state().history.some(row=>row.id===current.id)){
      state().history.push(current);state().history.sort((a,b)=>a.labDate.localeCompare(b.labDate));
    }
    const ok=await save();
    if(!ok)state().consent.storage=former;
    status();api.update();
    if(ok)toast(requested?'Historial cifrado en este navegador.':'Se quitó el historial de este navegador. Las tomas activas siguen en la pestaña.');
    return ok;
  }
  async function portable(payload){
    return promptSecret({title:'Crear un respaldo cifrado',kind:'del respaldo',create:true,submit:'Cifrar y descargar',
      description:'Incluye tomas confirmadas y las notas que hayas guardado. Quedan fuera los archivos originales y las preguntas de consulta. Elige la clave para abrir este respaldo.',
      verify:async pass=>{
        const s=random(16);
        return seal(payload,await derive(pass,s),b64(s),archive);
      }});
  }
  async function readFile(file){
    if(!file||!file.size||file.size>24*1024*1024){toast('Elige un archivo .chrona de hasta 24 MB.');return null}
    const src=await file.text();
    return promptSecret({title:'Abrir respaldo cifrado',kind:'del respaldo',submit:'Revisar contenido',
      description:'Usa la clave elegida al descargar el archivo. El respaldo se abre en este dispositivo antes de elegir las tomas que quieres restaurar.',
      verify:async pass=>(await unseal(src,pass,archive)).data});
  }
  function bind(){
    if(!personal())return;
    $('#historyProtection').onclick=()=>history(!state().consent.storage);
    $('#storageConsent').onchange=async e=>{
      const input=e.currentTarget,requested=input.checked;input.disabled=true;input.checked=state().consent.storage;
      try{await history(requested)}finally{input.disabled=false}
    };
    window.addEventListener('storage',e=>{
      if(!user()||e.key!==slot()||e.newValue===current)return;
      if(key){broken=true;status();toast('La copia local cambió en otra pestaña. Descarga un respaldo antes de volver a abrirla.')}
      else status();
    });
    window.addEventListener('beforeunload',e=>{if((writes||broken)&&!document.body.classList.contains('is-leaving')){e.preventDefault();e.returnValue=''}});
    status();
  }
  return {save,history,bind,release,erase,status,attach,unlock,createKey,readFile,portable,exists,
    flush:()=>queue,dirty:()=>Boolean(writes||broken),isOpen:()=>Boolean(key)};
};


;
/* Portable backups contain confirmed inputs. Derived reports are rebuilt by the existing analysis endpoint. */
window.ChronaRecovery=function(api){
  'use strict';
  const {user,state,spec,keys,esc,toast,vault,date,session}=api;
  const $=s=>document.querySelector(s);
  const value=(v,n=120)=>typeof v==='string'?v.slice(0,n):'';
  const number=v=>Number.isFinite(v)?v:null;
  function exams(){
    const current=api.current(),history=state().history.slice();
    if(current&&!history.some(e=>e.id===current.id))history.push(current);
    return history.sort((a,b)=>a.labDate.localeCompare(b.labDate));
  }
  function pack(e){
    return {date:e.labDate,age:e.profile.ageYears,sex:e.profile.sex,journal:value(e.journal,800),
      example:!!(e.synthetic||e.profile?.id),values:keys.flatMap(key=>{
        const item=e.biomarkers?.[key]||e.supplementary?.[key];
        return item?.confirmed&&Number.isFinite(item.value)&&!item.unitError&&!item.pending&&!item.conflict?
          [{key,value:item.value,unit:item.unit,ref:e.labReferences?.[key],evidence:e.inputEvidence?.[key]}]:[];
      })};
  }
  const signature=e=>JSON.stringify([e.date,e.sex,e.age,e.example,e.values.map(v=>[v.key,v.value,v.unit,v.evidence?.laboratory||'',v.evidence?.method||'']).sort((a,b)=>a[0].localeCompare(b[0]))]);
  function checkRecord(e){
    if(!/^\d{4}-\d\d-\d\d$/.test(e.date)||new Date(e.date).toISOString().slice(0,10)!==e.date||
      !Number.isFinite(e.age)||e.age<18||e.age>100||!['male','female'].includes(e.sex)||
      !Array.isArray(e.values)||e.values.length<1||e.values.length>keys.length)throw Error('format');
    const seen=new Set();
    const values=e.values.map(v=>{
      if(!keys.includes(v.key)||seen.has(v.key)||v.unit!==spec(v.key).unit||!Number.isFinite(v.value))throw Error('unit');
      seen.add(v.key);
      const r=v.ref||{},p=v.evidence||{};
      return {key:v.key,unit:spec(v.key).unit,value:v.value,
        ref:v.ref?{texto:value(r.texto,160)||null,min:number(r.min),max:number(r.max),tipo:value(r.tipo,36),
          flag:value(r.flag,24)||null,originalUnit:value(r.originalUnit,42),unit:spec(v.key).unit,converted:!!r.converted}:null,
        evidence:v.evidence?{page:Number.isInteger(p.page)&&p.page>0?p.page:null,laboratory:value(p.laboratory,80),
          method:value(p.method,80),printedValue:value(p.printedValue,40),printedUnit:value(p.printedUnit,42),
          conversion:Number.isFinite(p.conversion?.factor)?{factor:p.conversion.factor,source:value(p.conversion.source,180)}:null}:null};
    });
    return {date:e.date,age:e.age,sex:e.sex,example:e.example===true,values,journal:value(e.journal,800)};
  }
  async function rebuild(e,signal){
    const biomarkers=Object.fromEntries(e.values.map(v=>[v.key,v.value]));
    const response=await api.apiFetch('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({age:e.age,sex:e.sex,biomarkers,unit_errors:{}}),signal});
    if(!response.ok)throw Error('analysis');
    const row={id:'analysis-'+crypto.randomUUID(),savedAt:new Date().toISOString(),labDate:e.date,
      profile:{id:e.example?'synthetic-recovered':null,label:e.example?'Ejemplo recuperado':'Examen recuperado',
        ageYears:e.age,sex:e.sex,labDate:e.date,contextFlags:[]},
      biomarkers:api.blank(),supplementary:api.blank(api.extra),labReferences:{},inputEvidence:{},derived};
    if(e.journal)row.journal=e.journal;
    for(const v of e.values){
      const target=row.biomarkers[v.key]||row.supplementary[v.key];
      Object.assign(target,{value:v.value,confirmed:true,source:v.evidence?.page?'pdf':'manual'});
      if(v.evidence)row.inputEvidence[v.key]=v.evidence;
      if(v.ref)row.labReferences[v.key]=v.ref;
    }
    return row;
  }
  function select(list,onSuccess){
    if(!Array.isArray(list)||!list.length||list.length>500)throw Error('invalid');
    const existing=exams().map(pack);
    const known=new Set(existing.map(signature));
    const rows=list.map(checkRecord).map(item=>{
      const hash=signature(item),duplicate=known.has(hash);
      known.add(hash);return {item,duplicate};
    });
    session.open('Recuperar exámenes',`<form id="restoreForm" class="safe-form">
      <p>Elige las tomas de la misma persona. Las identificadas como repetidas se omiten. Si hay una caída de conexión, se conserva el historial anterior.</p>
      <div class="restore-list">${rows.map(({item,duplicate},i)=>`<label class="safe-check"><input type="checkbox" name="row" value="${i}" ${duplicate?'disabled':'checked'}>
        <span><b>${esc(date(item.date))}${item.example?' · Ejemplo':''}</b>
        <small>${item.values.length} resultados · ${esc(item.age)} años ${duplicate?' · Repetido':''}</small></span></label>`).join('')}</div>
      <label class="safe-check"><input type="checkbox" required id="ackRestore"><span>Confirmo que las tomas son de la misma persona y autorizo recalcular los resultados con el motor actual de CHRONA. Se envían edad, sexo y valores al servidor privado.</span></label>
      <p id="restoreStatus" role="status"></p><button class="button button-primary" type="submit">Recuperar selección</button></form>`);
    const form=$('#restoreForm'),info=$('#restoreStatus');
    const controller=new AbortController();
    $('#guideDialog').addEventListener('close',()=>controller.abort(),{once:true});
    form.onsubmit=async e=>{
      e.preventDefault();
      const chosen=new FormData(form).getAll('row').map(i=>rows[Number(i)]).filter(r=>r&&!r.duplicate).map(r=>r.item);
      if(!chosen.length){info.textContent='Elige una toma que todavía no esté en el historial.';return}
      const combined=existing.concat(chosen);
      if(combined.some(r=>r.example)&&combined.some(r=>!r.example)){
        info.textContent='Elige los exámenes personales por separado de los ejemplos.';return;
      }
      const issue=api.historyIssue(combined);
      if(issue){
        info.textContent=issue+' Comprueba la selección y los exámenes de tu historial. No se agregó ninguna toma.';return;
      }
      const staged=[];
      const controls=form.querySelectorAll('button,input:enabled');
      controls.forEach(c=>c.disabled=true);
      const uid=user().id;
      try{
        for(const [i,item] of chosen.entries()){
          info.textContent='Comprobando toma '+(i+1)+' de '+chosen.length+'…';
          staged.push(await rebuild(item,controller.signal));
        }
        if(!form.isConnected||controller.signal.aborted||uid!==user()?.id)return;
        state().history.push(...staged);state().history.sort((a,b)=>a.labDate.localeCompare(b.labDate));
        api.afterRestore(staged.at(-1).id);
        const stored=state().consent.storage&&await vault.save();
        if(stored)onSuccess?.();
        $('#guideDialog').close();
        toast('Tomas recuperadas · '+staged.length+(stored?' · Copia local cifrada.':' · Solo en esta pestaña.'));
      }catch(_){
        info.textContent='No se pudo completar la recuperación. Revisa las tomas y la conexión.';
        controls.forEach(c=>c.disabled=false);
      }
    };
  }
  async function backup(){
    const items=exams().map(pack).filter(e=>e.values.length);
    if(!items.length){toast('Confirma un examen antes de hacer el respaldo.');return}
    const blob=await vault.portable({schema:'chrona-portable-v1',exams:items});
    if(blob)api.download('chrona-respaldo.chrona',blob,'application/octet-stream');
  }
  function bind(){
    if(user()?.kind!=='personal')return;
    $('#makeBackup').onclick=backup;
    $('#chooseBackup').onclick=()=>$('#backupFile').click();
    $('#backupFile').onchange=async e=>{
      const file=e.target.files[0];e.target.value='';if(!file)return;
      try{
        const bundle=await vault.readFile(file);
        if(!bundle)return;
        if(bundle.schema!=='chrona-portable-v1')throw Error('version');
        select(bundle.exams);
      }catch(_){toast('La copia no tiene un formato compatible. Se conservaron los exámenes actuales.')}
    };
  }
  return {bind,backup,exams,legacy:(rows,done)=>select(rows.map(pack),done)};
};


;
/* Account controls use authenticated, same-origin endpoints. Never log a credential or a code. */
window.ChronaSecurity=function(api){
  'use strict';
  const {session,esc,toast,user,vault,apiFetch}=api;
  const $=s=>document.querySelector(s);
  const stamp=sec=>new Date(sec*1000).toLocaleString('es-CL',{dateStyle:'medium',timeStyle:'short'});
  const actions={sign_in:'Inicio de sesión',sign_out:'Cierre de sesión',revoked:'Sesiones cerradas',mfa_enabled:'Segundo factor activado',mfa_disabled:'Segundo factor desactivado',
    recovery_used:'Uso de un código de recuperación',codes_renewed:'Códigos renovados',password_changed:'Contraseña actualizada'};
  const op=(name,title,style='secondary',id='')=>`<button type="button" class="button button-${style}" data-account-action="${name}" ${id?'id="'+id+'"':''}>${esc(title)}</button>`;
  let info,nonce=0;
  async function call(path,data){
    const response=await apiFetch('/api/auth/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
    const reply=await response.json();
    if(!response.ok)throw Error(reply.error||'No se completó la operación.');
    return reply;
  }
  async function dashboard(){
    const seq=++nonce;
    session.open('Privacidad y seguridad','<p role="status" id="securityProgress">Consultando el estado de tu cuenta…</p>');
    try{
      const data=await call('security');
      if(seq!==nonce||!$('#securityProgress')||!$('#guideDialog').open)return;
      info=data;
      const devices=data.devices.map(d=>`<li><div><b>${esc(d.label)}</b>
        <small>${d.current?'Esta sesión · ':''}${esc(stamp(d.seen))}</small></div>
        ${d.current?'':`<button type="button" class="text-action" data-revoke="${esc(d.id)}">Cerrar<span class="sr-only"> sesión de ${esc(d.label)}</span></button>`}</li>`).join('');
      session.open('Privacidad y seguridad',`<div class="security-settings">
        <section><h3>Verificación en dos pasos</h3>
        ${data.mfa?`<p>Activa · Quedan ${data.remaining} códigos de recuperación.</p>
        <div class="safe-actions">${op('recovery','Renovar códigos')}${op('disable','Desactivar','quiet')}</div>`:
        `<p>Al iniciar sesión también te pediremos un código de tu aplicación autenticadora.</p>${op('start','Activar verificación','primary','enableMFA')}`}</section>
        <section><h3>Sesiones abiertas · ${data.devices.length}</h3><ul class="device-list">${devices}</ul>
        ${data.devices.length>1?op('revoke','Cerrar las otras sesiones','secondary','revokeOthers'):''}
        <p>Se cierran al pasar 30 minutos de inactividad o al cumplirse 12 horas. Los nombres de dispositivos son aproximados.</p></section>
        <details><summary>Actividad reciente</summary><ol class="device-list">${data.events.map(e=>`<li>${esc(actions[e.action]||'Cambio en la cuenta')}<small>${esc(stamp(e.happened))}</small></li>`).join('')}</ol>
        <p>Se muestran las últimas 15 acciones de la cuenta. El registro conserva hasta 30 eventos, sin resultados ni informes.</p></details>
        <section><h3>Acceso y eliminación</h3><div class="safe-actions">${op('password','Cambiar contraseña')}${op('delete','Eliminar mi cuenta','quiet','deleteAccount')}</div>
        <p>La contraseña de acceso y la clave del historial cifrado son independientes.</p></section>
        <p id="accountNotice" role="status"></p></div>`);
    }catch(e){if($('#securityProgress'))$('#securityProgress').textContent=e.message}
  }
  const views={
    start:['Activar verificación','Confirma tu contraseña para vincular la aplicación autenticadora. Al activar el segundo factor se cerrarán las otras sesiones.','Continuar'],
    password:['Cambiar contraseña','Se cerrarán las demás sesiones. Tu clave de cifrado seguirá igual.','Cambiar contraseña'],
    disable:['Desactivar verificación','El segundo factor y sus códigos se retirarán. Las otras sesiones se cerrarán.','Desactivar'],
    recovery:['Renovar códigos','Los códigos anteriores dejarán de funcionar. Guarda los nuevos al terminar.','Generar códigos nuevos'],
    delete:['Eliminar la cuenta','Se eliminarán la cuenta, sus sesiones, la configuración del segundo factor y el historial local de este navegador. Las descargas y las copias en otros dispositivos deben eliminarse allí. Esta acción es permanente.','Eliminar definitivamente']
  };
  function proof(action){
    const [title,summary,submit]=views[action];
    session.open(title,`<form id="accountProof" class="safe-form">
      <p>${esc(summary)}</p>
      <label>Contraseña actual<input required type="password" name="password" maxlength="128" autocomplete="current-password"></label>
      ${info.mfa?'<label>Código nuevo de tu aplicación o código de recuperación<input required name="code" maxlength="40" autocomplete="one-time-code" spellcheck="false"></label>':''}
      ${action==='password'?'<label>Nueva contraseña · mínimo 15 caracteres<input required type="password" name="new_password" minlength="15" maxlength="128" autocomplete="new-password"></label><label>Repite la nueva contraseña<input required type="password" name="repeat" minlength="15" maxlength="128" autocomplete="new-password"></label>':''}
      ${action==='delete'?'<label class="safe-check"><input type="checkbox" id="eraseAccountConsent" required>Confirmo que quiero eliminar mi cuenta y entiendo qué datos se borrarán.</label>':''}
      <p class="account-error" role="alert"></p>
      <div class="safe-actions"><button type="submit" class="button button-primary">${esc(submit)}</button>${op('dashboard','Volver','quiet')}</div>
      </form>`);
    const form=$('#accountProof');
    form.onsubmit=async e=>{
      e.preventDefault();
      const fd=Object.fromEntries(new FormData(form)),msg=form.querySelector('[role=alert]'),btn=form.querySelector('[type=submit]');
      if(action==='password'&&fd.new_password!==fd.repeat){msg.textContent='Las contraseñas no coinciden.';return}
      delete fd.repeat;
      if(!form.checkValidity()||btn.disabled)return;
      const path=['start','disable','recovery'].includes(action)?'mfa/'+action:action;
      btn.disabled=true;
      try{
        const response=await call(path,fd);
        form.reset();
        if(action==='delete'){
          if(!vault.erase())alert('La cuenta se eliminó. Borra los datos de este sitio desde los ajustes del navegador para retirar la copia local.');
          api.leave(true);
          return;
        }
        if(!form.isConnected&&action!=='recovery')return;
        if(action==='start')setup(response);
        else if(action==='recovery')codes(response.codes);
        else{toast('Cambios guardados.');dashboard()}
      }catch(err){msg.textContent=err.message;btn.disabled=false}
    };
  }
  function setup(reply){
    session.open('Vincula tu aplicación',`<form class="safe-form" id="twoStepForm">
      <p>Escanea el QR con tu autenticador o copia la clave manual. Completa este paso en diez minutos.</p>
      <img class="account-qr" width="210" height="210" src="${esc(reply.qr)}" alt="Código QR de configuración de CHRONA">
      <details><summary>Ver clave manual</summary><code id="manualSeed">${esc(reply.key)}</code></details>
      <label>Código de seis dígitos<input id="verifyOTP" type="text" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" maxlength="6" required></label>
      <p class="account-error" role="alert"></p><div class="safe-actions"><button type="submit" class="button button-primary">Verificar y activar</button>${op('dashboard','Cancelar','quiet')}</div></form>`);
    const form=$('#twoStepForm'),btn=form.querySelector('[type=submit]');
    form.onsubmit=async e=>{
      e.preventDefault();
      if(!form.checkValidity()||btn.disabled)return;
      btn.disabled=true;
      try{
        const response=await call('mfa/confirm',{code:$('#verifyOTP').value});
        form.reset();codes(response.codes);
      }catch(err){form.querySelector('[role=alert]').textContent=err.message;btn.disabled=false}
    };
  }
  function codes(items){
    session.open('Guarda tus códigos',`<div class="safe-form"><p>La verificación está activa. Si pierdes el autenticador, cada código sustituye al segundo paso una sola vez. Guárdalos aparte de la contraseña. Solo los mostraremos ahora.</p>
      <ol id="recoveryList">${items.map(c=>`<li><code>${esc(c)}</code></li>`).join('')}</ol>
      <div class="safe-actions"><button type="button" id="saveRecovery" class="button button-secondary">Descargar códigos sin cifrar</button>${op('dashboard','Ya los guardé','primary')}</div></div>`);
    $('#saveRecovery').onclick=()=>api.download('chrona-codigos.txt','CHRONA · Códigos de un solo uso\n\n'+items.join('\n')+'\n','text/plain;charset=utf-8');
  }

  async function handleAction(e){
    const btn=e.target.closest('[data-account-action],[data-revoke]');
    if(!btn||btn.disabled)return;
    const op=btn.dataset.accountAction;
    if(op==='dashboard'){dashboard();return}
    if(views[op]&&info){proof(op);return}
    if(op==='revoke'||btn.dataset.revoke){
      if(!confirm(op==='revoke'?'¿Cerrar todas las demás sesiones?':'¿Cerrar la sesión elegida?'))return;
      btn.disabled=true;
      try{await call('device/revoke',{device:btn.dataset.revoke||'others'});dashboard()}
      catch(err){if($('#accountNotice'))$('#accountNotice').textContent=err.message;btn.disabled=false}
    }
  }
  let lastUse=Date.now(),posted=Date.now(),validating=false,lastFocus=null;
  const curtain=()=>$('#privacyCurtain');
  function cover(){
    if(!curtain()||curtain().open)return;
    lastFocus=document.activeElement.closest('.account-popover')?$('#accountMenuTrigger'):document.activeElement;
    $('#curtainMessage').textContent='La sesión sigue abierta. Cierra la sesión antes de dejar el equipo.';
    document.body.classList.add('is-covered');
    curtain().showModal();
    $('#privacyUncover').focus();
  }
  async function uncover(){
    if(!curtain()?.open||document.hidden)return;
    if(!api.demo()&&!await api.check()){
      if($('#curtainMessage'))$('#curtainMessage').textContent='No pudimos verificar la sesión. Revisa la conexión.';
      return;
    }
    document.body.classList.remove('is-covered');
    curtain().close();
    if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true});
    lastUse=Date.now();await heartbeat();
  }
  async function heartbeat(){
    if(api.demo()||!user()||validating||document.hidden||curtain()?.open)return;
    if(Date.now()-lastUse>=1800000){cover();return}
    if(lastUse<=posted||Date.now()-posted<60000)return;
    validating=true;
    try{await call('activity',{});posted=Date.now()}catch(_){cover()}
    finally{validating=false}
  }
  function bind(){
    $('#coverScreen').onclick=cover;
    $('#privacyUncover').onclick=uncover;
    $('#curtainExit').onclick=()=>$('#logoutAccount').click();
    curtain().addEventListener('cancel',e=>e.preventDefault());
    document.addEventListener('keydown',e=>{
      if(e.altKey&&e.shiftKey&&e.code==='KeyP'){e.preventDefault();cover()}
    });
    if(user().kind!=='personal')return;
    $('#manageAccount').onclick=dashboard;
    $('#secureAccount').onclick=dashboard;
    document.addEventListener('click',handleAction);
    window.addEventListener('pagehide',()=>{cover();vault.release()});
    window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)cover();
      else if(curtain()?.open)$('#privacyUncover').focus({preventScroll:true});
    });
    const activity=()=>{if(curtain()?.open||document.hidden)return;lastUse=Date.now();heartbeat()};
    for(const ev of ['pointerdown','keydown','input','wheel','touchstart'])document.addEventListener(ev,activity,{passive:true});
    // Idle expiry is enforced independently by the server. Checking it never renews a session.
    setInterval(async()=>{
      if(!user()||document.hidden||validating)return;
      if(Date.now()-lastUse>=1800000)cover();
      if(!await api.check())cover();
      await heartbeat();
    },60000);
  }
  return {bind,cover,dashboard};
};


;
/* Shared reading workspace. Scientific values come from the selected validated report. */
window.ChronaReadingDesk = function(api) {
  "use strict";
  const {state, session, spec, keys, esc, unit, fmt, date, icon, workflow, routeTo, toast, education} = api;
  const $ = q=>document.querySelector(q);
  const $$ = q=>Array.from(document.querySelectorAll(q));
  const label = field=>esc(spec(field).label);
  const todayView=()=>location.hash.slice(1)||'inicio';
  const signed = value => (value>0?'+':value<0?'−':'')+fmt(Math.abs(value));
  const menus = [];
  const options = {dense:false,hideGuide:false, summary:'full', remember:false, focus:'', sort:'default'};

  const fields = new Set(keys);

  const watched=()=>session.list();
  function settings() {
    return {...options,fields:watched()};
  }
  function apply(value) {
    if (!value || typeof value!=='object') return;
    options.dense=value.dense===true;
    options.hideGuide=value.hideGuide===true;
    document.documentElement.classList.toggle('guide-off',options.hideGuide);
    options.summary=value.summary==='quick'?'quick':'full';
    options.remember=!!value.remember;
    options.focus=fields.has(value.focus)?value.focus:'';
    options.sort=['name','marked','favorite'].includes(value.sort)?value.sort:'default';
    if (Array.isArray(value.fields)) session.setList(value.fields.filter(f=>fields.has(f)));
    document.documentElement.dataset.density=options.dense?'compact':'open';
    document.documentElement.dataset.summary=options.summary;
  }
  function save(){if(api.user()?.kind==='personal')return api.persist()}
  function restore(){
    if(options.focus)state().ui.selectedHistoryBiomarker=options.focus;
  }
  function reset(){
    apply({fields:[]});
    menus.forEach(m=>m.reset?.());
  }
  function sort(rows){
    if(options.sort==='default')return rows;
    const fav=new Set(watched());
    const rank = row=>options.sort==='marked'?Number(!state().labReferences?.[row.field]?.flag):options.sort==='favorite'?Number(!fav.has(row.field)):0;
    return rows.sort((a,b)=>Number(a.value==null)-Number(b.value==null)||rank(a)-rank(b)||spec(a.field).label.localeCompare(spec(b.field).label,'es'));
  }
  function openResult(field){
    if(!fields.has(field))return;
    if(!state().derived){library(field);return}
    state().ui.comparisonView='both';
    api.clearResultFilters();
    routeTo('biomarcadores');
    api.openBiomarkerDetail(field);
  }
  function prefs(){
    const draft=watched();
    const personal=api.user().kind==='personal';
    const check=b=>b?'checked':'';
    session.open('Personalizar mi vista',`<form id="deskPrefs" class="desk-form">
      <label>Resumen<select name="summary"><option value="full">Con evolución</option><option value="quick">Lectura rápida</option></select></label>
      <label>Indicador inicial<select name="focus"><option value="">Automático</option>${keys.map(k=>`<option value="${esc(k)}">${label(k)}</option>`).join('')}</select></label>
      <label>Orden de los resultados<select name="sort"><option value="default">Por panel</option><option value="name">Alfabético en cada panel</option><option value="marked">Marcados primero</option><option value="favorite">Favoritos primero</option></select></label>
      <label class="desk-check"><input name="dense" type="checkbox" ${check(options.dense)}> Usar listas compactas</label>
      <label class="desk-check"><input name="hideGuide" type="checkbox" ${check(options.hideGuide)}> Ocultar a Chroni</label>
      <section><h3>Orden de favoritos</h3><div id="sortFavorites"></div></section>
      ${personal?`<label class="desk-check"><input name="remember" type="checkbox" ${check(options.remember)}> Recordar mis preferencias y favoritos con cifrado</label>
       <small>Incluye los nombres de los indicadores elegidos, sin sus valores. Evita activarlo en un dispositivo compartido. Desactívalo y guarda para borrar estas preferencias.</small>`:
       '<small>Los ajustes del ejemplo duran hasta recargar o salir.</small>'}
      <div class="desk-submit"><button class="button button-primary" type="submit">Aplicar cambios</button></div></form>`);
    const form=$('#deskPrefs');
    for (const key of ['summary','focus','sort']) form.elements[key].value=options[key];
    function list(){
      $('#sortFavorites').innerHTML=draft.map((k,i)=>`<div class="desk-order"><b>${label(k)}</b>${['Subir','Bajar','Quitar'].map((action,j)=>`<button type="button" data-at="${i}" data-way="${j}" aria-label="${action} ${label(k)}" ${j===0&&!i||j===1&&i===draft.length-1?'disabled':''}>${action}</button>`).join('')}</div>`).join('')||'<small>Usa la estrella en Resultados para seguir un indicador.</small>';
    }
    list();
    $('#sortFavorites').onclick=e=>{
      const b=e.target.closest('[data-at]');if(!b)return;
      const i=+b.dataset.at, j=+b.dataset.way, to=j===0?i-1:i+1;
      if(j===2) draft.splice(i,1); else [draft[i],draft[to]]=[draft[to],draft[i]];
      list();
      const next=j===2?Math.min(draft.length-1,i):to;
      ($('[data-at="'+next+'"][data-way="'+j+'"]:enabled')||$('[data-at="'+next+'"]:enabled')||$('#deskPrefs [type=submit]')).focus();
    };
    form.onsubmit=async e=>{
      e.preventDefault();
      const fd=new FormData(form);
      if(fd.has("remember")&&!await api.prepareVault()){form.elements.remember.checked=options.remember;return}
      apply({...Object.fromEntries(fd),dense:fd.has('dense'),hideGuide:fd.has('hideGuide'),remember:fd.has('remember'),fields:draft});
      state().ui.selectedHistoryBiomarker=options.focus||watched()[0]||'glucose';
      save();$('#guideDialog').close();
      api.renderReportSummary();api.renderBiomarkers();
      if(todayView()==='trayectoria')api.renderHistory();
      $('#deskTune')?.focus({preventScroll:true});
    };
  }
  function library(initial){
    session.open('Biblioteca de biomarcadores',`<label class="desk-query">Buscar por nombre o sigla
      <input type="search" id="deskLibSearch" placeholder="Ej. glucosa, HDL o TSH" autocomplete="off"></label>
      <div id="deskBook" class="desk-book"></div><small>Contenido educativo de CHRONA pendiente de revisión profesional.</small>`);
    const search=$('#deskLibSearch'), box=$('#deskBook');
    const render=()=>{
      const matches=keys.filter(k=>api.matches(k,search.value)).sort((a,b)=>spec(a).label.localeCompare(spec(b).label,'es'));
      box.innerHTML=matches.map(k=>{const info=education[k];return `<details data-lib="${esc(k)}"><summary>${label(k)}</summary>
        <p>${esc(info?.whatIs)}</p><p>${esc(info?.whyMatters)}</p><p>${esc(info?.connects)}</p><p>${esc(info?.notMeaning)}</p>
        ${state().derived?`<button type="button" class="text-action" data-see="${esc(k)}">Ver en mi examen ${icon('arrow-right')}</button>`:''}</details>`}).join('')||'<p>No encontramos ese nombre. Prueba con una sigla o parte del nombre.</p>';
    };
    render();
    search.oninput=render;
    box.onclick=e=>{const btn=e.target.closest('[data-see]');if(btn){$('#guideDialog').close();openResult(btn.dataset.see)}};
    if(fields.has(initial)){
      const d=box.querySelector('[data-lib="'+initial+'"]');d.open=true;d.querySelector('summary').focus();
    }else search.focus();
  }
  function searchDesk(){
    const commands=[
      ['Resumen',()=>routeTo('inicio'),'Examen abierto'],
      ['Resultados',()=>routeTo('biomarcadores'),'Lista de biomarcadores'],
      ['Exámenes',()=>routeTo('examenes'),'Informes por fecha'],
      ['Evolución',()=>routeTo('trayectoria'),'Historial y comparación'],
      ['Por sistema',()=>routeTo('sistemas'),'Explorar el cuerpo'],
      ['Relojes biológicos',()=>routeTo('reloj'),'Métodos de investigación'],
      ['Preparar mi consulta',()=>routeTo('consulta'),'Preguntas e informe'],
      ['Biblioteca',()=>library(),'Guía de biomarcadores'],
      ['Personalizar mi vista',prefs,'Favoritos y lectura'],
      ['Ayuda y datos',()=>routeTo('mas'),'Privacidad y exportación'],
      ...menus.flatMap(m=>m.commands?.()||[])
    ];
    const exams=state().history.slice().reverse().map(entry=>[date(entry.labDate),()=>{api.load(entry.id);routeTo('inicio')},'Examen',entry.labDate]);
    const all=[...commands,...keys.map(k=>[spec(k).label,()=>openResult(k),state().derived?'Resultado':'Biblioteca','',k]),...exams];
    session.open('Buscar en CHRONA',`<label class="desk-query"><span class="sr-only">Nombre, fecha o sección</span>
      <input type="search" id="deskQuery" placeholder="Nombre, fecha o sección" autocomplete="off"></label>
      <p class="sr-only" role="status" id="deskMatches"></p><div id="deskHits" class="desk-hits"></div>`);
    const input=$('#deskQuery'), hits=$('#deskHits');
    function find(){
      const q=api.normalize(input.value);
      const results=all.flatMap(([name,fn,hint,alias,k],i)=>{
        if(!api.normalize([name,hint,alias].join(' ')).includes(q)&&(!k||!api.matches(k,q)))return [];
        return [`<button type="button" data-hit="${i}"><span>${esc(name)}</span><small>${esc(hint)}</small>${icon('arrow-right')}</button>`];
      });
      hits.innerHTML=results.join('')||'<p>Sin coincidencias. Prueba con otra fecha o palabra.</p>';
      $('#deskMatches').textContent=results.length+' coincidencias';
    }
    input.oninput=find;find();input.focus();
    const dlg=$('#guideDialog');
    hits.onclick=e=>{
      const btn=e.target.closest('[data-hit]');if(!btn)return;
      const action=all[+btn.dataset.hit][1];
      dlg.addEventListener('close',action,{once:true});dlg.close();
    };
    input.onkeydown=e=>{if(['Enter','ArrowDown'].includes(e.key)){e.preventDefault();const b=hits.querySelector('button');if(e.key==='Enter')b?.click();else b?.focus()}};
    hits.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
      e.preventDefault();
      const target=e.key==='Home'?hits.firstElementChild:e.key==='End'?hits.lastElementChild:e.key==='ArrowDown'?e.target.nextElementSibling:(e.target.previousElementSibling||input);
      target?.focus();
    };
  }
  // Only describe a change when the immediately preceding exam is compatible.
  function comparison(field) {
    const records=state().history;
    const i=records.findIndex(r=>r.id===state().ui.analysisId);
    if (i<=0) return {reason:i===0?'Primera fecha del historial.':'Guarda este examen en el historial para compararlo.'};
    const before=workflow.measurement(records[i-1],field), after=workflow.measurement(records[i],field);
    const reason=workflow.comparisonReason(before,after);
    if(reason||before.date>=after.date)return {reason:reason||'Se necesitan fechas de toma distintas.'};
    const diff=after.value-before.value;
    const description=diff===0?'Sin cambio':signed(diff)+' '+unit(after.unit);
    const percent=before.value>0&&Math.abs(diff/before.value)>=.0005?' ('+signed(+(100*diff/before.value).toFixed(1))+' %)':'';
    return {before,after,diff,description,percent};
  }
  function mini(field){
    const c=comparison(field);
    if(c.reason)return `<p class="desk-no-pair">${esc(c.reason)}</p>`;
    const points=session.series(field);
    return `<div class="desk-change"><span><strong>${esc(c.description)}</strong>${esc(c.percent)}<small>Anterior · ${esc(fmt(c.before.value))} ${esc(unit(c.before.unit))}, ${esc(date(c.before.date))}</small></span>${session.spark(points)}</div>`;
  }
  function summaryFlag(row){
    const f=row.field, flag=state().labReferences[f].flag;
    return `<button type="button" data-highlight-field="${esc(f)}"><span>${label(f)}</span><strong>${session.result(row)}</strong><small>${flag==='H'?'Alto':flag==='L'?'Bajo':'Marcado'}</small>${icon('arrow-right')}</button>`;
  }
  function bind(){
    restore();
    $('#searchDesk').onclick=searchDesk;
    $('#tunePrefs').onclick=prefs;
    $('#goLibrary').onclick=()=>library();
    document.addEventListener('click',e=>{
      if(e.target.closest('[data-desk-tune]'))prefs();
    });
    document.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!document.querySelector('dialog[open]')){
        e.preventDefault();searchDesk();
      }
    });
    menus.forEach(m=>m.bind?.());
  }
  function register(factory){
    if(factory)menus.push(factory({...api,comparison,openResult,watched,library,settings,apply,options}));
  }
  register(window.ChronaComparisonDesk);
  register(window.ChronaAtlasDesk);
  return {guide:f=>menus.forEach(m=>m.guide?.(f)),systems:list=>menus.forEach(m=>m.systems?.(list)),clocks:(list,data)=>menus.forEach(m=>m.clocks?.(list,data)),history:()=>menus.forEach(m=>m.history?.()),evolve:mode=>menus.forEach(m=>m.show?.(mode)),bind,register,reset,sort,mini,summaryFlag,remember:()=>options.remember,save,settings,apply,
    route:route=>menus.forEach(m=>m.route?.(route)),report:()=>menus.forEach(m=>m.report?.()),detail:(field,row)=>menus.map(m=>m.detail?.(field,row)||'').join(''),
    rendered:field=>menus.forEach(m=>m.rendered?.(field))};
};

;
/* Fixed synthetic profiles are always evaluated in the isolated demo origin. */
window.ChronaPractice=function(api){
  'use strict';
  const {esc,session,profiles,keys,extra,blank,spec,apiFetch}=api;
  const $=s=>document.querySelector(s);
  function link(id){
    const url=new URL('./app.html',location.href);
    if(id)url.searchParams.set('practica',id);
    return url.href;
  }
  const name=p=>p.label.replace('delta PhenoAge negativo','PhenoAge bajo la edad cronológica');
  function cards(chooser=false){
    return profiles().map(profile=>{
      const count=profile.measurements?.length||1;
      const label=name(profile);
      const small=count>1?'Cuatro fechas para comparar':profile.unit_errors?.crp?'Unidad por verificar':Object.keys(profile.biomarkers).length+' indicadores simulados';
      return `<a class="profile-card" href="${esc(link(profile.id))}" data-profile-id="${esc(profile.id)}"
        ${chooser?'':'target="_blank" rel="noopener noreferrer"'}>
        <strong>${esc(label)}</strong><small>${esc(small)}</small>${chooser?'':'<span class="sr-only">Abrir en otra pestaña</span>'}</a>`;
    }).join('');
  }
  async function entry(profile,measure,derived){
    const labDate=measure.labDate||'2026-07-14';
    const payload={age:profile.age,sex:profile.sex,biomarkers:measure.biomarkers,unit_errors:measure.unit_errors||profile.unit_errors||{}};
    const biomarkers=blank(),supplementary=blank(extra),inputEvidence={};
    for(const field of keys){
      const value=payload.biomarkers[field],data=biomarkers[field]||supplementary[field];
      if(!data||!Number.isFinite(value))continue;
      const error=payload.unit_errors[field];
      Object.assign(data,{value:error?null:value,unit:spec(field).unit,confirmed:!error,source:'demo',unitError:error||null});
      if(!error&&profile.measurements?.length)inputEvidence[field]={laboratory:'Laboratorio de ejemplo',method:'Serie simulada'};
    }
    return {id:profile.id+'-'+labDate,labDate,savedAt:labDate+'T12:00:00Z',synthetic:true,biomarkers,supplementary,
      profile:{id:profile.id,label:name(profile),sex:profile.sex,ageYears:profile.age,labDate,contextFlags:profile.contextFlags||[]},
      labReferences:{},inputEvidence,derived};
  }
  function menu(){
    session.open('Perfiles de ejemplo',`<p>Explora una situación a la vez. Cambiar de perfil reinicia esta práctica.</p>
      <div class="profile-list practice-list">
        <a class="profile-card" href="${esc(link())}"><strong>Carolina Muñoz</strong><small>Cuatro exámenes completos con PDF</small></a>${cards(true)}</div>`);
  }
  async function choose(fallback){
    $('#choosePractice').onclick=menu;
    const id=new URLSearchParams(location.search).get('practica');
    const profile=profiles().find(p=>p.id===id);
    if(!profile){
      if(id)api.toast('No encontramos ese perfil. Abrimos el ejemplo de Carolina.');
      return fallback;
    }
    const measures=profile.measurements?.length?profile.measurements:[profile];
    const entries=[];
    // Only publish a complete result set. An interrupted request cannot mix two examples.
    const result=await fetch('./datos/practica/'+encodeURIComponent(profile.id)+'.json',{credentials:'omit'});
    if(!result.ok)throw Error('No se pudo abrir la práctica.');
    const calculated=await result.json();
    if(calculated.length!==measures.length)throw Error('Práctica incompleta.');
    for(const [i,measurement] of measures.entries())entries.push(await entry(profile,measurement,calculated[i]));
    entries.sort((a,b)=>a.labDate.localeCompare(b.labDate));
    $('#activeExample').hidden=false;
    $('#practiceName').textContent=name(profile);
    $('#practiceHint').textContent=profile.unit_errors?.crp?'La unidad de la PCR no está confirmada. Se excluye del cálculo.':
      'Datos simulados. Esta práctica no se añade a tu historial.';
    $('#practiceChange').onclick=menu;
    $('.real-reading-entry').hidden=true;
    return {id,custom:true,synthetic:true,personName:name(profile),label:name(profile),entries};
  }
  return {cards,choose};
};

;
/* Group references and longitudinal readings are separate instruments.
 * No curve fitting. Points use only the seven quantiles provided for a particular group. */
window.ChronaComparisonDesk = function(api) {
  'use strict';
  const {state,session,keys,spec,esc,unit,fmt,date,icon,workflow,plots,openResult} = api;
  const $ = q=>document.querySelector(q);
  const $$ = q=>Array.from(document.querySelectorAll(q));
  const quantiles=[2.5,10,25,50,75,90,97.5], qkeys=['p2_5','p10','p25','p50','p75','p90','p97_5'];
  const fName=f=>esc(spec(f).label);
  const selected=b=>b?' selected':'';
  const active=b=>String(!!b);
  const ref=f=>api.referenceSpec(f);
  const valid=(b)=>b&&qkeys.every((k,i)=>Number.isFinite(b[k])&&(!i||b[k]>=b[qkeys[i-1]]));
  const groups=(f,sex)=>(ref(f)?.ranges?.[sex]||[]).filter(valid);
  const sexLabel={female:'Mujeres',male:'Hombres'};
  const allFields=()=>keys.filter(f=>groups(f,'female').length||groups(f,'male').length);
  const seriesFields=()=>keys.filter(f=>state().history.some(e=>workflow.measurement(e,f)));
  const fieldOptions=(fields,choice)=>[...fields].sort((a,b)=>spec(a).label.localeCompare(spec(b).label,'es')).map(f=>`<option value="${esc(f)}"${selected(f===choice)}>${fName(f)}</option>`).join('');
  const qLabel=i=>'P'+fmt(quantiles[i]);
  const groupLabel=b=>`${b.age_band} años · ${b.source}`;
  const time=d=>new Date(d+'T12:00:00Z').getTime();
  const periodFormat=new Intl.DateTimeFormat('es-CL',{timeZone:'UTC',day:'2-digit',month:'short',year:'numeric'});
  const periodDate=d=>Number.isFinite(time(d))?periodFormat.format(new Date(time(d))).replaceAll(' de ',' '):'Sin fecha';
  function groupExplorer(initial) {
    const fields=allFields();
    if(!fields.length){api.toast('Las referencias todavía no están disponibles.');return}
    const f=fields.includes(initial)?initial:fields.includes('glucose')?'glucose':fields[0];
    session.open('Explorar la población',`<div class="cohort"><p>Elige un grupo para conocer sus valores de referencia. Tu examen se mantiene igual.</p>
      <div class="cohort-choices"><label>Indicador<select id="cohortMarker">${fieldOptions(fields,f)}</select></label>
      <label>Sexo registrado<select id="cohortSex"></select></label>
      <label>Edad y estudio<select id="cohortGroup"></select></label></div>
      <div id="cohortChart"></div></div>`);
    const field=$('#cohortMarker'),sex=$('#cohortSex'),group=$('#cohortGroup');
    let bands=[],index=3;
    function chooseGroup(){
      const age=state().profile.ageYears;
      bands=groups(field.value,sex.value);
      const own=api.referenceBand(field.value,sex.value,age);
      group.innerHTML=bands.map((b,i)=>`<option value="${i}"${selected(b===own)}>${esc(groupLabel(b))}</option>`).join('');
      draw();
    }
    function chooseSex(){
      const prev=sex.value||state().profile.sex;
      sex.innerHTML=Object.entries(sexLabel).filter(([s])=>groups(field.value,s).length).map(([s,text])=>`<option value="${s}"${selected(prev===s)}>${text}</option>`).join('');
      chooseGroup();
    }
    function draw(){
      const b=bands[Number(group.value)],f=field.value;
      const panel=$('#cohortChart');
      if(!b){panel.innerHTML='<p>Sin datos para este grupo.</p>';return}
      const row=api.rows().find(r=>r.field===f);
      const prov=row?.reference_provenance;
      // Never attach the saved person's percentile to a different comparison group.
      const same=state().derived && prov?.source===b.source && prov?.sex===b.sex && prov?.age_band===b.age_band &&
        row.range_available && row.value!=null && !/^\s*[<>≤≥]/.test(state().inputEvidence?.[f]?.printedValue||'') &&
        qkeys.every(k=>row.percentile_anchors?.[k]===b[k]);
      const v=qkeys.map(k=>b[k]), u=esc(unit(ref(f).unit));
      const scale=plots.niceScale(v);
      const x=i=>76+quantiles[i]*5.55,y=i=>184-153*(v[i]-scale.low)/(scale.high-scale.low);
      const country=state().referenceData.metadata?.reference_sources?.[b.source]?.country;
      const axis=scale.ticks.filter((t,i,a)=>a.length<=5||i%2===0);
      panel.innerHTML=`<div class="cohort-source"><b>${esc(country||b.source)} · ${esc(sexLabel[b.sex])} de ${esc(b.age_band)} años</b>
        <small>${esc(b.source)} · ${esc(fmt(b.n))} personas${b.weighted?' · Con ponderación':''}</small></div>
        <p class="cohort-own">${same?`Grupo de tu examen · ${esc(fmt(row.value))} ${u}${row.percentile_label?' · '+esc(row.percentile_label):''}`:
          'Solo datos del grupo seleccionado. No se recalcula tu posición.'}</p>
        <figure class="cohort-figure">
        <svg viewBox="0 0 670 224" aria-hidden="true" focusable="false">
          <rect x="${x(2)}" y="20" width="${x(4)-x(2)}" height="164" fill="var(--inside-soft)" rx="6"/>
          ${axis.map(t=>{const cy=184-153*(t-scale.low)/(scale.high-scale.low);return `<path d="M76 ${cy}H631" stroke="var(--line)"/><text x="67" y="${cy+6}" text-anchor="end">${esc(plots.axisFormat(t))}</text>`}).join('')}
          <polyline points="${v.map((n,i)=>x(i)+','+y(i)).join(' ')}" stroke="var(--accent)" stroke-width="3" fill="none"/>
          ${v.map((n,i)=>`<circle cx="${x(i)}" cy="${y(i)}" r="6" fill="var(--surface)" stroke="var(--accent)" stroke-width="3"/>`).join('')}
          ${[0,2,3,4,6].map(i=>`<text x="${x(i)}" y="211" text-anchor="middle">${qLabel(i)}</text>`).join('')}
          <circle id="cohortCursor" r="10" stroke="var(--surface)" stroke-width="3" fill="var(--accent)"/>
        </svg>
        <figcaption>Valores en ${u} por percentil. La franja abarca la mitad central del grupo.</figcaption></figure>
        <p class="cohort-read" role="status"></p>
        <div class="cohort-picks" role="group" aria-label="Explorar los siete percentiles">${v.map((n,i)=>`<button type="button" data-quantile="${i}" aria-label="${qLabel(i)}, ${esc(fmt(n))} ${u}">${qLabel(i)}<b>${esc(fmt(n))}</b></button>`).join('')}</div>
        <p class="mini-caption">Se muestran siete percentiles del grupo. La línea conecta esos puntos. Los percentiles describen una posición en el grupo y no son metas de salud.</p>
        ${b.population_note?`<p class="mini-caption">${esc(b.population_note)}</p>`:''}`;
      const buttons=[...panel.querySelectorAll('[data-quantile]')];
      function select(i,focus=false){
        index=i;
        const bounds=b.percentile_ci?.[qkeys[i]];
        const marker=panel.querySelector('#cohortCursor');
        marker.setAttribute('cx',x(i));marker.setAttribute('cy',y(i));
        buttons.forEach((btn,j)=>btn.setAttribute('aria-pressed',active(i===j)));
        if(focus)buttons[i].focus({preventScroll:true});
        panel.querySelector('.cohort-read').textContent=`${qLabel(i)} · ${fmt(v[i])} ${unit(ref(f).unit)}. ${i===3?'Es la mediana de este grupo.':`Cerca del ${fmt(quantiles[i])} % de este grupo se sitúa en este valor o por debajo.`}`;
        if(bounds?.length===2&&bounds.every(Number.isFinite)&&b.percentile_ci.level){
          panel.querySelector('.cohort-read').textContent+=' Intervalo de confianza del '+fmt(100*b.percentile_ci.level)+' % para este percentil del grupo, de '+fmt(bounds[0])+' a '+fmt(bounds[1])+' '+unit(ref(f).unit)+'.';
        }
      }
      buttons.forEach((btn,i)=>{
        btn.onclick=()=>select(i);
        btn.onkeydown=e=>{const j={ArrowRight:Math.min(i+1,6),ArrowLeft:Math.max(i-1,0),Home:0,End:6}[e.key];if(j!=null){e.preventDefault();select(j,true)}};
      });
      const svg=panel.querySelector('svg');
      svg.onclick=e=>{const pos=(e.clientX-svg.getBoundingClientRect().left)/svg.getBoundingClientRect().width*670;select(plots.nearestPointIndex(v.map((_,i)=>({x:x(i)})),pos))};
      select(index);
    }
    field.onchange=chooseSex;sex.onchange=chooseGroup;group.onchange=draw;
    chooseSex();
  }
  function detail(f,row){
    if(!ref(f)?.ranges || !(groups(f,'female').length||groups(f,'male').length))return '';
    return `<button type="button" class="button button-secondary cohort-link" data-cohort="${esc(f)}">${icon('population')} Explorar por edad y sexo</button>`;
  }
  const series={fields:[],from:'',to:'',cursor:'',mode:'value',slice:null};
  const notes=new Map();
  const entryNote=e=>notes.get(e.id)||e.journal||'';
  const dateRange=()=>state().history.filter(e=>(!series.from||e.labDate>=series.from)&&(!series.to||e.labDate<=series.to));
  const filtered=()=>series.slice?dateRange().slice(series.slice[0],series.slice[1]):dateRange();
  function journal(entry){
    if(!entry)return;
    session.open('Nota del examen',`<form class="desk-form" id="noteEditor">
      <p>${esc(date(entry.labDate))}</p><label>¿Qué quieres recordar?
      <textarea name="body" rows="5" maxlength="800" placeholder="Contexto de la toma o preguntas pendientes">${esc(entryNote(entry))}</textarea></label>
      ${!api.isDemo()&&state().consent.storage?`<label class="desk-check"><input name="persist" type="checkbox" ${entry.journal?'checked':''}>Incluir en el historial de este navegador y en su exportación.</label>`:''}
      <small>Sin guardarla en el historial, la nota dura hasta recargar o salir. No se utiliza para calcular resultados.</small>
      <div class="desk-submit">${entryNote(entry)?'<button type="button" class="button button-quiet" id="deleteNote">Borrar nota</button>':''}
        <button class="button button-primary">Guardar nota</button></div></form>`);
    const form=$('#noteEditor');
    function commit(body){
      if(!state().history.includes(entry))return;
      if(body)notes.set(entry.id,body);else notes.delete(entry.id);
      if(form.elements.persist?.checked&&body)entry.journal=body;else delete entry.journal;
      api.persist();$('#guideDialog').close();
      history();
      $('#journalBtn')?.focus({preventScroll:true});
    }
    form.onsubmit=e=>{e.preventDefault();commit(form.elements.body.value.trim())};
    if($('#deleteNote'))$('#deleteNote').onclick=()=>commit('');
    form.elements.body.focus();
  }
  function measurementText(p){
    if(!p)return 'Sin dato confirmado';
    return p.limited?`${p.printedValue} ${unit(p.printedUnit||p.unit)}`:`${fmt(p.value)} ${unit(p.unit)}`;
  }
  const flagged=f=>f==='H'?'Alto':f==='L'?'Bajo':f?'Marcado':'';
  function lab(e,f){
    const r=e.labReferences?.[f];
    if(!r)return 'Sin referencia del laboratorio';
    return [r.texto,r.unit&&!String(r.texto).includes(r.unit)?unit(r.unit):'',flagged(r.flag)].filter(Boolean).join(' · ')||'Sin referencia del laboratorio';
  }
  function points(entries,f){
    let firstUnit='';
    const raw=entries.map(e=>workflow.measurement(e,f));
    return entries.map((e,i)=>{
      const p=raw[i];
      const row=e.derived?.biomarkers?.find(r=>r.field===f);
      const pct=row?.age_sex_percentile;
      let value=p?.value??null,reason='';
      if(!p)reason='Sin dato confirmado';
      else if(p.limited) reason='El informe indica un límite.';
      else if(!p.unit||p.unitError)reason='Unidad por confirmar.';
      else if(series.mode==='percentile'){
        if(!row?.range_available||row.percentile_censored||!Number.isFinite(pct)||pct<0||pct>100)reason='Sin percentil exacto comparable.';
        else value=pct;
      }else if(!firstUnit)firstUnit=p.unit;
      else if(p.unit!==firstUnit)reason='Otra unidad. Se omite del gráfico.';
      const gap=i>0?workflow.comparisonReason(raw[i-1],p):'';
      const sameGroup=i===0||series.mode!=='percentile'||workflow.commonAnchors([raw[i-1],p].filter(Boolean));
      return {e,p,row,value:reason?null:value,reason,gap:gap||(!sameGroup?'El grupo de referencia cambió.':'')};
    });
  }
  function geometry(data,width=730,height=146){
    const start=time(data[0].e.labDate), end=time(data.at(-1).e.labDate);
    const valid=data.filter(d=>Number.isFinite(d.value));
    if(!valid.length||!Number.isFinite(start+end))return null;
    const scale=series.mode==='percentile'?{low:0,high:100,ticks:[0,50,100]}:plots.niceScale(valid.map(d=>d.value));
    if(!scale)return null;
    const w=width-90;
    const x=i=>66+(end>start?(time(data[i].e.labDate)-start)/(end-start):.5)*w;
    const y=n=>height-23-(n-scale.low)/(scale.high-scale.low)*(height-43);
    const dots=data.map((d,i)=>({...d,x:x(i),y:d.value==null?null:y(d.value)}));
    const line=dots.map((d,i)=>d.y==null?'':`${i===0||dots[i-1].y==null||d.gap||d.x<=dots[i-1].x?'M':'L'}${d.x.toFixed(2)},${d.y.toFixed(2)}`).join(' ');
    return {dots,line,scale,y,height,width,unit:series.mode==='percentile'?'Percentil':unit(valid[0].p.unit)};
  }
  function graph(g,portable=false) {
    const {dots,line,scale,y,height,width}=g;
    const tick=scale.ticks;
    const ticks=tick.length>3?[tick[0],tick[Math.floor(tick.length/2)],tick.at(-1)]:tick;
    const color=portable?'#6535ab':'var(--accent)',ink=portable?'#172549':'var(--muted)',rule=portable?'#dadfeb':'var(--line)';
    return `${ticks.map(t=>`<path d="M66 ${y(t)}H${width-24}" stroke="${rule}" stroke-width="1"/><text x="56" y="${y(t)+5}" text-anchor="end" fill="${ink}" font-size="14">${esc(plots.axisFormat(t))}</text>`).join('')}
      <path d="${line}" fill="none" stroke="${color}" stroke-width="2.3" stroke-linejoin="round"/>
      ${dots.map((d,i)=>d.y==null?'':`<circle cx="${d.x}" cy="${d.y}" r="4.4" fill="${color}" stroke="${portable?'#fafbff':'var(--surface)'}" stroke-width="1.5"/>`).join('')}`;
  }
  function exportGraph(f,data) {
    const g=geometry(data,760,215);if(!g)return;
    const file=`<svg xmlns="http://www.w3.org/2000/svg" width="840" height="${365+data.length*25}" viewBox="0 0 840 ${365+data.length*25}">
    <rect width="100%" height="100%" fill="#fafbff"/><g font-family="Arial,sans-serif" fill="#1b2343">
    <text x="40" y="42" font-size="21" font-weight="bold">CHRONA · ${fName(f)} · ${esc(g.unit)}</text>
    <text x="40" y="70" font-size="14">${esc(date(data[0].e.labDate))} a ${esc(date(data.at(-1).e.labDate))}${api.isDemo()?' · Ejemplo simulado':''}</text>
    <g transform="translate(40,85)">${graph(g,true)}</g>
    ${data.map((d,i)=>`<text font-size="14" x="40" y="${318+25*i}">${esc(d.e.labDate)} · ${esc(measurementText(d.p))}${series.mode==='percentile'&&d.value!=null?' · P'+esc(fmt(d.value)):''} ${esc(d.reason||d.gap)}</text>`).join('')}
    <text x="40" y="${340+25*data.length}" font-size="13">Cada punto es una medición. Las líneas conectan mediciones comparables, sin proyectar valores futuros.</text></g></svg>`;
    api.download('chrona-'+f+'.svg',file,'image/svg+xml');
  }
  function optionsDates(entries){
    const counts=new Map(),seen=new Map();
    for(const {labDate} of entries)counts.set(labDate,1+(counts.get(labDate)||0));
    return entries.map(({id,labDate})=>{
      const n=1+(seen.get(labDate)||0);
      seen.set(labDate,n);
      const suffix=counts.get(labDate)>1?' · toma '+n+' de '+counts.get(labDate):'';
      return `<option value="${esc(id)}"${selected(series.cursor===id)}>${esc(date(labDate))}${suffix}</option>`;
    }).join('');
  }
  function buildSeries(){
    const fields=seriesFields(),panel=$('#seriesPanel');
    if(!fields.length){panel.innerHTML='<p>Guarda un examen con algún resultado confirmado para empezar.</p>';return}
    series.fields=series.fields.filter(f=>fields.includes(f));
    if(!series.fields.length){
      series.fields=[...new Set([state().ui.selectedHistoryBiomarker,...api.watched(),...fields].filter(f=>fields.includes(f)))].slice(0,2);
    }
    const years=[...new Set(state().history.map(e=>e.labDate.substring(0,4)))].filter(y=>/^\d{4}$/.test(y));
    panel.innerHTML=`<div class="series-header"><h2>Varias mediciones</h2>
      <div class="series-mode" role="group" aria-label="Qué mostrar">${[['value','Valores'],['percentile','Percentiles']].map(([k,v])=>`<button type="button" data-series-mode="${k}" aria-pressed="${active(series.mode===k)}">${v}</button>`).join('')}</div></div>
      <p class="mini-caption">Cada gráfico tiene su propia escala. Compara valores por fecha y evita comparar alturas entre gráficos. Las líneas solo unen mediciones comparables.</p>
      <div class="series-controls">${series.fields.map((f,i)=>`<div><label>Resultado ${i+1}<select data-track="${i}">${fieldOptions(fields.filter(k=>!series.fields.includes(k)||k===f),f)}</select></label>
      ${series.fields.length>1?`<button type="button" class="icon-button" data-drop-track="${i}" aria-label="Quitar ${fName(f)}">${icon('x')}</button>`:''}</div>`).join('')}
      ${series.fields.length<Math.min(4,fields.length)?'<button type="button" class="button button-secondary" id="newLine">Añadir indicador</button>':''}</div>
      <details class="series-time" ${series.from||series.to?'open':''}><summary>Elegir período</summary><div>
      <label>Desde<input type="date" id="seriesFrom" value="${esc(series.from)}"></label><label>Hasta<input type="date" id="seriesTo" value="${esc(series.to)}"></label>
      <label>Año<select id="seriesYear"><option value="">Todas las fechas</option>${years.map(y=>`<option value="${y}" ${selected(series.from===y+'-01-01'&&series.to===y+'-12-31')}>${y}</option>`).join('')}</select></label>
      <button type="button" class="text-action" id="resetPeriod">Restablecer</button></div></details>
      <div id="seriesContent"></div>`;
    $$('[data-track]').forEach(el=>el.onchange=()=>{series.fields[+el.dataset.track]=el.value;buildSeries();$('[data-track="'+el.dataset.track+'"]').focus({preventScroll:true})});
    $$('[data-drop-track]').forEach(el=>el.onclick=()=>{series.fields.splice(+el.dataset.dropTrack,1);buildSeries();$('[data-track="0"]').focus({preventScroll:true})});
    if($('#newLine'))$('#newLine').onclick=()=>{series.fields.push(fields.find(f=>!series.fields.includes(f)));buildSeries();$('[data-track="'+(series.fields.length-1)+'"]').focus()};
    $$('[data-series-mode]').forEach(b=>b.onclick=()=>{
      series.mode=b.dataset.seriesMode;
      $$('[data-series-mode]').forEach(x=>x.setAttribute('aria-pressed',active(b===x)));drawSeries();
    });
    const from=$('#seriesFrom'),to=$('#seriesTo'),year=$('#seriesYear');
    from.onchange=to.onchange=()=>{series.slice=null;series.from=from.value;series.to=to.value;year.value='';drawSeries()};
    year.onchange=()=>{series.slice=null;series.from=from.value=year.value?year.value+'-01-01':'';series.to=to.value=year.value?year.value+'-12-31':'';drawSeries()};
    $('#resetPeriod').onclick=()=>{year.value='';year.onchange()};
    drawSeries();
  }
  function drawSeries(){
    const panel=$('#seriesContent'), entries=filtered();
    if(!entries.length){panel.innerHTML=`<p role="status">${series.to&&series.from>series.to?'La fecha final debe ser posterior o igual a la inicial.':'No hay exámenes en estas fechas.'}</p>`;return}

    let current=entries.findIndex(e=>e.id===series.cursor);
    if(current===-1)current=entries.length-1;
    const width=Math.max(300,Math.min(panel.clientWidth-10,1024));
    const data=series.fields.map(f=>{const d=points(entries,f);return {f,d,g:geometry(d,width)}});
    const years=series.from&&series.from.endsWith('-01-01')&&series.to===series.from.slice(0,4)+'-12-31';
    const only=entries.length===1;
    const canZoom=entries.length>2;
    panel.innerHTML=`<div class="series-headline">${years?'Resumen de '+series.from.slice(0,4)+' · ':''}${entries.length} ${only?'examen':'exámenes'} · ${esc(periodDate(entries[0].labDate))}${only?'':' a '+esc(periodDate(entries.at(-1).labDate))}</div>
      <div class="shared-date"><label>Fecha señalada<select id="syncVisit">${optionsDates(entries)}</select></label>
      <div class="series-nav"><button type="button" data-move="-1" aria-label="Fecha anterior">‹</button><button type="button" data-move="1" aria-label="Fecha siguiente">›</button>
      <button type="button" id="narrowPeriod" ${canZoom?'':'disabled'}>Acercar</button><button type="button" id="wholePeriod" ${series.slice?'':'disabled'}>Alejar</button></div></div>
      <p id="seriesTalk" class="sr-only" role="status"></p>
      ${series.mode==='percentile'?'<p class="mini-caption">Cada percentil usa el grupo de edad y sexo de su fecha. No se unen grupos distintos ni se muestran límites como posiciones exactas.</p>':''}
      ${data.map(({f,g},i)=>`<section class="synced" data-track-row="${i}">
        <div class="track-name"><h3>${fName(f)}</h3><strong class="track-value"></strong></div>
        ${g?`<svg class="track-chart" viewBox="0 0 ${g.width} ${g.height}" aria-hidden="true">${graph(g)}
          <path class="sync-line" stroke="var(--muted)" stroke-dasharray="4 3" fill="none"/>
          <circle class="sync-dot" fill="var(--accent)" stroke="var(--surface)" stroke-width="3" r="8"/></svg>
        <div class="track-date"><span>${esc(periodDate(entries[0].labDate))}</span>${only?'':`<span>${esc(periodDate(entries.at(-1).labDate))}</span>`}</div>`:''}
        <div class="track-foot"><span class="track-context"></span>${g?`<button type="button" class="text-action" data-figure="${i}" aria-label="Descargar gráfico de ${fName(f)} en SVG">${icon('download')} SVG</button>`:''}</div>
      </section>`).join('')}
      <div class="series-footer"><button class="button button-secondary" id="openVisit" type="button">Abrir examen señalado</button><small>El SVG incluye valores y fechas sin cifrar. Guárdalo en un lugar privado.</small></div>
      <details class="track-table"><summary>Ver tabla de mediciones</summary>
      ${api.evidence.table('Valores confirmados',['Fecha',...series.fields.map(f=>spec(f).label)],entries.map((e,i)=>[date(e.labDate),...data.map(({d})=>measurementText(d[i].p)+(series.mode==='percentile'&&d[i].value!=null?' · P'+fmt(d[i].value):''))]))}</details>`;
    const select=$('#syncVisit'),rows=$$('[data-track-row]');
    function update(i,announce=true){
      if(i<0||i>=entries.length)return;
      current=i;series.cursor=entries[i].id;select.value=series.cursor;
      const feedback=[date(entries[i].labDate)];
      $$('[data-move]').forEach(btn=>btn.disabled=i+(+btn.dataset.move)<0||i+(+btn.dataset.move)>=entries.length);
      data.forEach(({f,d,g},j)=>{
        const block=rows[j],v=d[i];
        const txt=series.mode==='percentile'?(v.value==null?'Sin posición exacta':'P'+fmt(+v.value.toFixed(1))):measurementText(v.p);
        block.querySelector('.track-value').textContent=txt;
        feedback.push(spec(f).label+' '+txt);
        const src=v.row?.reference_provenance;
        const meta=series.mode==='percentile'?
          [measurementText(v.p),src?.source,src?.age_band?src.age_band+' años':'',src?.sex?sexLabel[src.sex]:'']:
          [v.p?.laboratory,lab(entries[i],f),v.p?.method];
        block.querySelector('.track-context').textContent=[periodDate(v.e.labDate),...meta,v.reason||v.gap].filter(Boolean).join(' · ');
        if(g){
          const dot=g.dots[i],cursor=block.querySelector('.sync-dot');
          block.querySelector('.sync-line').setAttribute('d',`M${dot.x} 12 V${g.height-16}`);
          cursor.setAttribute('visibility',dot.y==null?'hidden':'visible');
          if(dot.y!=null){cursor.setAttribute('cx',dot.x);cursor.setAttribute('cy',dot.y)}
        }
      });
      if(announce)$('#seriesTalk').textContent=feedback.join('. ');
    }
    select.onchange=()=>update(select.selectedIndex);
    $$('[data-move]').forEach(btn=>btn.onclick=()=>{update(current+(+btn.dataset.move));if(btn.disabled)select.focus({preventScroll:true})});
    rows.forEach((block,j)=>{
      const {g,f,d}=data[j];if(!g)return;
      const svg=block.querySelector('svg.track-chart');
      function choose(e,announce){
        const rect=svg.getBoundingClientRect();
        const i=plots.nearestPointIndex(g.dots,(e.clientX-rect.left)/rect.width*g.width);
        if(i!==current)update(i,announce);
      }
      svg.onpointermove=e=>{if(e.pointerType==='mouse'&&!e.buttons)choose(e,false)};
      svg.onclick=e=>choose(e,true);
      block.querySelector('[data-figure]').onclick=()=>exportGraph(f,d);
    });
    $('#narrowPeriod').onclick=()=>{
      const n=Math.max(2,Math.ceil(entries.length/2));
      const offset=series.slice?.[0]||0;
      const start=offset+Math.max(0,Math.min(current-Math.floor(n/2),entries.length-n));
      series.slice=[start,start+n];drawSeries();$('#syncVisit')?.focus({preventScroll:true});
    };
    $('#wholePeriod').onclick=()=>{series.slice=null;drawSeries();$('#syncVisit')?.focus({preventScroll:true})};
    $('#openVisit').onclick=()=>{api.load(entries[current].id);api.routeTo('inicio')};
    update(current);
  }
  function annotations(){
    const entries=state().history;
    const selectedEntry=entries.find(e=>e.id===state().ui.analysisId)||entries.at(-1);
    if(!selectedEntry)return;
    let slot=$('#journalArea');
    if(!slot){slot=document.createElement('div');slot.id='journalArea';$('.timeline-panel').append(slot)}
    slot.innerHTML=`<button type="button" id="journalBtn" class="text-action">${icon('file-plus-2')} ${entryNote(selectedEntry)?'Editar nota':'Añadir nota'}</button>
      <small>${esc(date(selectedEntry.labDate))}</small>
      ${entries.filter(e=>entryNote(e)).map(e=>`<button type="button" class="journal-line" data-journal="${esc(e.id)}"><small>${esc(periodDate(e.labDate))}</small>${esc(entryNote(e))}</button>`).join('')}`;
    $('#journalBtn').onclick=()=>journal(selectedEntry);
    $$('[data-journal]').forEach(b=>b.onclick=()=>journal(entries.find(e=>e.id===b.dataset.journal)));
  }
  function table(){
    const entries=state().history,fields=seriesFields();
    const panel=$('#matrixPanel');
    panel.innerHTML=`<header class="series-header"><h2>Historial completo</h2>
      <label>Buscar resultado<input type="search" id="matrixFind" autocomplete="off" placeholder="Ej. TSH"></label></header>
      <p class="mini-caption">Valores informados por fecha. Un espacio sin dato no equivale a cero.</p>
      <div id="matrix"></div>`;
    const input=$('#matrixFind');
    function render(){
      const filtered=fields.filter(f=>api.matches(f,input.value));
      $('#matrix').innerHTML=api.evidence.table('Resultados por fecha',['Resultado',...entries.map(e=>periodDate(e.labDate))],
        filtered.map(f=>[spec(f).label,...entries.map(e=>measurementText(workflow.measurement(e,f)))]));
    }
    input.oninput=render;render();
  }
  let mode='one';
  function show(next){
    mode=next;
    const hasData=state().history.length>0;
    $('#seriesNav').hidden=!hasData;
    if(!hasData||state().history.length<2&&mode==='pair')mode='one';
    $('#view-trayectoria').dataset.mode=mode;
    $('#seriesPanel').hidden=!hasData||mode!=='series';
    $('#matrixPanel').hidden=!hasData||mode!=='matrix';
    $$('[data-evolve]').forEach(b=>{
      b.setAttribute('aria-pressed',active(mode===b.dataset.evolve));
      b.hidden=b.dataset.evolve==='pair'&&state().history.length<2||b.dataset.evolve==='clocks'&&$('#clockTrendPanel').hidden;
    });
    if(mode==='one'&&hasData&&$('#historyChart').clientWidth)api.drawHistoryChart(state().ui.selectedHistoryBiomarker);
    else if(mode==='series')buildSeries();
    else if(mode==='matrix')table();
    else if(mode==='clocks')$('#clockTrendPanel').open=true;
    else if(mode==='pair')$('#historyComparisonPanel').open=true;
  }
  function history(){
    if(!state().history.length){
      notes.clear();
      series.fields=[];series.slice=null;series.from=series.to=series.cursor='';
      for(const id of ['#seriesPanel','#matrixPanel','#journalArea'])$(id)?.replaceChildren();
    } else annotations();
    if(series.slice&&series.slice[1]>dateRange().length)series.slice=null;
    show(mode);
  }
  function route(route){
    if(route==='trayectoria'){
      series.cursor=state().ui.analysisId;
      show('one');
    }
  }
  function navigate(next){
    api.routeTo('trayectoria');show(next);
    $('[data-evolve="'+mode+'"]')?.focus();
  }
  function bind(){
    $$('[data-evolve]').forEach(btn=>btn.onclick=()=>show(btn.dataset.evolve));
    $('#populationDesk').onclick=()=>groupExplorer(state().ui.selectedBiomarker);
    document.addEventListener('click',e=>{
      const pop=e.target.closest('[data-cohort]');if(pop)groupExplorer(pop.dataset.cohort);
      if(e.target.closest('[data-compare-exams]'))navigate('pair');
      if(e.target.closest('[data-clock-history]'))show('clocks');
    });
    // Resize the chart only when its containing width changes.
    let previousWidth=0,frame;
    new ResizeObserver(([entry])=>{
      const width=Math.round(entry.contentRect.width);
      if(width===previousWidth)return;
      previousWidth=width;
      cancelAnimationFrame(frame);
      if(width>0)frame=requestAnimationFrame(()=>{
        if(mode==='series'&&$('#seriesContent')&&$('#seriesPanel').getClientRects().length)drawSeries();
      });
    }).observe($('#seriesPanel'));
  }
  function commands(){
    return [['Explorar la población',()=>groupExplorer(state().ui.selectedBiomarker),'Edad y sexo'],
      ...(state().history.length>0?[['Varias mediciones',()=>navigate('series'),'Gráficos sincronizados'],['Historial completo',()=>navigate('matrix'),'Tabla por fecha']]:[]),
      ...(state().history.length>1?[['Comparar dos exámenes',()=>navigate('pair'),'Diferencias']]:[])];
  }
  return {bind,route,commands,detail,history,show,reset:()=>{notes.clear();series.fields=[];mode='one'}};
};

;
/* Anatomical navigation. The schematic points are examples, never organ scores. */
window.ChronaAtlasDesk = function(api) {
  "use strict";
  const {esc,fmt,unit,date,icon,state,session,systemLabel,spec,openResult}=api;
  const $=s=>document.querySelector(s);
  const $$=s=>Array.from(document.querySelectorAll(s));
  const clockText={
    phenoage:'¿Cómo se expresa en años un riesgo observado en la población?',
    chrona:'¿A qué edad se parece el patrón de mis análisis?',
    chrona_age:'¿Cómo se usa la referencia chilena para expresar el riesgo en años?'
  };
  // Landmarks are illustration coordinates, never computed from the results.
  const artwork='assets/atlas-v9.webp';
  const zones={
    immune_inflammatory:{label:'Ganglios',front:[359,301,178],back:[1180,288,178],
      text:'Los ganglios del cuello son una de las zonas relacionadas con las defensas. Aquí ves marcadores de la sangre.'},
    cardiometabolic:{label:'Corazón',front:[483,525,330],back:[1057,515,330],
      text:'Este grupo reúne grasas en la sangre, glucosa y otros indicadores que también pueden aparecer en otros sistemas.'},
    hematological:{label:'Sangre',front:[179,520,425],back:[1364,526,425],
      text:'Aquí ves las mediciones de células de la sangre. Los vasos del brazo sirven como guía visual.'},
    hepatic:{label:'Hígado',front:[335,644,653],back:[1223,644,653],
      text:'Aquí se agrupan las mediciones relacionadas con el hígado. Cada resultado tiene su propia referencia.'},
    metabolic:{label:'Páncreas',front:[456,729,605],back:[1080,717,605],
      text:'El páncreas es uno de varios órganos que intervienen en el uso de la energía. Estos resultados se miden en sangre.'},
    renal:{label:'Riñones',front:[498,785,871],back:[1041,773,871],
      text:'Los riñones se ven mejor desde la espalda. Este grupo incluye creatinina, nitrógeno ureico y minerales.'}
  };
  // These paths only enlarge the illustration's hit areas. Both sides share one selection.
  const contours={
    immune_inflammatory:[
      'M359 280v37M460 280v37','M1074 270v37M1181 270v37'],
    hematological:[
      'M283 390Q190 457 161 555L130 701M527 382Q634 447 656 557L678 697',
      'M958 410Q880 463 862 575L847 695M1295 410Q1377 485 1395 580L1414 695'],
    cardiometabolic:[
      'M418 477Q419 438 441 433L427 416L452 423L451 400L481 395L492 440L533 444L531 472L514 476Q557 527 540 579Q532 619 500 604Q390 565 418 477Z',
      'M1092 450Q1106 492 1096 552L1040 596Q1002 609 1002 557Q1007 490 1054 422L1085 426Z'],
    hepatic:[
      'M267 770Q214 568 349 584L513 625Q501 659 423 691L371 696Z',
      'M1150 613Q1311 530 1270 732Q1232 688 1180 678L1149 662Z'],
    metabolic:[
      'M347 763Q341 709 395 718Q454 720 511 697Q504 728 437 745L363 775Z',
      'M1021 710Q1048 698 1099 708L1161 711L1225 721L1172 741L1087 730Z'],
    renal:[
      'M320 754Q353 784 347 820Q277 846 291 758ZM488 732Q541 729 519 790Q507 829 472 820Q454 789 488 732Z',
      'M1076 745Q1069 768 1069 778Q1090 840 1027 817Q975 783 1029 724Q1070 702 1076 745ZM1180 784Q1161 749 1193 731Q1243 719 1246 785Q1236 841 1191 828Q1171 810 1180 784Z']
  };
  const controls={
    zoom:'<circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6M7 10h6M10 7v6"/>',
    out:'<circle cx="10" cy="10" r="6.8"/><path d="m15 15 6 6M7 10h6"/>',
    labels:'<path d="M3 4h9l9 9-8 8-10-10z"/><circle cx="8" cy="9" r="1.3"/>'
  };
  const toolIcon=key=>`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${controls[key]}</svg>`;
  let back=false,zoom=false,labels=true,current='all',expanded=null;
  let assetReady;
  function ensureAtlas(stage){
    if(!assetReady){
      const image=new Image();
      assetReady=new Promise((resolve,reject)=>{
        image.onload=resolve;
        image.onerror=reject;
        image.src=artwork;
      });
    }
    assetReady.then(()=>{if(stage.isConnected)stage.dataset.ready='true'}).catch(()=>{
      assetReady=null;
      if(!stage.isConnected)return;
      stage.dataset.ready='error';
      stage.innerHTML='<p role="status">No se pudo cargar la ilustración. Elige un sistema de la lista.</p>';
      stage.closest('.anatomy-panel').querySelector('.body-angles').hidden=true;
    });
  }
  const flag=f=>state().labReferences[f]?.flag;
  const mark=f=>flag(f)==='H'?'Alto':flag(f)==='L'?'Bajo':flag(f)?'Marcado':'';
  const chevron=()=>icon('chevron-down');
  function figure(){
    const stage=$('#bodyStage');
    if(!stage||stage.dataset.ready==='error')return;
    const side=back?'back':'front';
    const origin=back?1126:410;
    const center=zones[current]?.[side]||[origin,552];
    const scale=zoom?(current==='all'?1.36:1.72):1;
    const cx=zoom&&current!=='renal'?Math.max(origin-134,Math.min(origin+134,center[0])):origin;
    const cy=zoom?Math.max(320,Math.min(717,center[1])):512;
    // Both views share a 1152 × 1024 stage. Clip at the seam of the paired illustration.
    const x=a=>576+(a-cx)*scale, y=b=>512+(b-cy)*scale;
    const render=[];
    const buttons=[];
    for(const [id,zone] of Object.entries(zones)){
      if(zoom&&current!=='all'&&id!==current)continue;
      const [a,b,anchor]=zone[side];
      const px=x(a),py=y(b);
      if(py<32||py>994||px<32||px>1120)continue;
      const h=zoom&&current!=='all'?Math.min(914,Math.max(100,py)):anchor;
      const right=a>origin;
      const tx=right?1000:152, bend=right?866:286;
      const active=current===id;
      const line=`M${px} ${py} L${bend} ${h} H${tx}`;
      const trace=`<path class="atlas-trace" d="${contours[id][Number(back)]}" transform="translate(${x(0)} ${y(0)}) scale(${scale})"/>`;
      const node=(u,v)=>`<circle class="atlas-halo" cx="${u}" cy="${v}" r="35"/><circle class="atlas-pin" cx="${u}" cy="${v}" r="12"/>
        <circle class="atlas-hit" cx="${u}" cy="${v}" r="51"/>`;
      const second=id==='renal'?[back?1210:320,back?780:791]:
        id==='immune_inflammatory'?[back?1072:460,b]:
        id==='hematological'?[back?909:630,b]:null;
      render.push(`<g data-region="${id}" class="atlas-zone${active?' chosen':''}">
        ${trace}<path class="atlas-leader shadow-line" d="${line}"/><path class="atlas-leader" d="${line}"/>${node(px,py)}
        ${second?`<g class="atlas-pair">${node(x(second[0]),y(second[1]))}</g>`:''}</g>`);
      buttons.push(`<button type="button" class="atlas-point" data-body-point="${id}" aria-label="${zone.label} · ${esc(systemLabel(id))}" aria-controls="atlasReadout" aria-pressed="${active}"
        style="${right?'right':'left'}:3%;top:${h/10.24}%">${zone.label}</button>`);
    }
    stage.dataset.labels=String(labels);
    stage.innerHTML=`<svg viewBox="0 0 1152 1024" class="atlas-figure" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="atlasCrop"><rect x="${x(back?769:0)}" width="${766*scale}" height="1024"/></clipPath>
        <filter id="atlasDusk" color-interpolation-filters="sRGB">
          <feColorMatrix type="matrix" values="1 0 0 0 0   0 1 0 0 0   0 0 1 0 0   -1.95 -1.95 -1.95 0 5.63"/>
        </filter>
      </defs>
      <g clip-path="url(#atlasCrop)"><image class="atlas-art" x="${x(0)}" y="${y(0)}" width="${1536*scale}" height="${1024*scale}" href="${artwork}"/></g>
      ${render.join('')}</svg>${buttons.join('')}`;
    for(const btn of $$('#bodyGuide [data-atlas-view]')){
      const key=btn.dataset.atlasView;
      btn.setAttribute('aria-pressed',String(key==='zoom'?zoom:key==='labels'?labels:key===side));
      if(key==='zoom'){
        btn.innerHTML=toolIcon(zoom?'out':'zoom');
        btn.title=zoom?'Alejar':'Acercar';
        btn.setAttribute('aria-label',btn.title);
      }
    }
    ensureAtlas(stage);
  }

  const hasValue=row=>row?.value!=null && !api.item(row.field)?.unitError;
  const limited=f=>/^\s*[<>≤≥]/.test(state().inputEvidence?.[f]?.printedValue||'');
  const countText=n=>n===1?'1 resultado':n+' resultados';
  const activeExam=()=>esc(date(state().profile.labDate));
  function overview(list){
    const rows=list.map(s=>{
      const n=s.biomarkers.filter(hasValue).length;
      const preview=s.id==='cardiometabolic'?s.biomarkers.filter(row=>['ldl','total_cholesterol'].includes(row.field)):s.biomarkers;
      const name=systemLabel(s.id);
      const zone=zones[s.id].label;
      const examples=preview.slice(0,zone===name?2:1).map(r=>spec(r.field).label);
      if(zone!==name)examples.unshift(zone);
      const hint=examples.join(' · ');
      return `<button class="atlas-option" type="button" data-locate="${esc(s.id)}" aria-controls="atlasReadout">
        <span class="atlas-icon">${icon(s.id)}</span><span class="atlas-name">${esc(name)}<small>${esc(hint)}</small></span>
        <span class="atlas-count">${n?countText(n):'Sin datos'}</span>${chevron()}</button>`;
    }).join('');
    return `<h2 tabindex="-1" id="atlasHeading">Explora por sistema</h2>
      <p>Elige una zona de la figura o un grupo de la lista.</p>
      <div class="atlas-options">${rows}</div>
      <p class="atlas-foot">${icon('layers')}<span>Un resultado puede aparecer en varios sistemas.</span></p>`;
  }
  function laboratoryRange(row,lab){
    if(!lab?.texto)return '';
    // Only reformat a plain interval if both printed numbers match the parsed bounds.
    // Never reinterpret free text, inequalities, conversions or ambiguous separators.
    const pair=String(lab.texto).match(/^\s*(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*$/);
    const number=s=>Number(s.replace(',','.'));
    if(pair&&number(pair[1])===lab.min&&number(pair[2])===lab.max){
      const suffix=unit(lab.originalUnit||lab.unit||row.unit||'');
      return pair[1].replace('.',',')+'–'+pair[2].replace('.',',')+' '+suffix;
    }
    return api.lab(row,{laboratoryReferences:state().labReferences});
  }
  function marker(row,list){
    const f=row.field,label=esc(spec(f).label),valid=hasValue(row);
    const points=valid&&!limited(f)?session.series(f):[];
    const spark=session.spark(points);
    const shared=list.filter(s=>s.id!==current&&s.biomarkers.some(b=>b.field===f));
    const lab=state().labReferences?.[f];
    const range=laboratoryRange(row,lab);
    const status=api.item(f)?.unitError?'Unidad por verificar':'Sin dato confirmado';
    const labLine=range?'Laboratorio · '+esc(range):'';
    const badge=shared.length?`<span class="atlas-multi">${icon('layers')} También en ${esc(shared.map(s=>systemLabel(s.id)).join(', '))}</span>`:'';
    const tag=valid&&mark(f)?`<span class="atlas-flag">${mark(f)} según el laboratorio</span>`:'';
    const previous=points.at(-2);
    const trend=previous?`<span class="atlas-last">Anterior · ${esc(date(previous.date))} · <b>${esc(fmt(previous.value))} ${esc(unit(previous.unit))}</b>${spark}</span>`:'';
    const origin=shared.length?`<div class="atlas-shared">También en ${shared.map(s=>`<button type="button" data-shared="${esc(s.id)}" data-field="${esc(f)}">${esc(systemLabel(s.id))} ${icon('arrow-right')}</button>`).join('')}</div>`:'';
    const open=f===expanded;
    return `<div class="atlas-item">
      <button type="button" class="atlas-reading" data-reading="${esc(f)}" aria-controls="atlasInfo-${esc(f)}" aria-expanded="${open}">
        <span class="atlas-name">${label}${valid&&labLine?`<small>${labLine}</small>`:''}${tag}${badge}</span>
        ${spark}<strong${valid?'':' class="atlas-missing"'}>${valid?session.result(row):status}</strong>${chevron()}
      </button>
      <div class="atlas-extra" id="atlasInfo-${esc(f)}"${open?'':' hidden'}>
        ${valid&&!range?'<span>Sin rango del laboratorio en esta fecha.</span>':''}${trend}
        ${valid&&limited(f)?'<span>El informe indica un límite. No se estima una posición exacta.</span>':''}
        ${origin}
        <button type="button" class="atlas-more" data-open-marker="${esc(f)}">Ver detalle de ${label} ${icon('arrow-right')}</button>
      </div></div>`;
  }
  function readings(s,list){
    const heading=esc(systemLabel(s.id));
    const rows=s.biomarkers.map(row=>marker(row,list)).join('');
    return `<div class="atlas-switch">
      <button type="button" data-locate="all">${icon('arrow-right')} Todos los sistemas</button>
      <button type="button" aria-label="Sistema anterior" data-step="-1">${chevron()}</button>
      <button type="button" aria-label="Sistema siguiente" data-step="1">${chevron()}</button></div>
      <h2 tabindex="-1" id="atlasHeading">${heading}</h2>
      <p>${zones[s.id].text}</p>
      <div class="atlas-date">${icon('calendar-days')} ${activeExam()}</div>
      <div class="atlas-list">${rows}</div>
      <button class="atlas-more" type="button" id="viewSelected">Ver referencias poblacionales ${icon('arrow-right')}</button>`;
  }
  function reveal(element,align=false){
    if(!element)return;
    element.focus({preventScroll:true});
    const pos=element.getBoundingClientRect();
    const header=$('.topbar')?.getBoundingClientRect().bottom||0;
    if(align||pos.top<header||pos.bottom>innerHeight-85){
      window.scrollBy({top:pos.top-Math.max(header,0)-12,behavior:'instant'});
    }
  }
  function selectSystem(id,{focus=false,field=null,step=0}={}){
    const guide=$('#bodyGuide');
    const list=state().derived.systems;
    const selected=list.find(s=>s.id===id);
    const previous=current;
    current=selected?id:'all';
    expanded=field;
    if(!selected&&focus)zoom=false;
    $('#bodyGuide [data-map-jump]').firstChild.textContent=selected?'Ver resultados ':'Ir a la lista ';
    for(const card of $$('#systemsGrid article[data-system]'))card.hidden=!!selected&&card.dataset.system!==current;
    $('#systemsGrid').classList.toggle('one-system',!!selected);
    const readout=$('#atlasReadout');
    readout.innerHTML=selected?readings(selected,list):overview(list);
    figure();
    $('#atlasNotice').textContent=selected?systemLabel(id)+' · '+countText(selected.biomarkers.filter(hasValue).length):'Todos los sistemas';
    if(!focus)return;
    const narrow=readout.getBoundingClientRect().top>$('#bodyStage').getBoundingClientRect().bottom-1;
    if(!selected){
      if(narrow&&$('#bodyStage').dataset.ready!=='error')reveal($('#atlasMapFocus'),true);
      else reveal(guide.querySelector(`[data-locate="${previous}"]`));
    }else if(field)reveal(guide.querySelector(`[data-reading="${field}"]`),true);
    else {
      const target=step?guide.querySelector(`[data-step="${step}"]`):$('#atlasHeading');
      reveal(target);
      if(narrow||readout.getBoundingClientRect().top<0){
        const offset=Math.max(0,$('.topbar')?.getBoundingClientRect().bottom||0);
        window.scrollBy({top:readout.getBoundingClientRect().top-offset-2,behavior:'instant'});
      }
    }
  }
  function systems(list){
    const guide=$('#bodyGuide');
    if(!list?.length){guide.replaceChildren();return}
    guide.innerHTML=`<section class="anatomy" aria-label="Atlas interactivo">
      <div class="anatomy-panel">
        <div class="body-angles" role="group" aria-label="Vista anatómica" tabindex="-1" id="atlasMapFocus">
          <button type="button" data-atlas-view="front">Frente</button>
          <button type="button" data-atlas-view="back">Espalda</button>
          <button type="button" data-atlas-view="labels" title="Etiquetas" aria-label="Etiquetas">${toolIcon('labels')}</button>
          <button type="button" data-atlas-view="zoom"></button>
        </div>
        <div class="body-stage" id="bodyStage" role="group" aria-label="Zonas del cuerpo"></div>
        <div class="atlas-caption">Esquema orientativo · Ubicaciones aproximadas</div>
        <button type="button" class="atlas-jump" data-map-jump>Ir a la lista ${chevron()}</button>
      </div>
      <div class="atlas-inspector" id="atlasReadout"></div>
      <span class="sr-only" id="atlasNotice" role="status"></span>
    </section>`;
    guide.onclick=e=>{
      const btn=e.target.closest('button');
      const key=btn?.dataset.atlasView;
      if(key){
        if(key==='zoom')zoom=!zoom;
        else if(key==='labels')labels=!labels;
        else back=key==='back';
        figure();return;
      }
      const d=btn?.dataset||{};
      const id=d.locate||d.bodyPoint||e.target.closest('[data-region]')?.dataset.region;
      if(id){selectSystem(id,{focus:true});return}
      if(d.step){
        const i=list.findIndex(s=>s.id===current);
        selectSystem(list[(i+Number(d.step)+list.length)%list.length].id,{focus:true,step:d.step});return;
      }
      if(d.shared){selectSystem(d.shared,{focus:true,field:d.field});return}
      if(d.reading){
        expanded=expanded===d.reading?null:d.reading;
        for(const row of $$('#atlasReadout [data-reading]')){
          const open=row.dataset.reading===expanded;
          row.setAttribute('aria-expanded',String(open));
          row.nextElementSibling.hidden=!open;
        }
        reveal(btn);
        if(expanded&&btn.nextElementSibling.getBoundingClientRect().bottom>innerHeight-85)reveal(btn,true);
        return;
      }
      if(d.openMarker){
        openResult(d.openMarker);
        const detail=$('#biomarkerDetail');
        const backButton=document.createElement('button');
        backButton.type='button';
        backButton.className='atlas-return';
        backButton.textContent='Volver al atlas';
        backButton.onclick=()=>{
          api.routeTo('sistemas');
          reveal(guide.querySelector(`[data-reading="${expanded}"]`),true);
        };
        detail.prepend(backButton);
        reveal(backButton,true);
        return;
      }
      if(btn?.hasAttribute('data-map-jump'))reveal($('#atlasReadout .atlas-switch button')||$('#atlasHeading'),true);
      if(btn?.id==='viewSelected'){
        const card=$('#systemsGrid article:not([hidden])');if(!card)return;
        card.tabIndex=-1;reveal(card,true);
      }
    };
    function preview(event){
      const target=event.target.closest('[data-body-point],[data-region],[data-locate]');
      const id=target?.dataset.bodyPoint||target?.dataset.region||target?.dataset.locate;
      for(const item of guide.querySelectorAll('[data-body-point],[data-region],[data-locate]')){
        item.classList.toggle('atlas-preview',Boolean(id)&&[item.dataset.bodyPoint,item.dataset.region,item.dataset.locate].includes(id));
      }
    }
    guide.onpointerover=e=>{if(e.pointerType==='mouse')preview(e)};
    guide.onpointerleave=()=>preview({target:guide});
    guide.onfocusin=preview;
    guide.onfocusout=()=>preview({target:guide});
    guide.onkeydown=e=>{
      const el=e.target.closest('[data-body-point],[data-locate],[data-reading]');
      if(!el||!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
      const key=el.dataset.bodyPoint?'[data-body-point]':el.dataset.reading?'[data-reading]':'[data-locate]';
      const siblings=$$('#bodyGuide '+key).filter(b=>b.getClientRects().length);
      const i=siblings.indexOf(el);
      if(i<0)return;
      e.preventDefault();
      const index=e.key==='Home'?0:e.key==='End'?siblings.length-1:(i+(e.key==='ArrowUp'?-1:1)+siblings.length)%siblings.length;
      siblings[index].focus();
    };
    selectSystem(current,{field:expanded});
  }
  function requirement(clock) {
    const fields=clock.requirement.kind==='all'?clock.requirement.fields:api.mainFields;
    const summary=state().derived?.method_comparison?.find(r=>r.id===clock.id);
    const measured=f=>api.item(f)?.confirmed&&api.item(f).value!=null&&!api.item(f).unitError&&!summary?.missing?.includes(f);
    const missing=fields.filter(f=>!measured(f));
    const count=fields.length-missing.length;
    return `<details class="inputs-list"><summary>Ver biomarcadores · ${count} de ${fields.length} disponibles</summary>
      <p>${esc(clock.requires)}</p>
      <div>${fields.map(f=>`<button type="button" data-highlight-field="${esc(f)}">
      ${esc(spec(f)?.label||f)}<span>${measured(f)?session.result(api.rows().find(r=>r.field===f)):'Sin dato confirmado'}</span></button>`).join('')}</div>
      ${clock.requirement.kind==='coverage'?'<small>La lista muestra la cobertura del panel. El resultado proviene del modelo de investigación.</small>':''}</details>`;
  }
  function clocks(list,data){
    const panel=$('#clockChooser');
    if(!data){panel.replaceChildren();return}
    const summaries=data.method_comparison||[];
    const age=Number(state().profile.ageYears);
    const exact=s=>s?.status==='disponible'&&!s.out_of_model_range&&Number.isFinite(s.result)&&!/[<>≤≥]/.test(s.result_display||'');
    const positions=[age,...summaries.filter(exact).map(s=>s.result)].filter(Number.isFinite);
    const low=Math.max(0,Math.floor((Math.min(...positions)-5)/5)*5);
    const high=Math.ceil((Math.max(...positions)+5)/5)*5;
    const pos=n=>100*(n-low)/(high-low);
    const scale=Number.isFinite(age)&&age>0&&Number.isFinite(low+high)&&high>low;
    function row(clock){
      const s=summaries.find(item=>item.id===clock.id);
      const value=s?.status==='disponible'?s.result_display:'Sin cálculo';
      const missing=s?.missing_labels?.length?'Faltan '+s.missing_labels.join(', '):s?.unavailable_text;
      return `<button type="button" class="clock-overview" data-method="${esc(clock.id)}" aria-controls="clockCards">
        <span><b>${esc(clock.name)}</b><small>${esc(clockText[clock.id]||clock.question)}</small></span>
        ${scale&&exact(s)?`<span class="clock-axis" aria-hidden="true"><i style="left:${pos(age)}%"></i><em style="left:${pos(s.result)}%"></em></span>`:
          `<span class="clock-reason">${esc(s?.out_of_model_range?'Fuera de los límites del modelo':missing||'Sin posición exacta')}</span>`}
        <strong>${esc(value||'Sin cálculo')}</strong>${icon('chevron-down')}</button>`;
    }
    panel.innerHTML=`<section class="clock-desk">
      <header><div><small>Edad al tomar la muestra</small><h2>${scale?fmt(age)+' años':'Sin edad confirmada'}</h2></div>
      <button type="button" class="inline-chroni" data-guide-clock="all">${window.ChronaOrb} ¿Por qué difieren?</button></header>
      ${scale?`<div class="clock-legend"><span>Edad cronológica</span><span>Estimación del método</span><small>Escala de ${fmt(low)} a ${fmt(high)} años</small></div>`:''}
      ${list.map(row).join('')}
      <p>Los tres métodos responden preguntas diferentes. Elige uno para revisar sus datos, evidencia y limitaciones.</p></section>`;
    for(const clock of list){
      const card=$('#clockCards [data-clock="'+clock.id+'"]');
      if(!card)continue;
      const old=card.querySelector('.clock-extra');if(old)old.remove();
      const details=card.querySelector('.clock-technical');
      details?.insertAdjacentHTML('beforebegin',`<div class="clock-extra">
        <button class="inline-chroni" type="button" data-guide-clock="${esc(clock.id)}">${window.ChronaOrb} Entender este método</button>
        ${requirement(clock)}</div>`);
    }
    panel.querySelectorAll('[data-method]').forEach(button=>button.onclick=()=>{
      const card=$('#clockCards [data-clock="'+button.dataset.method+'"]');
      if(card){card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'start'})}
    });
  }
  const topics=[
    ['medida','¿Qué mide este resultado?','analisis resultado biomarcador que mide definicion'],
    ['rangos','¿Por qué hay dos referencias?','marca alto bajo normal rango poblacion laboratorio percentil'],
    ['cambio','¿Cómo leo los cambios entre fechas?','historico trayectoria diferencia cambio datos metodo unidad fecha evolucion'],
    ['clock','¿Cómo se calculan los relojes?','edad reloj modelo calculo metodos estimacion investigacion'],
    ['pdf','¿Cómo reviso mi informe?','pdf archivo incorrecto confirmar subir carga error extraccion imagen foto'],
    ['consulta','¿Qué puedo preguntar en mi consulta?','medico consulta pregunta especialista imprimir'],
    ['privacy','¿Dónde quedan los datos?','privacidad seguridad datos historial local nube']
  ];
  function guide(f,clockId){
    const field=api.keys.includes(f)?f:null;
    const row=field?api.rows().find(r=>r.field===field):null;
    const label=field?spec(field).label:'';
    const methods=api.clocks();
    const clock=methods.find(c=>c.id===clockId);
    const first=clockId?'clock':field?'medida':'pdf';
    const q=clock?'¿Cómo se interpreta '+clock.name+' y qué límites tiene en mi caso?':
      field?'¿Cómo se interpreta mi resultado de '+label+' en mi caso?':'¿Qué resultados de mi examen conviene revisar y por qué?';
    function answer(topic){
      if(topic==='medida'){
        if(!row)return 'Abre un resultado y elige Ayuda de Chroni para ver la información correspondiente.';
        const info=api.education[field];
        return [info?.whatIs, row.value!=null?'En este examen figura '+session.result(row)+'.':'Sin valor confirmado para esta fecha.',info?.connects,'Contenido educativo pendiente de revisión profesional.'].filter(Boolean).join(' ');
      }
      if(topic==='rangos'){
        const r=field?state().labReferences?.[field]:null;
        const population=row?.reference_provenance;
        const specific=r?[r.texto,unit(r.unit),mark(field)].filter(Boolean).join(' · '):'';
        const exact=row?.value!=null&&row?.range_available&&!/^\s*[<>≤≥]/.test(state().inputEvidence?.[field]?.printedValue||'');
        return ['El laboratorio indica el rango de su informe y las marcas que imprimió.',specific?'En tu informe, '+specific+'.':'',
          'La población muestra dónde se sitúa un valor en un grupo de edad y sexo. El centro del grupo no es una meta de salud.',
          exact&&population?['Tu referencia',population.source,population.age_band+' años',row.percentile_label].filter(Boolean).join(' · ')+'.':''].join(' ');
      }
      if(topic==='cambio'){
        const pair=field?api.comparison(field):null;
        return (pair?(pair.reason||pair.description+' frente al '+date(pair.before.date)+'.')+' ':'')+
          'Compara fechas, unidades, método y laboratorio. Una subida o bajada por sí sola no dice si tu salud mejoró. En Evolución puedes ver varias mediciones a la vez.';
      }
      if(topic==='clock'){
        if(clock)return clock.plain_language.text+' '+clock.requires+' '+clock.limit;
        return 'Clinical PhenoAge expresa un riesgo poblacional como edad. CHRONA Blood Age estima la edad a partir del patrón de sangre. Chrona Age expresa una señal de riesgo calibrada en Chile. No se promedian. Las métricas del estudio describen grupos y no son un intervalo personal.';
      }
      if(topic==='pdf')return 'En Exámenes, selecciona un PDF. Verifica la fecha de toma, los datos de la persona y las unidades antes de confirmar. Revisa primero los resultados con dudas. Si un valor se leyó mal, corrígelo con el informe a la vista.';
      if(topic==='consulta')return q;
      return api.isDemo()?'Este ejemplo trabaja con un perfil simulado. Los cambios duran hasta recargar o salir. Las descargas permanecen en tu dispositivo.':'La lectura de informes y los cálculos se realizan en el servidor de CHRONA. El historial es opcional en este navegador. Esta ayuda consulta textos incluidos en la aplicación. Los archivos descargados quedan bajo tu control.';
    }
    session.open(window.ChronaOrb+' Chroni',`<p class="guide-caption">${esc(label||clock?.name||'Guía de lectura')} · Ayuda local</p>
      <div id="guideReply" role="status"></div>
      <label class="desk-query">Buscar una pregunta<input type="search" id="guideQuery" autocomplete="off" placeholder="Ej. percentil o método"></label>
      <div id="guideTopics"></div>${state().derived?'<button type="button" class="button button-primary" id="guideToVisit">Preparar una pregunta</button>':''}
      <p class="mini-caption">Se consultan textos de CHRONA en este navegador. Esta ayuda no hace diagnósticos.</p>`);
    const reply=$('#guideReply'),links=$('#guideTopics'),query=$('#guideQuery');
    const activeTopics=topics.filter(([key])=>key!=='medida'||field);
    function show(key){
      const topic=activeTopics.find(([id])=>id===key);
      reply.innerHTML=`<b>${esc(topic[1])}</b><p>${esc(answer(key))}</p>`;
      links.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.topic===key)));
    }
    function match(){
      const terms=api.normalize(query.value).split(' ').filter(t=>t.length>2);
      const hits=activeTopics.filter(t=>terms.every(term=>api.normalize(t.join(' ')).includes(term)));
      links.innerHTML=hits.map(([key,title])=>`<button type="button" data-topic="${key}">${esc(title)} ${icon('arrow-right')}</button>`).join('')||'<p>No hay una pregunta con esas palabras. Prueba una palabra más breve.</p>';
    }
    query.oninput=match;match();show(first);
    query.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();links.querySelector('button')?.click()}};
    links.onclick=e=>{
      const button=e.target.closest('button');if(!button)return;
      show(button.dataset.topic);
      $('#guideDialog').scrollTo({top:0});
      reply.tabIndex=-1;reply.focus({preventScroll:true});
    };
    if($('#guideToVisit'))$('#guideToVisit').onclick=()=>{
      $('#guideDialog').close();
      api.routeTo('consulta');$('#consultationQuestionEditor').open=true;
      const area=$('#consultationCustomQuestion');
      if(!area.value)area.value=q;else api.toast('Conservamos tu borrador anterior.');
      area.focus();
    };
    const canvas=$('#guideDialog .neb-canvas');
    if(canvas)window.paintChronaOrb(canvas);
  }
  function bind(){
    const button=$('[data-guide-pdf]');
    if(button)button.insertAdjacentHTML('afterbegin',window.ChronaOrb);
    document.addEventListener('click',e=>{
      const clock=e.target.closest('[data-guide-clock]');if(clock)guide(null,clock.dataset.guideClock);
      if(e.target.closest('[data-guide-pdf]'))guide();
    });
  }
  return {bind,guide,systems,clocks,commands:()=>api.options.hideGuide?[]:[['Chroni',()=>guide(state().derived?state().ui.selectedBiomarker:null),'Ayuda local']],
    reset:()=>{current='all';expanded=null;zoom=back=false;labels=true}};
};

;
/* Render a single local page. No annotation scripts, network PDFs or permanent file cache. */
window.ChronaOriginal = function(api) {
  'use strict';
  const $=s=>document.querySelector(s);
  let current='', pageNo=1, zoom=1, selection=null, generation=0, loading, rendering, docPromise;
  const caption=text=>{$('#localPageStatus').textContent=text};
  const normalize=s=>String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\d]+/gu,' ').trim();
  function matchingRow(items, field, viewport) {
    if(!field || !field.original_value || !field.key || field.extraction_method==='indra_ocr')return;
    const candidates=new Set(api.names(field.key).filter(Boolean).map(normalize).filter(s=>s.length>=2));
    const token=String(field.original_value).trim().replace(',','.');
    const rows=[];
    for(const item of items){
      if(!item.str?.trim() || Math.abs(item.transform[1])>.1)continue;
      const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
      const h=Math.max(4,item.height*viewport.scale);
      const found=rows.find(r=>Math.abs(r.y-y)<Math.min(h,r.h)*.38);
      const line=found||{x,y,h,cells:[]};
      if(!found)rows.push(line);
      line.cells.push({x,text:item.str.trim()});
    }
    const matches=rows.filter(r=>{
      const row=r.cells.sort((a,b)=>a.x-b.x).map(i=>i.text).join(' ');
      // Only match the first number after a known exact analyte label.
      // This deliberately ignores a coincidental match in the reference column.
      const tokens=row.split(/\s+/);
      for(let i=1;i<tokens.length;i++){
        if(tokens[i].replace(',','.')!==token)continue;
        const prefix=normalize(tokens.slice(0,i).join(' '));
        if(candidates.has(prefix))return true;
      }
      return false;
    });
    return matches.length===1?matches[0]:null;
  }
  function dispose(id){
    if(id && id!==current)return;
    generation++;
    rendering?.cancel();
    loading?.destroy().catch(()=>{});
    rendering=null; loading=null; docPromise=null; selection=null; current='';
    const canvas=$('#localPage');
    if(canvas){canvas.width=canvas.height=0;canvas.hidden=true}
    $('#localPageStatus')?.replaceChildren();
    $('#localPagePosition')?.replaceChildren();$('#localReadout')?.replaceChildren();
    if($('#pdfOriginalPanel'))delete $('#pdfOriginalPanel').dataset.highlight;
  }
  async function openLocal(source,id) {
    const lib=await import('../assets/pdf/pdf.min.mjs');
    lib.GlobalWorkerOptions.workerSrc=new URL('assets/pdf/pdf.worker.min.mjs',document.baseURI).href;
    const data=new Uint8Array(await source.blob.arrayBuffer());
    if(current!==id || source!==api.files.get(id))throw Error('cancelled');
    const standardFontDataUrl=new URL('assets/pdf/standard_fonts/',document.baseURI).href;
    loading=lib.getDocument({data, standardFontDataUrl, useSystemFonts:false,
      isEvalSupported:false, useWasm:false, enableXfa:false,
      maxImageSize:18000000, canvasMaxAreaInBytes:64000000});
    loading.onPassword=()=>{loading?.destroy().catch(()=>{})};
    return loading.promise;
  }
  async function show(id, number=1, field=null, magnification=1) {
    const source=api.files.get(id);
    if(!source?.blob)return;
    if(current!==id){dispose();current=id;docPromise=openLocal(source,id)}
    rendering?.cancel();
    const job=++generation;
    pageNo=Number(number)||1;zoom=magnification;selection=field;
    const panel=$('#pdfOriginalPanel'), stage=$('#localStage'),canvas=$('#localPage');
    canvas.hidden=true;delete panel.dataset.highlight;
    const strip=$('#localReadout');strip.hidden=true;strip.replaceChildren();
    $('#pdfOriginalSelect').value=id;
    $('#pdfOriginalOpen').href=source.url+'#page='+pageNo;
    $('#pdfOriginalCaption').textContent=source.name;
    $('#localZoom').textContent=zoom===1?'Ampliar':'Ajustar';
    $('#localPagePosition').textContent='…';
    $('#localPrev').disabled=$('#localNext').disabled=true;
    caption('Abriendo la página en este dispositivo…');
    try{
      const doc=await docPromise;
      if(job!==generation)return;
      if(!Number.isInteger(pageNo)||pageNo>doc.numPages||pageNo<1)throw Error('invalid');
      $('#localPagePosition').textContent=pageNo+' de '+doc.numPages;
      $('#localNext').disabled=pageNo>=doc.numPages;$('#localPrev').disabled=pageNo<=1;
      const page=await doc.getPage(pageNo);
      if(job!==generation)return;
      const base=page.getViewport({scale:1});
      const target=1400*zoom;
      const scale=Math.min(target/base.width,3600/base.height,Math.sqrt(7000000/(base.height*base.width)));
      const view=page.getViewport({scale});
      if(!Number.isFinite(scale)||view.width<10||view.height<10)throw Error('size');
      canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height);canvas.style.width=zoom*100+'%';
      const ctx=canvas.getContext('2d',{alpha:false});
      rendering=page.render({canvasContext:ctx,viewport:view,annotationMode:0});
      await rendering.promise;
      if(job!==generation)return;
      const pictured=source.imagePages?.includes(pageNo);
      const row=field&&!pictured?matchingRow((await page.getTextContent()).items,field,view):null;
      if(job!==generation)return;
      if(row){
        ctx.fillStyle='rgba(0,156,160,.19)';ctx.fillRect(0,row.y-row.h*1.12,canvas.width,row.h*1.55);
        panel.dataset.highlight=field.key;
        strip.textContent=row.cells.map(cell=>cell.text).join('  ');
        strip.hidden=false;
      }
      canvas.hidden=false;
      canvas.setAttribute('aria-label','Página '+pageNo+' del informe. Los valores leídos se pueden consultar en la lista de revisión.');
      caption(field?(api.label(field.key)+(row?' · Fila localizada. Verifica el valor y la unidad.':pictured?' · La página contiene imágenes. Lee el valor y la unidad en el original.':' · Comprueba la página. No se pudo identificar una fila única.')):'Revisa los resultados junto al documento.');
      stage.scrollLeft=0;stage.scrollTop=row?row.y*canvas.clientHeight/canvas.height-stage.clientHeight*.38:0;
    }catch(e){
      if(job!==generation)return;
      canvas.hidden=true;caption('No se pudo mostrar la página aquí. Usa «Abrir PDF» para comprobarla en el visor del navegador.');
    }
  }
  function bind(){
    $('#localPrev').onclick=()=>show(current,pageNo-1,null,zoom);
    $('#localNext').onclick=()=>show(current,pageNo+1,null,zoom);
    $('#localZoom').onclick=()=>show(current,pageNo,selection,zoom===1?(innerWidth<680?3:2):1);
    $('#pdfOriginalSelect').onchange=e=>show(e.target.value);
  }
  return {show,bind,dispose,id:()=>current};
};


;
/* One memory-only review at a time. Unopened groups keep only a Blob and the parser reply. */
window.ChronaIntake=function(api){
  'use strict';
  const $=s=>document.querySelector(s);
  const {state,esc,date,files,viewer}=api;
  const selected=()=>state().pdfSources;
  const doc=s=>s.data.document||{};
  const group=s=>doc(s).fecha_toma||s.id;
  const isImage=f=>/^image\/(jpeg|png)$/.test(f.type)||/\.(?:png|jpe?g)$/i.test(f.name);
  let waiting=[],readJob,completed=[];
  const drafts=new Map();
  const reviewKeys=['profile','biomarkers','supplementary','labReferences','inputEvidence','extraction','pdfReview'];
  const stamp=arr=>arr.map(s=>s.id).sort().join('|');
  function park(){
    if(!selected().length||state().derived)return;
    if(readJob){readJob.abort();readJob=null;busy(false)}
    const saved=selected().filter(source=>files.has(source.id));
    if(saved.length!==selected().length)return;
    const fields=Object.fromEntries(reviewKeys.map(key=>[key,state()[key]]));
    drafts.set(group(saved[0]),{stamp:stamp(saved),fields:structuredClone(fields)});
    for(const source of saved)waiting.push({source,blob:files.get(source.id).blob});
  }
  const sources=()=>selected().concat(waiting.map(o=>o.source));
  function clear(){
    readJob?.abort(); readJob=null;
    waiting=[];completed=[];verified.clear();drafts.clear();
    viewer.dispose();if($('#pdfBatch'))busy(false);
    for(const key of ['#pdfFile','#photoFile'])if($(key))$(key).value='';
    if($('#readLog'))$('#readLog').replaceChildren();
  }
  function urlFor(source,blob){
    if(files.has(source.id))api.release(source.id);
    files.set(source.id,{name:source.name,url:URL.createObjectURL(blob),blob,imagePages:doc(source).pages_with_images||[]});
  }
  async function toPDF(photo){
    // Re-encode to remove EXIF information and correct phone orientation before upload.
    const {PDFDocument}=await import('../assets/pdf/pdf-lib-1.17.1.mjs');
    const image=await createImageBitmap(photo,{imageOrientation:'from-image'});
    const canvas=document.createElement('canvas');
    try{
      if(!image.width||image.height*image.width>48000000)throw Error('Usa una foto más pequeña, de hasta 48 megapíxeles.');
      const ratio=Math.min(1,2600/Math.max(image.width,image.height));
      canvas.width=Math.round(image.width*ratio);canvas.height=Math.round(image.height*ratio);
      const ctx=canvas.getContext('2d',{alpha:false});
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
      const jpg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
      if(!jpg)throw Error('No se pudo leer la imagen. Usa JPG o PNG.');
      const pdf=await PDFDocument.create({updateMetadata:false});
      const photoData=await pdf.embedJpg(await jpg.arrayBuffer());
      const size=photoData.scale(72/200);
      pdf.addPage([size.width,size.height]).drawImage(photoData,{x:0,y:0,width:size.width,height:size.height});
      return new Blob([await pdf.save()],{type:'application/pdf'});
    }finally{image.close();canvas.width=canvas.height=0}
  }
  function mismatch(before,after){
    for(const key of ['fecha_nacimiento','sex'])if(before[key]&&after[key]&&before[key]!==after[key])return true;
    if(before.edad_impresa==null||after.edad_impresa==null||!before.fecha_toma||!after.fecha_toma)return false;
    const years=Number(after.fecha_toma.slice(0,4))-Number(before.fecha_toma.slice(0,4));
    return Math.abs(Number(after.edad_impresa)-Number(before.edad_impresa)-years)>1;
  }
  function summary(){
    const groups=new Map();
    waiting.forEach(({source})=>{
      const k=group(source);
      if(!groups.has(k))groups.set(k,[]);
      groups.get(k).push(source);
    });
    return Array.from(groups).sort(([a],[b])=>a.localeCompare(b));
  }
  function status(text,error=false){
    const box=$('#pdfStatus');
    box.textContent=text;box.className='pdf-status'+(error?' error':'');
  }
  function requiresCheck(){return selected().some(item=>!verified.has(item.id))}
  const verified=new Set();
  function isScan(field){
    return selected().some(s=>s.data.fields.some(f=>f.key===field&&(
      f.extraction_method==='indra_ocr'||doc(s).extraction_method==='indra_ocr'||
      (doc(s).pages_with_images||[]).includes(Number(f.page))||!f.original_unit||
      !doc(s).fecha_toma||doc(s).fecha_toma_reason||!f.page)));
  }
  function canBulk(field){
    if(!selected().length)return true;
    const extracted=state().extraction.fields?.[field];
    return !requiresCheck()&&state().pdfReview.confirmed&&extracted?.status==='ok'&&
      extracted.value===api.item(field)?.value&&!isScan(field);
  }
  function paint(){
    const box=$('#batchQueue'), resume=$('#batchResume');
    if(!box)return;
    const groups=summary();
    const inReview=selected().length&&!state().derived;
    const canSwitch=!readJob;
    const choices=groups.map(([key,items])=>`<li><div><b>${esc(doc(items[0]).fecha_toma?date(key):'Fecha por confirmar')}</b>
      <small>${items.map(i=>esc(i.name)).join(' · ')}</small></div>
      <button class="text-action" type="button" data-take="${esc(key)}" ${canSwitch?'':'disabled'}>Revisar<span class="sr-only"> ${esc(items[0].name)}</span></button>
      <button class="text-action" type="button" data-remove-take="${esc(key)}" ${canSwitch?'':'disabled'}>Quitar<span class="sr-only"> ${esc(items[0].name)}</span></button></li>`).join('');
    box.hidden=!choices&&!selected().length;
    box.innerHTML=(choices?`<h3>${groups.length} ${groups.length===1?'toma pendiente':'tomas pendientes'}</h3>
      <p>Revisa una fecha a la vez. Al cerrar o recargar esta pestaña se descartan los originales y las revisiones pendientes.</p><ul>${choices}</ul>`:'')+
      selected().map((s,i)=>`<label class="check-row"><input data-source-check="${i}" id="ownerCheck${i||''}" type="checkbox" ${verified.has(s.id)?'checked':''}><span>Confirmo que <b>${esc(s.name)}</b> corresponde a la misma persona y a esta toma.</span></label>`).join('');
    box.querySelectorAll('[data-source-check]').forEach(input=>input.onchange=()=>{
      const source=selected()[Number(input.dataset.sourceCheck)];
      if(input.checked)verified.add(source.id);else verified.delete(source.id);
      api.refresh();
    });
    resume.hidden=!choices;
    resume.innerHTML=choices?`<div><b>${groups.length===1?'Queda una toma por revisar':'Quedan '+groups.length+' tomas por revisar'}</b><p>${state().consent.storage?'Solo se guardan los resultados confirmados.':'Los resultados de esta sesión se pierden al cerrar o recargar la pestaña.'}</p></div>
      <button type="button" class="button button-secondary" ${canSwitch?'':'disabled'} ${inReview?'data-return-take':'data-take="'+esc(groups[0][0])+'"'}>${inReview?'Continuar revisión':'Revisar la siguiente toma'}</button>`:'';
  }
  function activate(list,reset){
    if(reset)api.resetActive();
    for(const item of list){
      urlFor(item.source,item.blob);
      const pos=selected().findIndex(s=>s.id===item.source.id);
      if(pos<0)selected().push(item.source);
      else selected()[pos]=item.source;
    }
    verified.clear();
    $('#pdfReviewSearch').value='';
    state().ui.reviewFilter='all';
    api.apply([]);
    const key=group(list[0].source),memo=drafts.get(key);
    if(memo&&memo.stamp===stamp(selected())){
      Object.assign(state(),memo.fields);
      api.restoreReview();
      status('Recuperamos tus correcciones de esta pestaña. Comprueba de nuevo a quién pertenece cada informe.');
    }
    drafts.delete(key);
    $('#pdfSelection').textContent=selected().length===1?'Un informe en revisión.':selected().length+' informes en esta toma.';
    paint();api.refresh();
  }
  function jump(){
    const target=!$('#batchQueue').hidden?$('#batchQueue'):!$('#pdfReviewHeading').hidden?$('#pdfReviewTitle'):$('#pdfStatus');
    target.focus({preventScroll:true});target.scrollIntoView({block:'start',behavior:'instant'});
  }
  function take(key){
    if(readJob)return;
    const list=waiting.filter(o=>group(o.source)===key);
    if(!list.length)return;
    park();
    waiting=waiting.filter(o=>group(o.source)!==key);
    api.route();activate(list,true);jump();
  }
  function complete(){
    if(!selected().length)return;
    const {birthDate,sex,labDate}=state().pdfReview;
    completed.push({fecha_nacimiento:birthDate,sex,fecha_toma:labDate,edad_impresa:state().profile.ageYears});
    paint();
  }
  function origin(key,compact){
    const row=api.item(key);
    if(!row||(!compact&&state().ui.ingestTab==='pdf')||row.source==='demo')return '';
    const ev=state().inputEvidence[key]||{};
    return `<details class="field-origin"><summary>Laboratorio y método${ev.laboratory||ev.method?' · anotado':' (opcional)'}</summary>
      <p>Para comparar fechas, copia lo que indica el informe de ${esc(api.spec(key).label)}. Si falta, déjalo vacío.</p>
      <label>Laboratorio<input type="text" autocomplete="off" data-origin-field="${key}" data-origin="laboratory" maxlength="80" value="${esc(ev.laboratory||'')}"></label>
      <label>Método del análisis<input type="text" autocomplete="off" data-origin-field="${key}" data-origin="method" maxlength="80" value="${esc(ev.method||'')}" ${row.method?'readonly':''}></label></details>`;
  }
  function bind(){
    viewer.bind();
    document.addEventListener('input',e=>{
      const {origin,originField}=e.target.dataset;
      if(!['laboratory','method'].includes(origin)||!api.item(originField))return;
      const value=e.target.value.trim().slice(0,80);
      const evidence=state().inputEvidence[originField]||={};
      if(value)evidence[origin]=value;else delete evidence[origin];
      if(state().derived)api.invalidate();
      document.querySelectorAll('[data-origin-field="'+originField+'"][data-origin="'+origin+'"]').forEach(peer=>{
        if(peer!==e.target)peer.value=e.target.value;
      });
    });
    $('#photoFile').onchange=e=>{
      if(!e.target.files.length)return;
      try{const files=new DataTransfer();files.items.add(e.target.files[0]);$('#pdfFile').files=files.files;$('#pdfFile').dispatchEvent(new Event('change',{bubbles:true}))}
      catch(_){status('Elige la foto desde el selector de archivos.',true)}
      e.target.value='';
    };
    $('#stopReading').onclick=()=>readJob?.abort();
    document.addEventListener('click',e=>{
      const node=e.target.closest('[data-take],[data-remove-take],[data-return-take]');
      if(!node)return;
      if(node.hasAttribute('data-return-take')){api.route();jump();return}
      if(node.dataset.take){take(node.dataset.take);return}
      drafts.delete(node.dataset.removeTake);
      waiting=waiting.filter(o=>group(o.source)!==node.dataset.removeTake);
      paint();api.refresh();
      status('Quitamos la toma pendiente.');$('#pdfStatus').focus();
    });
  }

  function busy(on, count=0){
    const meter=$('#pdfBatch');
    if(!meter)return;
    meter.hidden=!on;
    if(on){meter.max=count;meter.value=0}
    $('#stopReading').hidden=!on;
    for(const id of ['#extractPdf','#extractPdfOcr','#photoFile','#pdfFile']){
      const node=$(id);
      node.disabled=on;
      if(on)node.setAttribute('aria-busy','true');else node.removeAttribute('aria-busy');
    }
    $('#pdfSources').inert=on;
    $('.pdf-review-workspace').inert=on;
    paint();api.refresh();
  }
  async function receive(file,ocr,signal){
    const blob=isImage(file)?await toPDF(file):new Blob([file],{type:'application/pdf'});
    if(blob.size>10*1024*1024-1024)throw Error('El archivo supera los 10 MB.');
    signal.throwIfAborted();
    const form=new FormData();
    form.append('file',blob,'informe.pdf');
    const response=await api.apiFetch('/api/pdf/extract'+(ocr?'?method=ocr':''),{method:'POST',body:form,signal});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'No pudimos leer este informe.');
    const id=data.document?.content_sha256;
    if(!id||!Array.isArray(data.fields))throw Error('La respuesta del lector está incompleta.');
    return {source:{id,name:file.name,data},blob};
  }
  async function read(picks,method){
    if(readJob)return;
    const job=readJob=new AbortController();
    const added=[],steps=$('#readLog');
    let errors=0,dupes=0;
    const report=(file,text,kind)=>{
      const row=document.createElement('li');
      row.dataset.outcome=kind;
      row.textContent=file.name+' · '+text;
      steps.append(row);
    };
    steps.replaceChildren();
    busy(true,picks.length);
    try{
      for(const [i,file] of picks.entries()){
        if(job.signal.aborted)break;
        const ocr=method==='ocr'||isImage(file);
        status((ocr?'Leyendo imagen ':'Leyendo informe ')+(i+1)+' de '+picks.length+'…');
        try{
          const item=await receive(file,ocr,job.signal);
          job.signal.throwIfAborted();
          const groupSoFar=sources().concat(added.map(o=>o.source));
          const existing=groupSoFar.find(o=>o.id===item.source.id);
          if(existing&&(!ocr||existing.data.fields.length)){
            dupes++;report(file,'Informe repetido. Conservamos la revisión inicial.','duplicate');continue;
          }
          if(!existing&&groupSoFar.length>=8)throw Error('Ya hay ocho informes pendientes. Finaliza una toma antes de sumar más.');
          const current=state().pdfReview;
          const reviewed=current.confirmed?[{sex:current.sex,fecha_nacimiento:current.birthDate,fecha_toma:current.labDate,edad_impresa:state().profile.ageYears}]:[];
          if(completed.concat(reviewed,groupSoFar.map(doc)).some(d=>mismatch(d,doc(item.source)))){
            throw Error('Los datos personales no coinciden con los otros informes. No incorporamos el archivo.');
          }
          if(existing){
            waiting=waiting.filter(o=>o.source.id!==existing.id);
            const pos=added.findIndex(o=>o.source.id===existing.id);if(pos>=0)added.splice(pos,1);
          }
          added.push(item);
          const n=item.source.data.fields.length;
          report(file,n?n+' resultados por comprobar':ocr?'Sin valores reconocidos. Prueba la entrada manual.':'Sin valores reconocidos. Prueba «Leer escaneo» o usa la entrada manual.',n?'ok':'empty');
        }catch(e){
          if(job.signal.aborted)break;
          errors++;
          report(file,e.name==='TypeError'?'Se interrumpió la lectura. Vuelve a seleccionar el archivo.':e.message,'failed');
        }finally{if(readJob===job&&$('#pdfBatch'))$('#pdfBatch').value=i+1}
      }
      if(readJob!==job)return;
      if(added.length){
        const fresh=!selected().length||!!state().derived;
        const target=fresh?group(added[0].source):group(selected()[0]);
        const active=added.filter(item=>group(item.source)===target);
        waiting.push(...added.filter(item=>group(item.source)!==target));
        if(active.length)activate(active,fresh);
        else status('Nueva toma pendiente. Tu revisión actual sigue abierta.');
        $('#pdfFile').value='';
      }else if(dupes&&!errors){status('Este informe ya está en la revisión. Conservamos los datos que confirmaste.');$('#pdfFile').value=''}
      else if(errors)status('Revisa la lista e intenta de nuevo con los archivos pendientes.',true);
      if(job.signal.aborted)status('Lectura detenida. Se conservaron las revisiones ya recibidas.');
    }finally{
      if(readJob===job){
        readJob=null;
        busy(false);
        if(added.length&&!errors)jump();
        else $('#pdfStatus').focus();
      }
    }
  }
  function removed(){
    verified.clear();
    if(!selected().length&&waiting.length){take(group(waiting[0].source));return}
    paint();api.refresh();
  }
  return {bind,paint,clear,read,removed,complete,isImage,origin,requiresCheck,park,
    blocked:()=>Boolean(readJob)||requiresCheck(),loading:()=>Boolean(readJob),
    isScan,canBulk,
    compatible:()=>!selected().length||!completed.some(d=>mismatch(d,{fecha_nacimiento:state().pdfReview.birthDate,sex:state().pdfReview.sex,fecha_toma:state().pdfReview.labDate,edad_impresa:state().profile.ageYears}))};
};

