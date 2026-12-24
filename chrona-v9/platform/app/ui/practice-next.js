/* Fixed synthetic profiles are always evaluated in the isolated demo origin. */
window.ChronaPractice=function(api){
  'use strict';
  const {esc,session,profiles,keys,extra,blank,spec,apiFetch}=api;
  const $=s=>document.querySelector(s);
  function link(id){
    const url=new URL('/app/',location.href);
    url.port=api.port;
    if(id)url.searchParams.set('practica',id);
    return url.href;
  }
  const name=p=>p.label.replace('delta PhenoAge negativo','PhenoAge bajo la edad cronológica');
  function cards(chooser=false){
    return profiles().map(profile=>{
      const count=profile.measurements?.length||1;
      const label=name(profile);
      const small=count>1?'Cuatro fechas para comparar':profile.unit_errors?.crp?'Unidad por verificar':Object.keys(profile.biomarkers).length+' indicadores simulados';
      return `<a class="profile-card" href="${esc(link(profile.id))}" data-profile-id="${esc(profile.id)}"
        ${chooser?'':'target="_blank" rel="noopener noreferrer"'}>
        <strong>${esc(label)}</strong><small>${esc(small)}</small>${chooser?'':'<span class="sr-only">Abrir en otra pestaña</span>'}</a>`;
    }).join('');
  }
  async function entry(profile,measure){
    const labDate=measure.labDate||'2026-07-14';
    const payload={age:profile.age,sex:profile.sex,biomarkers:measure.biomarkers,unit_errors:measure.unit_errors||profile.unit_errors||{}};
    const response=await apiFetch('/api/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if(!response.ok)throw Error('No se pudo calcular la práctica.');
    const biomarkers=blank(),supplementary=blank(extra),inputEvidence={};
    for(const field of keys){
      const value=payload.biomarkers[field],data=biomarkers[field]||supplementary[field];
      if(!data||!Number.isFinite(value))continue;
      const error=payload.unit_errors[field];
      Object.assign(data,{value:error?null:value,unit:spec(field).unit,confirmed:!error,source:'demo',unitError:error||null});
      if(!error&&profile.measurements?.length)inputEvidence[field]={laboratory:'Laboratorio de ejemplo',method:'Serie simulada'};
    }
    return {id:profile.id+'-'+labDate,labDate,savedAt:labDate+'T12:00:00Z',synthetic:true,biomarkers,supplementary,
      profile:{id:profile.id,label:name(profile),sex:profile.sex,ageYears:profile.age,labDate,contextFlags:profile.contextFlags||[]},
      labReferences:{},inputEvidence,derived:await response.json()};
  }
  function menu(){
    session.open('Perfiles de ejemplo',`<p>Explora una situación a la vez. Cambiar de perfil reinicia esta práctica.</p>
      <div class="profile-list practice-list">
        <a class="profile-card" href="${esc(link())}"><strong>Carolina Muñoz</strong><small>Cuatro exámenes completos con PDF</small></a>${cards(true)}</div>`);
  }
  async function choose(fallback){
    $('#choosePractice').onclick=menu;
    const id=new URLSearchParams(location.search).get('practica');
    const profile=profiles().find(p=>p.id===id);
    if(!profile){
      if(id)api.toast('No encontramos ese perfil. Abrimos el ejemplo de Carolina.');
      return fallback;
    }
    const measures=profile.measurements?.length?profile.measurements:[profile];
    const entries=[];
    // Only publish a complete result set. An interrupted request cannot mix two examples.
    for(const measurement of measures)entries.push(await entry(profile,measurement));
    entries.sort((a,b)=>a.labDate.localeCompare(b.labDate));
    $('#activeExample').hidden=false;
    $('#practiceName').textContent=name(profile);
    $('#practiceHint').textContent=profile.unit_errors?.crp?'La unidad de la PCR no está confirmada. Se excluye del cálculo.':
      'Datos simulados. Esta práctica no se añade a tu historial.';
    $('#practiceChange').onclick=menu;
    $('.real-reading-entry').hidden=true;
    return {id,custom:true,synthetic:true,personName:name(profile),label:name(profile),entries};
  }
  return {cards,choose};
};
