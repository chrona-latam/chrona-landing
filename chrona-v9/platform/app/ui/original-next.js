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

