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
