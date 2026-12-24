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
