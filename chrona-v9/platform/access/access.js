(function () {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const portrait = $(".profile-avatar img");
  if (portrait) {
    portrait.addEventListener("error", () => portrait.remove(), {once: true});
    if (portrait.complete && !portrait.naturalWidth) portrait.remove();
  }
  let creating = false;
  const params = new URLSearchParams(location.search);
  let next = params.get("next") || "/app/";
  if (location.hash && !next.includes("#")) next += location.hash;
  function error(selector, message) { $(selector).textContent = message; $(selector).focus(); }
  function resetCode(){
    $("#otpField").hidden=true;
    $("#accountOtp").required=false;
    $("#accountOtp").value="";
  }
  $("#accountEmail").addEventListener("input", resetCode);
  function setMode() {
    resetCode();
    $("#nameField").hidden = !creating;
    $("#accountName").required = creating;
    $("#accountPassword").autocomplete = creating ? "new-password" : "current-password";
    $("#accountPassword").minLength = creating ? 15 : 1;
    $("#accountPassword").setAttribute("aria-describedby", creating ? "passwordHelp" : "");
    $("#passwordHelp").hidden = !creating;
    $("#accessTitle").textContent = creating ? "Crea tu cuenta" : "Tu espacio en CHRONA";
    $("#accessLead").textContent = creating ? "Empecemos con tu nombre y tus datos de acceso." : "Inicia sesión para consultar tus exámenes.";
    $("#submitAccount").textContent = creating ? "Crear mi cuenta →" : "Iniciar sesión →";
    $("#switchPrompt").textContent = creating ? "¿Ya tienes una cuenta?" : "¿Es tu primera vez?";
    $("#switchMode").textContent = creating ? "Iniciar sesión" : "Crear una cuenta";
    $("#formError").textContent = "";
    document.title = (creating ? "Crear cuenta" : "Iniciar sesión") + " · CHRONA";
  }
  async function enter(endpoint, payload, button, errorSelector) {
    const previous = button.textContent;
    button.disabled = true; button.textContent = "Entrando…"; $(errorSelector).textContent = "";
    try {
      const response = await fetch(endpoint, {method: "POST", credentials: "same-origin",
        headers: {"Content-Type": "application/json", "X-Chrona-Request": "1"}, body: JSON.stringify({...payload, next})});
      const data = await response.json();
      if(data.needsCode){
        $("#otpField").hidden=false;$("#accountOtp").required=true;$("#accountOtp").focus();
        return;
      }
      if (!response.ok) throw new Error(data.error || "No pudimos iniciar sesión. Vuelve a intentarlo.");
      $("#accountPassword").value = "";resetCode();
      if(endpoint!=='/api/auth/demo'&&window.BroadcastChannel){
        try{
          const active=new BroadcastChannel('chrona-v9-workspace');
          active.postMessage('identity');active.close();
        }catch(_){}
      }
      location.replace(data.redirectTo);
    } catch (reason) { error(errorSelector, reason.message || "Comprueba la conexión e inténtalo otra vez."); }
    finally { button.disabled = false; button.textContent = previous; }
  }
  $("#switchMode").addEventListener("click", () => { creating = !creating; setMode(); $("#accessTitle").focus(); });
  $("#showPassword").addEventListener("click", () => {
    const showing = $("#accountPassword").type === "password";
    $("#accountPassword").type = showing ? "text" : "password";
    $("#showPassword").textContent = showing ? "Ocultar" : "Mostrar";
    $("#showPassword").setAttribute("aria-pressed", String(showing));
    $("#showPassword").setAttribute("aria-label", showing ? "Ocultar contraseña" : "Mostrar contraseña");
  });
  $("#accountForm").addEventListener("submit", event => {
    event.preventDefault();
    enter(creating ? "/api/auth/register" : "/api/auth/login", {
      email: $("#accountEmail").value.trim(), password: $("#accountPassword").value,
      ...(creating ? {name: $("#accountName").value.trim()} : {code:$("#accountOtp").value.trim()})
    }, $("#submitAccount"), "#formError");
  });
  $("#enterProfile").addEventListener("click", () => enter("/api/auth/demo", {}, $("#enterProfile"), "#profileError"));
  (async () => {
    try {
      const response = await fetch("/api/auth/me", {credentials: "same-origin"});
      if (!response.ok) throw new Error("access");
      const data = await response.json();
      if (data.authenticated) { location.replace(next.startsWith("/app/") && !next.includes("\\") ? next : "/app/"); return; }
      $("#accountForm").hidden = data.demo;
      $("#profileAccess").hidden = !data.demo;
      if (data.demo) {
        const first = data.demoName.split(" ")[0];
        $("#profileName").textContent = data.demoName;
        $("#accessTitle").textContent = "Explora la demo";
        $(".profile-choice div > span").textContent = "Perfil de ejemplo";
        $("#accessLead").textContent = "Recorre cuatro exámenes de ejemplo sin crear una cuenta.";
        $("#enterProfile").textContent = "Entrar como " + first + " →";
        if(next.startsWith('/app/?practica=')){
          $('#accessLead').textContent='Abre un perfil simulado en una pestaña independiente. Tu historial permanece separado.';
          $('#profileName').textContent='Práctica de CHRONA';
          $('.profile-avatar').textContent='D';
          $('#enterProfile').textContent='Abrir ejemplo →';
        }
        const personal = new URL("/login", location.href); personal.port = "8942";
        $("#alternateAccess").href = personal.href; $("#alternateAccess").textContent = "Entrar a mi cuenta";
        personal.pathname = "/";
        $("#publicHome").href = personal.href; $("#backHome").href = personal.href;
      }
      $("#accessLoading").hidden = true; $("#accessContent").hidden = false;
    } catch (_) { $("#accessLoading").hidden = true; $("#connectionError").hidden = false; }
    finally { $("#accessPanel").setAttribute("aria-busy", "false"); }
  })();
}());
