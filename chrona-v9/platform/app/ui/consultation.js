/* Session-only preparation of questions. No clinical interpretation or storage. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ChronaConsultation=api;
}(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const clean=value=>typeof value==='string'?value.trim().slice(0,500):'';
  const unique=values=>[...new Set((Array.isArray(values)?values:[]).map(clean).filter(Boolean))];
  function questionPlan(suggestions=[],draft,defaults=[]){
    const suggested=unique(suggestions),custom=unique(draft?.custom).filter(text=>!suggested.includes(text));
    const available=suggested.concat(custom);
    const selected=new Set(unique(draft?draft.selected:defaults));
    return {
      options:available.map(text=>({text,selected:selected.has(text),custom:custom.includes(text)})),
      selected:available.filter(text=>selected.has(text))
    };
  }
  function groupHighlights(highlights=[]){
    return {
      laboratory:highlights.filter(item=>item.laboratoryFlag),
      population:highlights.filter(item=>item.level==='outrange'||item.level==='suboptimal')
    };
  }
  return {questionPlan,groupHighlights};
}));
