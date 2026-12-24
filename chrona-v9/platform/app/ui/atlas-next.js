/* Original anatomical navigation. The schematic points are examples, never organ scores. */
window.ChronaAtlasDesk = function(api) {
  "use strict";
  const {esc,fmt,unit,date,icon,state,session,systemLabel,spec,openResult}=api;
  const $=s=>document.querySelector(s);
  const $$=s=>Array.from(document.querySelectorAll(s));
  const off=b=>b?' hidden':'';
  let back=false,zoom=false,current='all';
  let assetReady;
  function ensureAtlas(stage){
    if(!assetReady){
      const preload=new Image();
      preload.src='assets/atlas-chrona.png';
      assetReady=preload.decode ? preload.decode() : new Promise((resolve,reject)=>{preload.onload=resolve;preload.onerror=reject});
    }
    assetReady.then(()=>{
      if(stage.isConnected)stage.dataset.ready='true';
    }).catch(()=>{
      if(stage.isConnected){
        stage.dataset.ready='error';
        stage.innerHTML='<p role="status">La figura no se pudo cargar. Puedes elegir un grupo en la lista.</p>';
      }
      assetReady=null;
    });
  }
  const locations={
    immune_inflammatory:{label:'Ganglios',front:[268,304,84,241],behind:[355,302,555,242],shape:'M-6 -25Q10 -10 -3 6L-16 25',text:'Los ganglios del cuello son una de las partes del sistema inmunitario. Aquí se agrupan resultados de defensas e inflamación.'},
    hematological:{label:'Sangre',front:[505,522,558,690],behind:[121,537,70,690],shape:'M-8 -74C8 -38 -15 -27 4 2S25 55 18 80 M0 -12 Q10 -37 18 -42 M15 31 Q5 47 6 62',text:'Los valores del hemograma se agrupan aquí. El vaso del brazo es solo una referencia visual.'},
    cardiometabolic:{label:'Corazón',front:[351,445,553,310],behind:[280,445,75,310],shape:'M-19 -29Q-32 -36 -45 -20C-70 12 -15 45 27 55Q46 43 37 10Q38 -15 16 -26L12 -45Q-2 -68 -14 -52L-12 -32L-17 -46L-33 -41Z M-25 -25Q10 9 9 39M-11 1L-24 21',text:'Este grupo reúne mediciones relacionadas con el corazón y el metabolismo. Un resultado puede pertenecer a varios grupos.'},
    hepatic:{label:'Hígado',front:[266,561,72,490],behind:[363,552,559,475],shape:'M-48 22Q-60 -32 -19 -35Q23 -37 86 -18Q82 12 16 9L-31 37Q-56 49 -48 22Z M10 -31L15 9',text:'La zona del hígado abre los resultados del grupo hepático. Consulta cada valor con su propia referencia.'},
    metabolic:{label:'Páncreas',front:[348,595,552,500],behind:[284,589,67,500],shape:'M-66 3Q-69 -8 -39 -10C-17 -9 16 -12 40 -26Q65 -25 35 -6Q9 9 -28 10Q-39 37 -55 24Z',text:'El páncreas orienta la navegación de Azúcar y energía. Varios órganos participan en estos procesos.'},
    renal:{label:'Riñones',front:[249,623,78,705],behind:[382,626,547,693],shape:'M4 -27Q-22 -40 -24 0C-25 36 1 34 9 24Q14 15 6 6Q4 0 11 -8Q21 -22 4 -27Z',text:'Los riñones se muestran a cada lado de la columna. Puedes ver su ubicación aproximada desde la espalda.'}
  };
  const clockText={
    phenoage:'¿Cómo se expresa en años un riesgo observado en la población?',
    chrona:'¿A qué edad se parece el patrón de mis análisis?',
    chrona_age:'¿Cómo se usa la referencia chilena para expresar el riesgo en años?'
  };
  const pill=(id,text,pressed)=>`<button type="button" data-atlas-view="${id}" aria-pressed="${pressed}">${text}</button>`;
  const flag=f=>state().labReferences[f]?.flag;
  const mark=f=>flag(f)==='H'?'Alto':flag(f)==='L'?'Bajo':flag(f)?'Marcado':'';
  function figure(){
    const coords=id=>locations[id][back?'behind':'front'];
    const ids=Object.keys(locations);
    const figure=$('#bodyStage');if(!figure)return;
    ensureAtlas(figure);
    const shapes=ids.map(id=>{
      const [x,y,tx,ty]=coords(id);
      const selected=current===id;
      const flip=back?-1:1;
      const anatomy=id==='immune_inflammatory'?
        [-1,1].map(side=>`<g transform="translate(${314+side*44},298) scale(${-side} 1)"><path d="${locations[id].shape}"/>${[[-6,-24],[0,-9],[-3,7],[-14,22]].map(([a,b])=>`<circle cx="${a}" cy="${b}" r="5"/>`).join('')}</g>`).join(''):
        `<g transform="translate(${x} ${y}) scale(${flip} 1)"><path d="${locations[id].shape}"/></g>`+
        (id==='renal'?`<g transform="translate(${back?239:387} ${y-10}) scale(${-flip} 1)"><path d="${locations[id].shape}"/></g>`:'');
      return `<g data-region="${id}" class="body-region${selected?' chosen':''}">
        <g class="body-organ">${anatomy}</g>
        <path class="body-line" d="M${x} ${y} L${tx+(tx>300?-68:68)} ${ty} H${tx}"/>
        <circle cx="${x}" cy="${y}" r="${selected?10:7}" fill="currentColor" stroke="#122244" stroke-width="3"/>
        <circle cx="${x}" cy="${y}" r="28" fill="transparent"/>
      </g>`;
    }).join('');
    const focus=current==='all'?[313,490]:coords(current);
    const left=zoom?Math.max(0,Math.min(627-412,focus[0]-206)):0;
    const top=zoom?Math.max(0,Math.min(888-585,focus[1]-285)):0;
    const width=zoom?412:627, height=zoom?585:888;
    figure.innerHTML=`<svg class="human" viewBox="${left} ${top} ${width} ${height}" role="img" aria-label="Silueta ${back?'posterior':'frontal'} con seis zonas de orientación">
       <image x="${back?-627:0}" y="0" width="1254" height="1254" href="assets/atlas-chrona.png" />
       ${shapes}</svg>${ids.map(id=>{
        const [x,y,tx,ty]=coords(id);
        if(zoom)return '';
        return `<button type="button" class="body-label" data-body-point="${id}" aria-pressed="${current===id}" style="left:${Math.max(16,Math.min(84,tx/6.27))}%;top:${ty/8.88}%">${locations[id].label}</button>`;
      }).join('')}`;
    figure.dataset.zoom=String(zoom);
    $$('[data-atlas-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.atlasView==='zoom'?zoom:b.dataset.atlasView==='back'?back:!back)));
    $('[data-atlas-view=zoom]').textContent=zoom?'Alejar':'Acercar';
  }
  function selectSystem(id,focus=false){
    current=id;
    const all=current==='all';
    const guide=$('#bodyGuide');
    if(!guide?.querySelector('#bodyStage'))return;
    const system=state().derived.systems.find(s=>s.id===id);
    const group=locations[id];
    for(const btn of guide.querySelectorAll('[data-locate]'))btn.setAttribute('aria-pressed',String(btn.dataset.locate===current));
    for(const card of document.querySelectorAll('#systemsGrid article[data-system]'))card.hidden=!all&&card.dataset.system!==current;
    $('#systemsGrid').classList.toggle('one-system',!all);
    figure();
    const caption=$('#bodySelection');
    caption.innerHTML=all?`<b>Seis grupos de resultados</b><p>Elige una zona del dibujo o un grupo de la lista. Las cifras cuentan mediciones con referencia poblacional.</p>`:
      `<b>${esc(systemLabel(id))}</b><p>${esc(group.text)}</p>
        <div class="body-fields">${system.biomarkers.map(row=>`<button type="button" data-highlight-field="${esc(row.field)}">${esc(spec(row.field).label)}${mark(row.field)?` <small>${mark(row.field)}</small>`:''}</button>`).join('')}</div>`;
    $('#viewSelected').textContent=all?'Ver todos los resultados':'Ver grupo y sus referencias';
    if(focus)($('[data-body-point="'+current+'"]')||$('[data-locate="'+current+'"]'))?.focus({preventScroll:true});
  }
  function systems(list){
    const guide=$('#bodyGuide');
    if(!list?.length){guide.replaceChildren();return}
    if(current!=='all'&&!list.some(s=>s.id===current))current='all';
    guide.innerHTML=`<section class="anatomy">
      <div class="anatomy-panel">
        <div class="body-angles" role="group" aria-label="Vista anatómica">
          ${pill('front','Frente',!back)}${pill('back','Espalda',back)}${pill('zoom','Acercar',zoom)}</div>
        <div class="body-stage" id="bodyStage"></div>
        <small>Esquema orientativo · Zonas aproximadas</small>
      </div>
      <div class="system-index">
        <h2>Explora por sistema</h2>
        <p>Resultados con referencia poblacional en cada grupo.</p>
        <div class="system-picker">${list.map(s=>`<button type="button" data-locate="${esc(s.id)}">${icon(s.id)}
          <span>${esc(systemLabel(s.id))}</span><small>${s.coverage} de ${s.total}</small></button>`).join('')}</div>
        <div id="bodySelection" aria-live="polite"></div>
        <div class="body-links"><button type="button" id="viewSelected" class="button button-primary">Ver grupo</button><button type="button" class="text-action" data-locate="all">Ver los seis sistemas</button></div>
      </div></section>`;
    guide.onclick=e=>{
      const angle=e.target.closest('[data-atlas-view]')?.dataset.atlasView;
      if(angle){
        if(angle==='zoom')zoom=!zoom;else back=angle==='back';
        figure();return;
      }
      const point=e.target.closest('[data-body-point]')?.dataset.bodyPoint||e.target.closest('[data-region]')?.dataset.region;
      const id=e.target.closest('[data-locate]')?.dataset.locate||point;
      if(id)selectSystem(id,Boolean(point)&&e.detail===0);
      if(e.target.closest('#viewSelected')){
        const card=$('#systemsGrid article:not([hidden])');if(!card)return;
        card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'start'});
      }
    };
    selectSystem(current);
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
    reset:()=>{current='all';zoom=back=false}};
};
