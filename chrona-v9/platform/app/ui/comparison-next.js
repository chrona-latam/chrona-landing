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
