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
      biomarkers:api.blank(),supplementary:api.blank(api.extra),labReferences:{},inputEvidence:{},derived:await response.json()};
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

