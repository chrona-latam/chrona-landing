/* Account controls use authenticated, same-origin endpoints. Never log a credential or a code. */
window.ChronaSecurity=function(api){
  'use strict';
  const {session,esc,toast,user,vault,apiFetch}=api;
  const $=s=>document.querySelector(s);
  const stamp=sec=>new Date(sec*1000).toLocaleString('es-CL',{dateStyle:'medium',timeStyle:'short'});
  const actions={sign_in:'Inicio de sesión',sign_out:'Cierre de sesión',revoked:'Sesiones cerradas',mfa_enabled:'Segundo factor activado',mfa_disabled:'Segundo factor desactivado',
    recovery_used:'Uso de un código de recuperación',codes_renewed:'Códigos renovados',password_changed:'Contraseña actualizada'};
  const op=(name,title,style='secondary',id='')=>`<button type="button" class="button button-${style}" data-account-action="${name}" ${id?'id="'+id+'"':''}>${esc(title)}</button>`;
  let info,nonce=0;
  async function call(path,data){
    const response=await apiFetch('/api/auth/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{});
    const reply=await response.json();
    if(!response.ok)throw Error(reply.error||'No se completó la operación.');
    return reply;
  }
  async function dashboard(){
    const seq=++nonce;
    session.open('Privacidad y seguridad','<p role="status" id="securityProgress">Consultando el estado de tu cuenta…</p>');
    try{
      const data=await call('security');
      if(seq!==nonce||!$('#securityProgress')||!$('#guideDialog').open)return;
      info=data;
      const devices=data.devices.map(d=>`<li><div><b>${esc(d.label)}</b>
        <small>${d.current?'Esta sesión · ':''}${esc(stamp(d.seen))}</small></div>
        ${d.current?'':`<button type="button" class="text-action" data-revoke="${esc(d.id)}">Cerrar<span class="sr-only"> sesión de ${esc(d.label)}</span></button>`}</li>`).join('');
      session.open('Privacidad y seguridad',`<div class="security-settings">
        <section><h3>Verificación en dos pasos</h3>
        ${data.mfa?`<p>Activa · Quedan ${data.remaining} códigos de recuperación.</p>
        <div class="safe-actions">${op('recovery','Renovar códigos')}${op('disable','Desactivar','quiet')}</div>`:
        `<p>Al iniciar sesión también te pediremos un código de tu aplicación autenticadora.</p>${op('start','Activar verificación','primary','enableMFA')}`}</section>
        <section><h3>Sesiones abiertas · ${data.devices.length}</h3><ul class="device-list">${devices}</ul>
        ${data.devices.length>1?op('revoke','Cerrar las otras sesiones','secondary','revokeOthers'):''}
        <p>Se cierran al pasar 30 minutos de inactividad o al cumplirse 12 horas. Los nombres de dispositivos son aproximados.</p></section>
        <details><summary>Actividad reciente</summary><ol class="device-list">${data.events.map(e=>`<li>${esc(actions[e.action]||'Cambio en la cuenta')}<small>${esc(stamp(e.happened))}</small></li>`).join('')}</ol>
        <p>Se muestran las últimas 15 acciones de la cuenta. El registro conserva hasta 30 eventos, sin resultados ni informes.</p></details>
        <section><h3>Acceso y eliminación</h3><div class="safe-actions">${op('password','Cambiar contraseña')}${op('delete','Eliminar mi cuenta','quiet','deleteAccount')}</div>
        <p>La contraseña de acceso y la clave del historial cifrado son independientes.</p></section>
        <p id="accountNotice" role="status"></p></div>`);
    }catch(e){if($('#securityProgress'))$('#securityProgress').textContent=e.message}
  }
  const views={
    start:['Activar verificación','Confirma tu contraseña para vincular la aplicación autenticadora. Al activar el segundo factor se cerrarán las otras sesiones.','Continuar'],
    password:['Cambiar contraseña','Se cerrarán las demás sesiones. Tu clave de cifrado seguirá igual.','Cambiar contraseña'],
    disable:['Desactivar verificación','El segundo factor y sus códigos se retirarán. Las otras sesiones se cerrarán.','Desactivar'],
    recovery:['Renovar códigos','Los códigos anteriores dejarán de funcionar. Guarda los nuevos al terminar.','Generar códigos nuevos'],
    delete:['Eliminar la cuenta','Se eliminarán la cuenta, sus sesiones, la configuración del segundo factor y el historial local de este navegador. Las descargas y las copias en otros dispositivos deben eliminarse allí. Esta acción es permanente.','Eliminar definitivamente']
  };
  function proof(action){
    const [title,summary,submit]=views[action];
    session.open(title,`<form id="accountProof" class="safe-form">
      <p>${esc(summary)}</p>
      <label>Contraseña actual<input required type="password" name="password" maxlength="128" autocomplete="current-password"></label>
      ${info.mfa?'<label>Código nuevo de tu aplicación o código de recuperación<input required name="code" maxlength="40" autocomplete="one-time-code" spellcheck="false"></label>':''}
      ${action==='password'?'<label>Nueva contraseña · mínimo 15 caracteres<input required type="password" name="new_password" minlength="15" maxlength="128" autocomplete="new-password"></label><label>Repite la nueva contraseña<input required type="password" name="repeat" minlength="15" maxlength="128" autocomplete="new-password"></label>':''}
      ${action==='delete'?'<label class="safe-check"><input type="checkbox" id="eraseAccountConsent" required>Confirmo que quiero eliminar mi cuenta y entiendo qué datos se borrarán.</label>':''}
      <p class="account-error" role="alert"></p>
      <div class="safe-actions"><button type="submit" class="button button-primary">${esc(submit)}</button>${op('dashboard','Volver','quiet')}</div>
      </form>`);
    const form=$('#accountProof');
    form.onsubmit=async e=>{
      e.preventDefault();
      const fd=Object.fromEntries(new FormData(form)),msg=form.querySelector('[role=alert]'),btn=form.querySelector('[type=submit]');
      if(action==='password'&&fd.new_password!==fd.repeat){msg.textContent='Las contraseñas no coinciden.';return}
      delete fd.repeat;
      if(!form.checkValidity()||btn.disabled)return;
      const path=['start','disable','recovery'].includes(action)?'mfa/'+action:action;
      btn.disabled=true;
      try{
        const response=await call(path,fd);
        form.reset();
        if(action==='delete'){
          if(!vault.erase())alert('La cuenta se eliminó. Borra los datos de este sitio desde los ajustes del navegador para retirar la copia local.');
          api.leave(true);
          return;
        }
        if(!form.isConnected&&action!=='recovery')return;
        if(action==='start')setup(response);
        else if(action==='recovery')codes(response.codes);
        else{toast('Cambios guardados.');dashboard()}
      }catch(err){msg.textContent=err.message;btn.disabled=false}
    };
  }
  function setup(reply){
    session.open('Vincula tu aplicación',`<form class="safe-form" id="twoStepForm">
      <p>Escanea el QR con tu autenticador o copia la clave manual. Completa este paso en diez minutos.</p>
      <img class="account-qr" width="210" height="210" src="${esc(reply.qr)}" alt="Código QR de configuración de CHRONA">
      <details><summary>Ver clave manual</summary><code id="manualSeed">${esc(reply.key)}</code></details>
      <label>Código de seis dígitos<input id="verifyOTP" type="text" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" maxlength="6" required></label>
      <p class="account-error" role="alert"></p><div class="safe-actions"><button type="submit" class="button button-primary">Verificar y activar</button>${op('dashboard','Cancelar','quiet')}</div></form>`);
    const form=$('#twoStepForm'),btn=form.querySelector('[type=submit]');
    form.onsubmit=async e=>{
      e.preventDefault();
      if(!form.checkValidity()||btn.disabled)return;
      btn.disabled=true;
      try{
        const response=await call('mfa/confirm',{code:$('#verifyOTP').value});
        form.reset();codes(response.codes);
      }catch(err){form.querySelector('[role=alert]').textContent=err.message;btn.disabled=false}
    };
  }
  function codes(items){
    session.open('Guarda tus códigos',`<div class="safe-form"><p>La verificación está activa. Si pierdes el autenticador, cada código sustituye al segundo paso una sola vez. Guárdalos aparte de la contraseña. Solo los mostraremos ahora.</p>
      <ol id="recoveryList">${items.map(c=>`<li><code>${esc(c)}</code></li>`).join('')}</ol>
      <div class="safe-actions"><button type="button" id="saveRecovery" class="button button-secondary">Descargar códigos sin cifrar</button>${op('dashboard','Ya los guardé','primary')}</div></div>`);
    $('#saveRecovery').onclick=()=>api.download('chrona-codigos.txt','CHRONA · Códigos de un solo uso\n\n'+items.join('\n')+'\n','text/plain;charset=utf-8');
  }

  async function handleAction(e){
    const btn=e.target.closest('[data-account-action],[data-revoke]');
    if(!btn||btn.disabled)return;
    const op=btn.dataset.accountAction;
    if(op==='dashboard'){dashboard();return}
    if(views[op]&&info){proof(op);return}
    if(op==='revoke'||btn.dataset.revoke){
      if(!confirm(op==='revoke'?'¿Cerrar todas las demás sesiones?':'¿Cerrar la sesión elegida?'))return;
      btn.disabled=true;
      try{await call('device/revoke',{device:btn.dataset.revoke||'others'});dashboard()}
      catch(err){if($('#accountNotice'))$('#accountNotice').textContent=err.message;btn.disabled=false}
    }
  }
  let lastUse=Date.now(),posted=Date.now(),validating=false,lastFocus=null;
  const curtain=()=>$('#privacyCurtain');
  function cover(){
    if(!curtain()||curtain().open)return;
    lastFocus=document.activeElement.closest('.account-popover')?$('#accountMenuTrigger'):document.activeElement;
    $('#curtainMessage').textContent='La sesión sigue abierta. Cierra la sesión antes de dejar el equipo.';
    document.body.classList.add('is-covered');
    curtain().showModal();
    $('#privacyUncover').focus();
  }
  async function uncover(){
    if(!curtain()?.open||document.hidden)return;
    if(!api.demo()&&!await api.check()){
      if($('#curtainMessage'))$('#curtainMessage').textContent='No pudimos verificar la sesión. Revisa la conexión.';
      return;
    }
    document.body.classList.remove('is-covered');
    curtain().close();
    if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true});
    lastUse=Date.now();await heartbeat();
  }
  async function heartbeat(){
    if(api.demo()||!user()||validating||document.hidden||curtain()?.open)return;
    if(Date.now()-lastUse>=1800000){cover();return}
    if(lastUse<=posted||Date.now()-posted<60000)return;
    validating=true;
    try{await call('activity',{});posted=Date.now()}catch(_){cover()}
    finally{validating=false}
  }
  function bind(){
    $('#coverScreen').onclick=cover;
    $('#privacyUncover').onclick=uncover;
    $('#curtainExit').onclick=()=>$('#logoutAccount').click();
    curtain().addEventListener('cancel',e=>e.preventDefault());
    document.addEventListener('keydown',e=>{
      if(e.altKey&&e.shiftKey&&e.code==='KeyP'){e.preventDefault();cover()}
    });
    if(user().kind!=='personal')return;
    $('#manageAccount').onclick=dashboard;
    $('#secureAccount').onclick=dashboard;
    document.addEventListener('click',handleAction);
    window.addEventListener('pagehide',()=>{cover();vault.release()});
    window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)cover();
      else if(curtain()?.open)$('#privacyUncover').focus({preventScroll:true});
    });
    const activity=()=>{if(curtain()?.open||document.hidden)return;lastUse=Date.now();heartbeat()};
    for(const ev of ['pointerdown','keydown','input','wheel','touchstart'])document.addEventListener(ev,activity,{passive:true});
    // Idle expiry is enforced independently by the server. Checking it never renews a session.
    setInterval(async()=>{
      if(!user()||document.hidden||validating)return;
      if(Date.now()-lastUse>=1800000)cover();
      if(!await api.check())cover();
      await heartbeat();
    },60000);
  }
  return {bind,cover,dashboard};
};

