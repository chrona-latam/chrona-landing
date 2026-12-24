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
