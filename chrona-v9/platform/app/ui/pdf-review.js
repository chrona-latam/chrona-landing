/* Reading progress only. Eligibility and scientific calculations stay in the application. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ChronaPdfReview=api;
}(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const valid=value=>value!=null&&String(value).trim()!==''&&Number.isFinite(Number(value));
  function fieldState(item={},extracted){
    item ||= {};
    const issue=Boolean(item.unitError||item.conflict||item.pending);
    const corrected=Boolean(extracted&&valid(extracted.value)&&valid(item.value)&&Number(item.value)!==Number(extracted.value));
    const confirmed=Boolean(item.confirmed&&valid(item.value)&&!issue);
    return {issue,corrected,confirmed,eligible:valid(item.value)&&!issue,
      label:issue?'Necesita aclaración':corrected?(confirmed?'Corregido y confirmado':'Corregido, por confirmar'):(confirmed?'Confirmado':'Por confirmar')};
  }
  function progress(rows=[]){
    const states=rows.map(row=>fieldState(row.item,row.extracted));
    return {total:states.length,confirmed:states.filter(s=>s.confirmed).length,pending:states.filter(s=>!s.confirmed).length,issues:states.filter(s=>s.issue).length,eligible:states.filter(s=>s.eligible&&!s.confirmed).length};
  }
  function preserveEdit(previous,oldReading,current,newReading){
    return fieldState(previous,oldReading).corrected&&fieldState(previous,oldReading).eligible&&fieldState(current,newReading).eligible
      &&valid(newReading?.value)&&Number(oldReading.value)===Number(newReading.value)
      &&oldReading.unit===newReading.unit;
  }
  return {fieldState,progress,preserveEdit};
}));
