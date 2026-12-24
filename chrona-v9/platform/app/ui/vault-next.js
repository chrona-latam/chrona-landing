/* The vault encrypts snapshots before storage. Its non-extractable key only lives in this tab. */
window.ChronaVault=function(api){
  'use strict';
  const {state,user,esc,toast}=api,$=s=>document.querySelector(s);
  const encoding=new TextEncoder(),decoding=new TextDecoder('utf-8',{fatal:true});
  const prefix='chrona.v9.local.',slot=()=>prefix+user().id;
  const context=()=>'chrona-v9-history:'+user().id;
  const archive='chrona-v9-portable';
  const random=n=>crypto.getRandomValues(new Uint8Array(n));
  const supported=()=>Boolean(isSecureContext&&window.crypto?.subtle);
  let key=null,salt='',current='',queue=Promise.resolve(true),ticket=0,writes=0,broken=false,askActive=false;
  const personal=()=>user()?.kind==='personal';
  function b64(value){
    const bytes=new Uint8Array(value);
    let str='';
    for(let pos=0;pos<bytes.length;pos+=16384)str+=String.fromCharCode(...bytes.subarray(pos,pos+16384));
    return btoa(str);
  }
  function bytes(s){
    if(typeof s!=='string'||!s||s.length>24*1024*1024)throw Error('format');
    return Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  }
  async function derive(secret,salt){
    const data=encoding.encode(secret.normalize('NFC'));
    try{
      const base=await crypto.subtle.importKey('raw',data,'PBKDF2',false,['deriveKey']);
      return await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,
        {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    }finally{data.fill(0)}
  }
  function options(iv,purpose){
    return {name:'AES-GCM',iv,additionalData:encoding.encode(purpose),tagLength:128};
  }
  async function seal(payload,k,s,purpose){
    const iv=random(12),data=encoding.encode(JSON.stringify(payload));
    try{
      const box=await crypto.subtle.encrypt(options(iv,purpose),k,data);
      return JSON.stringify({format:'chrona-encrypted-v1',salt:s,iv:b64(iv),content:b64(box)});
    }finally{data.fill(0)}
  }
  async function unseal(source,pass,purpose){
    const input=JSON.parse(source);
    if(input?.format!=='chrona-encrypted-v1')throw Error('format');
    const salt=bytes(input.salt),iv=bytes(input.iv);
    if(salt.length!==16||iv.length!==12)throw Error('format');
    const k=await derive(pass,salt);
    const decrypted=new Uint8Array(await crypto.subtle.decrypt(options(iv,purpose),k,bytes(input.content)));
    try{return {key:k,salt:input.salt,data:JSON.parse(decoding.decode(decrypted))}}
    finally{decrypted.fill(0)}
  }
  function exists(){
    try{return personal()&&!!localStorage.getItem(slot())}catch(_){return false}
  }
  function promptSecret({title,description,create=false,submit,verify,cancel='Cancelar',kind='de este navegador'}){
    if(!supported()){toast('Abre el enlace seguro de CHRONA en un navegador actualizado.');return Promise.resolve(null)}
    if(askActive)return Promise.resolve(null);
    askActive=true;
    const dlg=$('#privacyPrompt');
    const passwordField=(id,label)=>`<label>${label}<input id="${id}" type="password" required minlength="15" maxlength="180" autocomplete="off" spellcheck="false"></label>`;
    dlg.innerHTML=`<form class="safe-form"><h2 id="privacyPromptTitle">${esc(title)}</h2>
      <p>${esc(description)}</p>
      ${create?'<p>Usa 15 caracteres o más y guarda la clave aparte. Si la pierdes, CHRONA no podrá recuperarla.</p>':''}
      ${passwordField('vaultPass',(create?'Nueva clave ':'Clave ')+kind)}
      ${create?passwordField('vaultRepeat','Repite la clave '+kind):''}
      <p id="promptFeedback" role="alert"></p><div class="safe-actions">
        <button type="submit" class="button button-primary" id="vaultGo">${esc(submit)}</button>
        <button type="button" class="button button-quiet" id="skipVault">${esc(cancel)}</button></div></form>`;
    return new Promise(resolve=>{
      let active=true;
      const done=value=>{
        if(!active)return;
        active=false;askActive=false;
        dlg.oncancel=null;
        dlg.querySelector('form').reset();dlg.close();dlg.replaceChildren();resolve(value);
      };
      const confirm=$('#vaultGo'),msg=$('#promptFeedback');
      $('#skipVault').onclick=()=>done(null);
      dlg.oncancel=e=>{e.preventDefault();done(null)};
      dlg.querySelector('form').onsubmit=async e=>{
        e.preventDefault();
        if(confirm.disabled)return;
        const pass=$('#vaultPass').value;
        if(pass.trim().length<15){msg.textContent='Escribe una clave de 15 caracteres o más.';return}
        if(create&&pass!==$('#vaultRepeat').value){msg.textContent='Las claves deben coincidir.';return}
        confirm.disabled=true;confirm.setAttribute('aria-busy','true');msg.textContent='Preparando el cifrado…';
        try{done(await verify(pass))}
        catch(_){
          if(active){
            msg.textContent=create?'No pudimos preparar el cifrado. Revisa el navegador.':'La clave o el archivo no coinciden. Tus datos anteriores siguen intactos.';
            confirm.disabled=false;confirm.removeAttribute('aria-busy');$('#vaultPass').select();
          }
        }
      };
      dlg.showModal();$('#vaultPass').focus();
    });
  }
  async function createKey(){
    if(key)return true;
    if(exists()){
      toast('Ya existe un historial protegido. Ábrelo en Privacidad antes de guardar cambios en este equipo.');
      return false;
    }
    const result=await promptSecret({title:'Proteger en este navegador',create:true,submit:'Usar esta clave',
      description:'Elige una clave distinta de la contraseña de acceso. Tus datos se cifran en esta pestaña y la clave no se envía al servidor.',
      verify:async pass=>{const s=random(16);return {key:await derive(pass,s),salt:b64(s)}}});
    if(!result)return false;
    if(exists()){toast('Hay una copia nueva en este navegador. Ábrela antes de continuar.');return false}
    key=result.key;salt=result.salt;current='';broken=false;
    return true;
  }
  async function unlock(){
    if(!exists()||key)return null;
    const source=localStorage.getItem(slot()),purpose=context();
    const result=await promptSecret({title:'Abrir datos protegidos',submit:'Abrir en esta pestaña',cancel:'Continuar sin abrir',
      description:'Tu historial o tus preferencias están cifrados en este navegador. Si continúas sin abrirlos, la copia seguirá protegida.',
      verify:async pass=>{
        const opened=await unseal(source,pass,purpose);
        const local=opened.data;
        if(local?.schema!==1||!Array.isArray(local.history)||local.history.length>500)throw Error('format');
        return opened;
      }});
    if(!result)return null;
    if(localStorage.getItem(slot())!==source){toast('Otra pestaña cambió la copia. Vuelve a abrirla.');return null}
    key=result.key;salt=result.salt;current=source;broken=false;
    return result.data;
  }
  function status(){
    if(!personal())return;
    const el=$('#vaultState');
    if(el)el.textContent=broken?'No se guardaron los últimos cambios. Descarga un respaldo antes de salir.':writes?'Guardando la copia cifrada…':
      key?(state().consent.storage?'Historial cifrado en este navegador.':'Solo preferencias cifradas.'):exists()?'Copia local cerrada.':'Solo durante esta sesión.';
    const enable=$('#historyProtection');
    if(enable)enable.textContent=key&&state().consent.storage?'Dejar de guardar el historial':!key&&exists()?'Abrir datos protegidos':'Activar historial cifrado';
    if($('#storageConsent'))$('#storageConsent').checked=Boolean(state().consent.storage);
    if($('#privacySaveNote'))$('#privacySaveNote').textContent=el?.textContent||'';
    const hint=$('#localHint');
    if(hint){
      hint.hidden=!(state().history.length||state().derived||broken||writes);
      hint.textContent=broken?'Hay cambios sin guardar':writes?'Guardando…':key&&state().consent.storage?'Historial cifrado en este navegador':'Temporal · Se borra al recargar o salir';
    }
  }
  const serial=(key,fn)=>navigator.locks?.request?navigator.locks.request(key,fn):fn();
  function save(){
    if(!personal()||!key)return Promise.resolve(!state().consent.storage);
    const id=ticket,k=key,s=salt,loc=slot(),purpose=context();
    const prefs=api.settings();
    const keep=state().consent.storage;
    const data={schema:1,storage:keep,timestamp:state().consent.timestamp,
      history:keep?structuredClone(state().history):[],preferences:prefs.remember?prefs:null};
    const write=async()=>{
      try{
        if(id!==ticket)return false;
        const output=keep||data.preferences?await seal(data,k,s,purpose):'';
        return await serial(loc,()=>{
          if(id!==ticket)return false;
          if((localStorage.getItem(loc)||'')!==current)throw Error('race');
          if(output)localStorage.setItem(loc,output);else localStorage.removeItem(loc);
          current=output;broken=false;
          if(!output){key=null;salt=''}
          return true;
        });
      }catch(error){
        broken=true;
        toast(error.message==='race'?'Otra pestaña cambió el historial. Guarda un respaldo y vuelve a abrirlo.':'No se pudo guardar en este equipo. Descarga un respaldo cifrado antes de salir.');
        return false;
      }finally{writes--;status()}
    };
    writes++;status();queue=queue.then(write,write);return queue;
  }
  function release(){
    ticket++;key=null;salt='';current='';broken=false;
  }
  function erase(){
    release();
    try{
      if(personal()){
        for(const item of [slot(),'chrona.desk.'+user().id,api.legacyKey()])localStorage.removeItem(item);
        if(localStorage.getItem(slot()))throw Error();
      }
      status();return true;
    }catch(_){toast('El navegador impidió borrar la copia. Elimina los datos del sitio en los ajustes de tu navegador.');return false}
  }

  function attach(record){
    if(!record)return;
    if(record.preferences?.remember)api.apply(record.preferences);
    if(record.storage){
      const ids=new Set(state().history.map(e=>e.id));
      state().consent.storage=true;
      state().consent.timestamp=record.timestamp;
      state().history.push(...record.history.filter(e=>!ids.has(e.id)));
      state().history.sort((a,b)=>a.labDate.localeCompare(b.labDate));
    }
    status();
  }
  async function history(requested){
    if(!personal())return false;
    if(requested&&!key&&exists()){
      if(state().history.length&&!confirm('¿Abrir el historial protegido e incluir los exámenes confirmados durante esta sesión?')){status();return false}
      const stored=await unlock();
      if(!stored){status();return false}
      attach(stored);api.afterRestore();
      if(!stored.storage&&stored.preferences?.remember){
        toast('Abrimos tus preferencias. Para guardar también los exámenes, activa el historial cifrado.');
        status();return false;
      }
    }
    if(requested&&!await createKey()){status();return false}
    if(!requested&&state().consent.storage&&!confirm('¿Eliminar el historial cifrado de este navegador? Los resultados abiertos seguirán en esta pestaña hasta salir.')){status();return false}
    const former=state().consent.storage;
    state().consent.storage=requested;
    state().consent.timestamp=requested?new Date().toISOString():null;
    const current=api.current();
    if(requested&&current&&!state().history.some(row=>row.id===current.id)){
      state().history.push(current);state().history.sort((a,b)=>a.labDate.localeCompare(b.labDate));
    }
    const ok=await save();
    if(!ok)state().consent.storage=former;
    status();api.update();
    if(ok)toast(requested?'Historial cifrado en este navegador.':'Se quitó el historial de este navegador. Las tomas activas siguen en la pestaña.');
    return ok;
  }
  async function portable(payload){
    return promptSecret({title:'Crear un respaldo cifrado',kind:'del respaldo',create:true,submit:'Cifrar y descargar',
      description:'Incluye tomas confirmadas y las notas que hayas guardado. Quedan fuera los archivos originales y las preguntas de consulta. Elige la clave para abrir este respaldo.',
      verify:async pass=>{
        const s=random(16);
        return seal(payload,await derive(pass,s),b64(s),archive);
      }});
  }
  async function readFile(file){
    if(!file||!file.size||file.size>24*1024*1024){toast('Elige un archivo .chrona de hasta 24 MB.');return null}
    const src=await file.text();
    return promptSecret({title:'Abrir respaldo cifrado',kind:'del respaldo',submit:'Revisar contenido',
      description:'Usa la clave elegida al descargar el archivo. El respaldo se abre en este dispositivo antes de elegir las tomas que quieres restaurar.',
      verify:async pass=>(await unseal(src,pass,archive)).data});
  }
  function bind(){
    if(!personal())return;
    $('#historyProtection').onclick=()=>history(!state().consent.storage);
    $('#storageConsent').onchange=async e=>{
      const input=e.currentTarget,requested=input.checked;input.disabled=true;input.checked=state().consent.storage;
      try{await history(requested)}finally{input.disabled=false}
    };
    window.addEventListener('storage',e=>{
      if(!user()||e.key!==slot()||e.newValue===current)return;
      if(key){broken=true;status();toast('La copia local cambió en otra pestaña. Descarga un respaldo antes de volver a abrirla.')}
      else status();
    });
    window.addEventListener('beforeunload',e=>{if((writes||broken)&&!document.body.classList.contains('is-leaving')){e.preventDefault();e.returnValue=''}});
    status();
  }
  return {save,history,bind,release,erase,status,attach,unlock,createKey,readFile,portable,exists,
    flush:()=>queue,dirty:()=>Boolean(writes||broken),isOpen:()=>Boolean(key)};
};

