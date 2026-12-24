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

