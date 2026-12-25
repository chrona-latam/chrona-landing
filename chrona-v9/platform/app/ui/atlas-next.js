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
