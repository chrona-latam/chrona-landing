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

