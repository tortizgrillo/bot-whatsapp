const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {Client,LocalAuth}=require("whatsapp-web.js");
const {matches,format}=require("./filter.cjs");
const env=process.env;
const source=env.X_SOURCE||"api";
if(!["api","web"].includes(source))throw Error("X_SOURCE inválido");
const mode=env.BOT_MODE||"off";
if(!["off","setup","dry-run","live"].includes(mode)) throw Error("BOT_MODE inválido");
if(mode==="off"){console.log("BOT desactivado");process.exit(0);}
const dir=env.RAILWAY_VOLUME_MOUNT_PATH||env.DATA_DIR;
if(!dir) throw Error("Configure volumen persistente /data antes de iniciar");
fs.mkdirSync(dir,{recursive:true});
const file=path.join(dir,source==="web"?(mode==="dry-run"?"dispatch-web-dry-run.json":"dispatch-web-state.json"):(mode==="dry-run"?"dispatch-dry-run.json":"dispatch-state.json"));
const state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{startedAt:new Date().toISOString(),sinceId:null,pending:null};
function save(){const tmp=file+".tmp";fs.writeFileSync(tmp,JSON.stringify(state),{mode:0o600});fs.renameSync(tmp,file);}
const phone=env.WA_PAIR_METHOD==="qr"?"":(env.WA_PHONE_NUMBER||"");
if(phone&&!/^\d{8,15}$/.test(phone)) throw Error("WA_PHONE_NUMBER debe contener solo dígitos internacionales");
if(mode!=="setup"&&source==="api"&&!env.X_BEARER_TOKEN) throw Error("Falta X_BEARER_TOKEN");
if(mode!=="setup"&&source==="web"&&env.X_AUTHORIZED_WEB_READ!=="true")throw Error("Lectura web desactivada: requiere autorización de X");
if(mode==="live"&&source==="web")throw Error("Fuente web experimental: solo simulación hasta validar cobertura");
if(!env.WA_GROUP_NAME&&!env.WA_GROUP_ID) throw Error("Falta destino WhatsApp");
const minSeconds=source==="web"?2:30;
const rawSeconds=Number(source==="web"?(env.WEB_POLL_SECONDS||2):(env.POLL_SECONDS||60));
if(!Number.isFinite(rawSeconds)||rawSeconds<minSeconds) throw Error("POLL_SECONDS debe ser >="+minSeconds);
const client=new Client({
  authStrategy:new LocalAuth({dataPath:path.join(dir,"wa-auth")}),
  webVersionCache:{type:"none"},
  ...(phone?{pairWithPhoneNumber:{phoneNumber:phone,showNotification:true,intervalMs:180000}}:{}),
  puppeteer:{headless:env.WA_HEADFUL!=="true",executablePath:env.PUPPETEER_EXECUTABLE_PATH||"/usr/bin/chromium",args:["--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage","--disable-gpu","--renderer-process-limit=2","--js-flags=--max-old-space-size=384","--disk-cache-dir=/tmp/bot-wa-cache","--disk-cache-size=16777216","--media-cache-size=8388608"]}
});
let ready=false, stopped=false, running=false, groupId=null, userId=null, timer=null;
const log=(msg)=>console.log(new Date().toISOString()+" "+msg);
let authTimer=null, readyEvent=false, resourceTimer=null, initialOomKills=null;
function resourceSnapshot(){
  const read=(p)=>{try{return fs.readFileSync(p,"utf8").trim();}catch{return null;}};
  const mem=(s)=>s&&/^\d+$/.test(s)?Math.round(Number(s)/1048576):s;
  const events=read("/sys/fs/cgroup/memory.events");
  let volume=null;
  try{const v=fs.statfsSync(dir);volume={totalMB:Math.round(v.blocks*v.bsize/1048576),freeMB:Math.round(v.bavail*v.bsize/1048576)};}catch{}
  log("Recursos: "+JSON.stringify({ramMB:mem(read("/sys/fs/cgroup/memory.current")),picoRamMB:mem(read("/sys/fs/cgroup/memory.peak")),limiteRamMB:mem(read("/sys/fs/cgroup/memory.max")),eventosMemoria:events?Object.fromEntries(events.split("\n").map(s=>s.split(/\s+/)).filter(a=>a.length===2)):null,volumen:volume,nodeRSSMB:Math.round(process.memoryUsage().rss/1048576)}));
}
function checkResources(){
  resourceSnapshot();
  let kills=null;
  try{const line=fs.readFileSync("/sys/fs/cgroup/memory.events","utf8").match(/^oom_kill\s+(\d+)$/m);if(line)kills=Number(line[1]);}catch{}
  if(kills===null)return;
  if(initialOomKills===null){initialOomKills=kills;return;}
  if(kills>initialOomKills&&!closing&&!readyEvent){log("Nuevo evento OOM: se detiene la prueba sin borrar la sesión ni reiniciar");void shutdown(1);}
}
function clearAuthTimer(){clearTimeout(authTimer);authTimer=null;}
function armAuthTimer(){
  if(mode!=="setup"||readyEvent||closing||authTimer)return;
  authTimer=setTimeout(async()=>{
    if(readyEvent||closing)return;
    log("Diagnóstico: autenticado sin evento ready después de 240 segundos");
    resourceSnapshot();
    try{
      const probe=await Promise.race([
        client.pupPage.evaluate(()=>({
          documentReady:document.readyState,
          bridge:typeof window.WWebJS!=="undefined",
          store:typeof window.Store!=="undefined"
        })),
        new Promise((_,reject)=>setTimeout(()=>reject(Error("Tiempo de diagnóstico agotado")),15000))
      ]);
      log("Diagnóstico técnico: "+JSON.stringify(probe));
    }catch(e){log("Diagnóstico del navegador: "+safeError(e));}
    if(readyEvent||closing)return;
    log("Se detiene el navegador para revisar diagnóstico; no se elimina la sesión");
    await shutdown(1);
  },240000);
}
client.on("code",code=>{if(env.WA_PAIR_LOG==="true") log("Código de vinculación privado: "+code);else log("Código generado; habilite WA_PAIR_LOG temporalmente");});
client.on("qr",async qr=>{
  if(mode!=="setup" || env.WA_QR_LOG!=="true"){log("QR generado; habilite WA_QR_LOG solo en modo setup");return;}
  try{
    const png=await require("qrcode").toDataURL(qr,{errorCorrectionLevel:"M",scale:5,margin:4});
    log("QR PRIVADO (copiar desde data:image): "+png);
  }catch(e){log("Error al generar imagen QR");}
});
client.on("authenticated",()=>{log("WhatsApp autenticado; esperando sincronización");client.pupPage?.once("error",()=>log("Chromium: proceso de página no disponible"));armAuthTimer();});
client.on("loading_screen",(percent)=>log("Sincronización WhatsApp: "+percent+"%"));
client.on("auth_failure",()=>{clearAuthTimer();ready=false;log("Fallo de autenticación; revisar sesión");});
client.on("disconnected",()=>{ready=false;log("WhatsApp desconectado");void shutdown(1);});
async function api(endpoint,params={}){
  const url=new URL("https://api.x.com/2/"+endpoint);
  for(const [key,val] of Object.entries(params)) if(val!==undefined&&val!==null) url.searchParams.set(key,String(val));
  const r=await fetch(url,{headers:{Authorization:"Bearer "+env.X_BEARER_TOKEN},signal:AbortSignal.timeout(20000)});
  if(!r.ok) {const e=Error("X HTTP "+r.status);e.pause=[401,402,403,429].includes(r.status);throw e;}
  return r.json();
}
async function findGroup(){
  const chats=await client.getChats();
  const groups=chats.filter(c=>c.isGroup && (env.WA_GROUP_ID?c.id._serialized===env.WA_GROUP_ID:c.name===env.WA_GROUP_NAME));
  if(groups.length!==1) throw Error("Destino no encontrado o ambiguo; revisar grupo");
  return groups[0].id._serialized;
}
async function poll(){
  if(!ready||running||stopped||mode==="setup") return;
  running=true;
  try{
    if(state.pending) {stopped=true;throw Error("Envío anterior incierto; revisar manualmente antes de reanudar");}
    let sorted;
    if(source==="web"){
      const result=await require("./x-web-source.cjs").readWeb(client.pupBrowser,state.sinceId,env);
      if(result.baseline){state.sinceId=result.baseline;save();log("X web: línea de base guardada; no se reenvían publicaciones antiguas");return;}
      sorted=result.posts;
    }else{
    if(!userId) userId=(await api("users/by/username/Central_CBT")).data?.id;
    if(!userId) throw Error("No se obtuvo ID de la cuenta X");
    if(!fs.existsSync(file)) save();
    const params={"max_results":100,"tweet.fields":"created_at,note_tweet,author_id","exclude":"retweets",...(state.sinceId?{since_id:state.sinceId}:{start_time:state.startedAt})};
    let next, pages=0;const posts=new Map();
    do{
      const result=await api("users/"+userId+"/tweets",{...params,pagination_token:next});
      for(const p of result.data||[]) if(p.author_id===userId && /^\d+$/.test(p.id)) posts.set(p.id,p);
      next=result.meta?.next_token;
      if(++pages>=10&&next) throw Error("Demasiadas páginas; revisar atraso antes de continuar");
    }while(next);
    sorted=[...posts.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1);

    }
    for(const original of sorted){
      if(!ready||stopped) break;
      if(state.sinceId&&BigInt(original.id)<=BigInt(state.sinceId)) continue;
      const post={...original,text:original.note_tweet?.text||original.text};
      if(matches(post.text)){
        if(mode==="live"){
          // Persist intent first. Ambiguous sends halt instead of automatically duplicating.
          state.pending=post.id;save();
          await client.sendMessage(groupId,format(post),{linkPreview:false});
          state.pending=null;
          log("Enviado ID "+post.id);
        }else log("Simulación: coincide ID "+post.id);
      }
      state.sinceId=post.id;save();
    }
  }catch(e){log(e.message||"Error");if(e.pause||state.pending){stopped=true;log("Lectura pausada; revisar credenciales, saldo o envío incierto");}}
  finally{running=false;}
}
client.on("ready",async()=>{
  if(readyEvent)return;
  readyEvent=true;clearAuthTimer();clearInterval(resourceTimer);resourceSnapshot();log("Evento ready de WhatsApp recibido");
  try{
    groupId=await findGroup();ready=true;
    log("WhatsApp y destino verificados; modo "+mode);
    if(mode==="setup"){
      log("Diagnóstico: fuente "+source+"; intervalo objetivo "+rawSeconds+" segundos; envíos desactivados");
      const example={text:"10-0-1 CALLE DE PRUEBA / ESQUINA DE PRUEBA RX-5, B-9"};
      if(!matches(example.text)||!format(example).includes("*MM*: RX-5, B-9"))throw Error("Falló prueba de formato");
      log("Prueba interna de filtro y formato correcta; ningún mensaje enviado");
      return;
    }
    await poll();
    if(!timer) timer=setInterval(poll,rawSeconds*1000);
  }catch(e){ready=false;log(e.message||"Error de configuración");}
});
function safeError(e){
  const msg=String(e?.message||e||"Error desconocido")
    .replace(/https?:\/\/\S+/gi,"[url]")
    .replace(/data:image\/\S+/gi,"[imagen]")
    .replace(/\b(?:Bearer|token|password|secret)\s*[:= ]\s*\S+/gi,"[credencial]")
    .replace(/\b[A-Za-z0-9_+/=-]{40,}\b/g,"[dato omitido]")
    .slice(0,1800);
  return String(e?.name||"Error")+": "+msg;
}
let closing=false;
async function shutdown(code){
  if(closing)return;
  closing=true;stopped=true;clearAuthTimer();clearInterval(timer);clearInterval(resourceTimer);
  const deadline=setTimeout(()=>process.exit(code),12000);deadline.unref();
  try{await client.destroy();}catch(e){log("Cierre de navegador: "+safeError(e));}
  finally{clearTimeout(deadline);process.exit(code);}
}
process.on("SIGTERM",()=>shutdown(0));
process.on("SIGINT",()=>shutdown(0));
log("Iniciando WhatsApp en modo "+mode+"; sesión persistente "+(fs.existsSync(path.join(dir,"wa-auth","session"))?"encontrada":"no encontrada"));
// Railway guarantees an exclusive mount for a service volume. Never remove a live local lock.
function releaseStaleChromiumLock(){
  const profile=path.join(dir,"wa-auth","session");
  const lock=path.join(profile,"SingletonLock");
  let target;
  try{target=fs.readlinkSync(lock);}
  catch(e){if(e.code==="ENOENT")return;throw e;}
  const owner=/^(.+)-([1-9]\d*)$/.exec(target);
  if(!owner)throw Error("Formato de bloqueo Chromium desconocido; no se modifica el perfil");
  const pid=Number(owner[2]);
  if(!Number.isSafeInteger(pid)||pid<=0||pid>2147483647)throw Error("PID de bloqueo inválido");
  if(owner[1]===os.hostname()){
    let active=true;
    try{process.kill(pid,0);}catch(e){if(e.code==="ESRCH")active=false;else throw e;}
    if(active)throw Error("Chromium sigue activo localmente; no se modifica el perfil");
  }else if(!env.RAILWAY_VOLUME_MOUNT_PATH||path.resolve(env.RAILWAY_VOLUME_MOUNT_PATH)!==path.resolve(dir)||!env.RAILWAY_SERVICE_ID){
    throw Error("Bloqueo de otro contenedor sin volumen exclusivo verificado; no se modifica el perfil");
  }
  const markers=["SingletonLock","SingletonSocket","SingletonCookie"];
  // Validate all markers before removing any. Unlink symlinks themselves, never their targets.
  for(const marker of markers){
    try{if(!fs.lstatSync(path.join(profile,marker)).isSymbolicLink())throw Error("Marcador Chromium inesperado: "+marker);}
    catch(e){if(e.code!=="ENOENT")throw e;}
  }
  if(fs.readlinkSync(lock)!==target)throw Error("El propietario del bloqueo cambió");
  for(const marker of ["SingletonSocket","SingletonCookie","SingletonLock"]){
    try{fs.unlinkSync(path.join(profile,marker));}
    catch(e){if(e.code!=="ENOENT")throw e;}
  }
  log("Bloqueo obsoleto de Chromium retirado; sesión de WhatsApp conservada");
}
(async()=>{
  try{checkResources();if(mode==="setup")resourceTimer=setInterval(checkResources,10000);releaseStaleChromiumLock();await client.initialize();}
  catch(e){log("No se pudo iniciar WhatsApp: "+safeError(e));await shutdown(1);}
})();
