import makeWASocket,{useMultiFileAuthState,DisconnectReason,Browsers,jidNormalizedUser,getUrlInfo} from "@whiskeysockets/baileys";
import pino from "pino";
import fs from "node:fs";
import path from "node:path";
import {startOAuth,runApiDry} from "./x-api.mjs";
import {createMonitor} from "./monitor.mjs";
import {createCommuneResolver} from "./commune-resolver.mjs";
import {createPrivateAlerts,sendParallel,testTeniente1Once,testOwnerDescriptionsOnce} from "./private-alerts.mjs";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {matches,format,parseDispatch,filteredUnits,isAlarmDispatch}=require("./filter.cjs");
const dispatchMatches=text=>{const parsed=parseDispatch(text);return parsed?filteredUnits(parsed.units).length>0:matches(text);};
// Independent private route; only exact units from a parsed dispatch.
const fourthUnits=text=>{
  const parsed=parseDispatch(text);
  if(!parsed)return [];
  const found=parsed.units.match(/(?<![\p{L}\p{N}-])(?:B|H|X)\s*[-–—]\s*4(?![\p{L}\p{N}-])/giu)||[];
  return [...new Set(found.map(u=>u.toUpperCase().replace(/\s+/gu,"").replace(/[–—]/gu,"-")))];
};
const fourthTitle=units=>"*"+units.join(", ")+" "+(units.length===1?"despachado":"despachados")+"*";
process.umask(0o077);
const env=process.env;
const live=env.BOT_MODE==="live";
const fourthPhone=/^569\d{8}$/.test(env.WA_FOURTH_RECIPIENT||"")?env.WA_FOURTH_RECIPIENT:null;
const carplayPhone=/^569\d{8}$/.test(env.WA_CARPLAY_RECIPIENT||"")?env.WA_CARPLAY_RECIPIENT:null;
if(env.BOT_MODE!=="setup"&&!live)throw Error("Modo inválido");
if(live&&(env.X_API_MODE!=="live"||env.WA_LIVE_SEND!=="true"||env.WA_GROUP_NAME!=="DESPACHOS FÜNFTE 🔊"))throw Error("Configuración operativa incompleta");
if(!live&&env.X_API_MODE==="live")throw Error("Modo operativo no autorizado");
const dir=env.RAILWAY_VOLUME_MOUNT_PATH||env.DATA_DIR;
if(!dir||!path.isAbsolute(dir))throw Error("Falta volumen persistente");
const phone=env.WA_PHONE_NUMBER||"";
const qrMode=env.WA_PAIR_METHOD==="qr";
if(!qrMode&&!/^\d{8,15}$/.test(phone))throw Error("Número de vinculación no configurado");
const profileName=env.WA_AUTH_PROFILE|| (qrMode?"wa-baileys-qr-auth":"wa-baileys-auth");
if(!/^wa-baileys-[a-z0-9-]{1,40}$/.test(profileName))throw Error("Perfil inválido");
const profile=path.join(dir,profileName);
fs.mkdirSync(profile,{recursive:true,mode:0o700});
const log=msg=>console.log(new Date().toISOString()+" "+msg);
const communeResolver=createCommuneResolver({dir,log,env});
if(live&&fourthPhone)log("CUARTA PRIVADA: filtro habilitado B-4, H-4, X-4; destino único");
if(live){communeResolver.start();
 // Read-only local diagnostic; no dispatch, no network request, no WhatsApp send.
 try{
  const cases=[
   ["Talcahuano","BLANCO ENCALADA","BULNES","Talcahuano"],
   ["Concepción","O'HIGGINS","ANÍBAL PINTO","Concepción"],
   ["Tomé","NOGUEIRA","IGNACIO SERRANO","Tomé"],
   ["Inexistente","CALLE FICTICIA ZZZ999","ESQUINA FICTICIA ZZZ999",null]
  ];
  let passed=0;
  for(const [label,street,corner,expected] of cases){
   const actual=communeResolver.resolve({street,corner});
   const ok=actual===expected; if(ok)passed++;
   log("COMUNAS OSM PRUEBA: "+JSON.stringify({label,street,corner,expected,actual,ok}));
  }
  log("COMUNAS OSM PRUEBA: "+passed+"/"+cases.length+" coincidencias esperadas; sin envíos");
 }catch{log("COMUNAS OSM PRUEBA: diagnóstico no disponible; sin envíos");}
}
const webAbort=new AbortController();
const oauthServer=startOAuth({dir,log,env});
let apiStarted=false,liveController=null,liveTask=null;
let socket=null,closing=false,attempt=0,saveQueue=Promise.resolve(),reconnectTimer=null,stableTimer=null;
let verifiedSocket=null;
const monitor=createMonitor({dir,log,enabled:live&&env.WA_SUPERVISION==="true",sendPrivate:async text=>{
  const sock=verifiedSocket;
  if(!sock||sock!==socket||closing)throw Error("WhatsApp no disponible");
  const previous=JSON.parse(fs.readFileSync(path.join(dir,"wa-baileys-qr-recovery-1","creds.json"),"utf8"));
  const recipient=jidNormalizedUser(previous?.me?.id||"");
  if(!/^\d+@s\.whatsapp\.net$/.test(recipient))throw Error("Destino privado no verificable");
  const sent=await sock.sendMessage(recipient,{text});
  return Boolean(sent?.key?.id);
}});
const transient=new Set([DisconnectReason.restartRequired,DisconnectReason.connectionClosed,DisconnectReason.connectionLost,DisconnectReason.timedOut,DisconnectReason.unavailableService].filter(Number.isInteger));
const reconnectDelays=[2000,5000,15000,30000,60000,120000];
function resources(){
  try{const read=f=>fs.readFileSync("/sys/fs/cgroup/"+f,"utf8").trim();
    const mb=s=>/^\d+$/.test(s)?Math.round(Number(s)/1048576):s;
    log("Recursos Baileys: "+JSON.stringify({ramMB:mb(read("memory.current")),limiteRamMB:mb(read("memory.max"))}));
  }catch{log("Memoria proceso Node MB: "+Math.round(process.memoryUsage().rss/1048576));}
}
async function stop(code){
  if(closing)return;closing=true;monitor.stop();webAbort.abort();liveController?.abort();oauthServer?.close();clearTimeout(reconnectTimer);clearTimeout(stableTimer);clearInterval(timer);
  const deadline=setTimeout(()=>process.exit(code),10000);deadline.unref();
  try{socket?.end(undefined);await saveQueue;}catch{}
  process.exit(code);
}
async function selfTest(sock){
  if(env.WA_SELF_TEST_ONCE!=="true")return;
  const marker=path.join(dir,"wa-self-test-v1.json");
  const recipient=jidNormalizedUser(sock.user?.id||"");
  if(!recipient||!recipient.endsWith("@s.whatsapp.net")){log("WhatsApp: prueba privada no iniciada; identidad propia no verificable");return;}
  try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}
  catch(e){if(e.code==="EEXIST"){log("WhatsApp: prueba privada ya registrada; no se repite");return;}throw e;}
  try{
    const result=await sock.sendMessage(recipient,{text:"BOT Despacho 2.0 | PRUEBA TÉCNICA PRIVADA\nEsta es una prueba de conexión. No corresponde a una emergencia ni requiere acción."});
    fs.writeFileSync(marker,JSON.stringify({state:result?.key?.id?"submitted":"unknown",at:new Date().toISOString()}),{mode:0o600});
    log("WhatsApp: prueba privada "+(result?.key?.id?"enviada al socket; entrega no verificada":"sin confirmación")+"; no se envió al grupo");
  }catch(e){log("WhatsApp: prueba privada fallida; sin reintento para evitar duplicados");}
}
async function hospitalPrivateTest(sock,stillConnected){
  if(env.WA_HOSPITAL_TEST_ONCE!=="true")return;
  const marker=path.join(dir,"wa-hospital-private-test-v1.json");
  if(fs.existsSync(marker))return;
  let recipient;
  try{
    // Use the same personal account that received the original private tests, not the new group sender.
    const previous=JSON.parse(fs.readFileSync(path.join(dir,"wa-baileys-qr-recovery-1","creds.json"),"utf8"));
    recipient=jidNormalizedUser(previous?.me?.id||"");
  }catch{log("Hospital prueba privada: cuenta personal anterior no disponible; sin envío");return;}
  if(!/^\d+@s\.whatsapp\.net$/.test(recipient)||!stillConnected()){log("Hospital prueba privada: destino personal no verificable; sin envío");return;}
  const sample={text:"10-3-9 HOSPITAL LAS HIGUERAS / RX-5, H-4"};
  const body=format(sample);
  if(!body.includes("*Lugar*: HOSPITAL LAS HIGUERAS")||!body.includes("*Esquina:* No informada")||!body.includes("google.com/maps/search/")){log("Hospital prueba privada: formato inválido; sin envío");return;}
  const message="*PRUEBA PRIVADA — SIMULACIÓN*\n_No corresponde a una emergencia real. No requiere acción._\n\n"+body;
  try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}
  catch(e){if(e.code==="EEXIST")return;log("Hospital prueba privada: registro no disponible; sin envío");return;}
  try{
    let preview=null;
    const url=body.match(/https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=[^\s]+/u)?.[0];
    if(url){try{const info=await getUrlInfo(url,{thumbnailWidth:192,fetchOpts:{timeout:3500}});if(info?.title)preview={...info,"matched-text":url,"canonical-url":url};}catch{}}
    if(!stillConnected())throw Error("WhatsApp desconectado");
    const result=await sock.sendMessage(recipient,{text:message,linkPreview:preview});
    fs.writeFileSync(marker,JSON.stringify({state:result?.key?.id?"submitted":"unknown",at:new Date().toISOString()}),{mode:0o600});
    log("Hospital prueba privada: "+(result?.key?.id?"enviada al socket; entrega por confirmar":"envío incierto")+"; miniatura "+(preview?.jpegThumbnail?"sí":"no")+"; ningún envío al grupo");
  }catch{log("Hospital prueba privada: fallo o envío incierto; no se repite");}
}
async function connect(){
  if(closing)return;
  const {state,saveCreds}=await useMultiFileAuthState(profile);
  log("Sesión Baileys guardada: "+(state.creds.registered?"sí":"no"));
  const sock=makeWASocket({auth:state,logger:pino({level:"silent"}),browser:Browsers.macOS("Desktop"),
    syncFullHistory:false,shouldSyncHistoryMessage:()=>false,markOnlineOnConnect:false,
    connectTimeoutMs:30000,defaultQueryTimeoutMs:30000});
  socket=sock;let pairRequested=false,opened=false,disconnected=false;
  sock.ev.on("creds.update",()=>{saveQueue=saveQueue.then(()=>saveCreds()).catch(()=>{log("No se pudo guardar autenticación; detener");void stop(1);});});
  sock.ev.on("connection.update",async update=>{
    if(closing||socket!==sock||disconnected)return;
    try{
      if(update.qr&&!state.creds.registered&&qrMode){
        if(env.WA_QR_LOG!=="true"){log("QR disponible; visualización desactivada");return;}
        const image=await require("qrcode").toDataURL(update.qr,{errorCorrectionLevel:"M",scale:5,margin:4});
        if(!closing&&socket===sock&&!opened)log("QR PRIVADO: "+image);
      }
      if(update.qr&&!state.creds.registered&&!qrMode&&!pairRequested){
        pairRequested=true;
        if(env.WA_PAIR_LOG!=="true"){log("Vinculación pendiente; habilitar WA_PAIR_LOG temporalmente");return;}
        const code=await sock.requestPairingCode(phone);
        log("Código de vinculación privado: "+code);
      }
      if(update.connection==="open"&&!opened){
        opened=true;log("WhatsApp conectado mediante Baileys; verificando destino");
        clearTimeout(stableTimer);stableTimer=setTimeout(()=>{if(!closing&&socket===sock&&!disconnected){attempt=0;log("WhatsApp estable; contador de reconexión reiniciado");}},300000);
        await saveQueue;
        const groups=Object.values(await sock.groupFetchAllParticipating());
        const dest=groups.filter(g=>env.WA_GROUP_ID?g.id===env.WA_GROUP_ID:g.subject===env.WA_GROUP_NAME);
        if(dest.length!==1){log("Grupo destino no encontrado o ambiguo; ningún mensaje enviado");return;}
        const sample={text:"10-0-1 CALLE DE PRUEBA / ESQUINA DE PRUEBA RX-5, B-9"};
        if(!matches(sample.text)||!format(sample).includes("*MM*: RX-5, B-9"))throw Error("formato");
        resources();
        log("WhatsApp y destino verificados; modo "+env.BOT_MODE+" Baileys");
        log("Prueba de formato correcta; ningún mensaje enviado al grupo.");
        if(disconnected||closing||socket!==sock)return;
        if(live){
          if(dest[0].subject!==env.WA_GROUP_NAME||!dest[0].id.endsWith("@g.us"))throw Error("Grupo no autorizado");
          if(liveTask)await liveTask;
          if(disconnected||closing||socket!==sock)return;
          verifiedSocket=sock;monitor.connected();
          liveController=new AbortController();
          const signal=liveController.signal;
          const privateAlerts=createPrivateAlerts({dir,env,log,isAlarm:isAlarmDispatch,send:async(phone,message,fresh,preview)=>{
            if(closing||disconnected||socket!==sock||!fresh())throw Error("Alerta privada no vigente");
            const sent=await sock.sendMessage(phone+"@s.whatsapp.net",{text:message,linkPreview:preview});
            return Boolean(sent?.key?.id);
          }});
          // Private CarPlay copy of real, already-filtered dispatches only.
          const carplayLedger=path.join(dir,"wa-carplay-private-v1");
          let carplayReady=false,carplayAlarmRecipient=false;
          if(carplayPhone){
            try{
              fs.mkdirSync(carplayLedger,{recursive:true,mode:0o700});
              carplayReady=true;
              const ownJid=jidNormalizedUser(sock.user?.id||"");
              log("CARPLAY PRIVADO: habilitado; solo despachos reales"+(ownJid===carplayPhone+"@s.whatsapp.net"?"; destino es cuenta propia, iOS podría no notificar":""));
            }catch{log("CARPLAY PRIVADO: registro no disponible; ruta desactivada; grupo sin cambios");}
            try{
              const roles=["capitan","teniente1","teniente2","teniente3","teniente4"];
              const values=JSON.parse(env.WA_ALARM_RECIPIENTS||"{}");
              carplayAlarmRecipient=env.WA_ALARM_PRIVATE==="true"&&Object.keys(values).length===roles.length&&roles.every(role=>typeof values[role]==="string"&&/^569\d{8}$/.test(values[role]))&&new Set(Object.values(values)).size===roles.length&&Object.values(values).includes(carplayPhone);
            }catch{}
          }
          const sendCarplay=async(message,post,fresh,preview,units,groupMatch)=>{
            if(!carplayReady||!/^\d{1,25}$/.test(post?.id||"")||!fresh())return;
            if(units.length&&fourthPhone===carplayPhone)return;
            if(groupMatch&&carplayAlarmRecipient&&isAlarmDispatch(post.text))return;
            if(closing||disconnected||socket!==sock)return;
            const marker=path.join(carplayLedger,post.id+".json");
            try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}
            catch(e){if(e.code!=="EEXIST")log("CARPLAY PRIVADO: registro no disponible; envío omitido");return;}
            let state="unknown";
            try{
              if(closing||disconnected||socket!==sock||!fresh()){state="expired";return;}
              const body=groupMatch?message:message.replace(/^[^\n]*/u,()=>fourthTitle(units));
              const sent=await sock.sendMessage(carplayPhone+"@s.whatsapp.net",{text:body,linkPreview:preview});
              if(sent?.key?.id)state="submitted";
            }catch{}
            finally{
              try{fs.writeFileSync(marker,JSON.stringify({state,at:new Date().toISOString()}),{mode:0o600});}catch{}
              log("CARPLAY PRIVADO: ID "+post.id+"; "+(state==="submitted"?"enviado al socket; entrega no confirmada":state==="expired"?"omitido por vigencia":"envío incierto; sin reintento"));
            }
          };
          const sendFourth=async(message,post,fresh,preview,units,testIndex=0)=>{
            if(!fourthPhone||!units.length||!/^\d{1,25}$/.test(post.id||"")||!fresh())return false;
            const marker=path.join(dir,testIndex?"wa-fourth-test-20261214-01-"+testIndex+".json":"wa-fourth-"+post.id+".json");
            try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}
            catch(e){if(e.code!=="EEXIST")log("CUARTA PRIVADA: registro no disponible; ID "+post.id);return false;}
            let state="unknown";
            try{
              if(closing||disconnected||socket!==sock||!fresh()){state="expired";return false;}
              let body=message.replace(/^[^\n]*/u,()=>fourthTitle(units));
              if(testIndex)body="*PRUEBA PRIVADA — SIMULACIÓN "+testIndex+"/2*\n_No corresponde a una emergencia real. No requiere acción._\n\n"+body+"\n\n_FIN DE LA PRUEBA_";
              const sent=await sock.sendMessage(fourthPhone+"@s.whatsapp.net",{text:body,linkPreview:preview});
              if(sent?.key?.id){state="submitted";return true;}
              return false;
            }catch{return false;}
            finally{
              try{fs.writeFileSync(marker,JSON.stringify({state,at:new Date().toISOString()}),{mode:0o600});}catch{}
              log((testIndex?"CUARTA PRUEBA PRIVADA: "+testIndex+"/2":"CUARTA PRIVADA: ID "+post.id)+"; "+(state==="submitted"?"enviado al socket; entrega no confirmada":state==="expired"?"omitido por vigencia":"envío incierto; sin reintento"));
            }
          };
          liveTask=runApiDry({dir,log,signal,matches:text=>dispatchMatches(text)||Boolean(fourthPhone&&fourthUnits(text).length),format,groupId:dest[0].id,onPoll:()=>{if(!signal.aborted)monitor.poll();},sendGroup:async(message,post,fresh)=>{
            const groupMatch=dispatchMatches(post.text);
            const units=fourthPhone?fourthUnits(post.text):[];
            const unavailable=()=>closing||disconnected||socket!==sock||!fresh();
            if(unavailable()){if(!groupMatch)return {privateOnly:true,submitted:false};throw Error("Conexión o despacho no vigente");}
            try{const parsed=parseDispatch(post.text),inferred=communeResolver.resolve(parsed),point=communeResolver.locate(parsed);if(inferred||point){message=format(post,inferred,point);if(inferred)log("COMUNAS OSM: inferida "+inferred+" para ID "+post.id);if(point)log("COORDENADAS OSM: enlace exacto para ID "+post.id);}}catch{log("COMUNAS OSM: resolución fallida; se conserva mensaje original");}
            let preview=null;
            const url=message.match(/https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=[^\s]+/u)?.[0];
            if(url){try{const info=await getUrlInfo(url,{thumbnailWidth:192,fetchOpts:{timeout:3500}});if(info?.title)preview={...info,"matched-text":url,"canonical-url":url};}catch{log("WhatsApp Maps: vista previa no disponible; se conserva enlace");}}
            void sendCarplay(message,post,fresh,preview,units,groupMatch).catch(()=>log("CARPLAY PRIVADO: fallo aislado; grupo sin cambios"));
            if(!groupMatch){
              return {privateOnly:true,submitted:await sendFourth(message,post,fresh,preview,units)};
            }
            if(units.length)void sendFourth(message,post,fresh,preview,units).catch(()=>log("CUARTA PRIVADA: fallo aislado; grupo sin cambios"));
            return sendParallel({log,sendGroup:async()=>{
              if(closing||disconnected||socket!==sock||!fresh())throw Error("Conexión o despacho no vigente");
              const sent=await sock.sendMessage(dest[0].id,{text:message,linkPreview:preview});
              return Boolean(sent?.key?.id);
            },notifyPrivate:()=>privateAlerts(message,post,fresh,preview)});
          },env}).then(()=>{if(!signal.aborted)monitor.failed("Lectura de X detenida; revisar registros de Railway.");}).catch(e=>{if(!signal.aborted){const reason=Number.isInteger(e.status)?"HTTP "+e.status:"revisar configuración o respuesta";log("BOT LIVE: lector detenido; "+reason);monitor.failed("Lectura de X detenida: "+reason);}});
          // Explicit user-authorized two-message commissioning; private route only.
          void (async()=>{
            if(env.WA_FOURTH_TEST_ONCE!=="20261214-01"||!fourthPhone)return;
            const connected=()=>!closing&&!disconnected&&socket===sock&&!signal.aborted;
            const samples=[
              {id:"1",text:"10-4-3 BLANCO ENCALADA / BULNES B-4",expected:["B-4"]},
              {id:"2",text:"10-0-4 NOGUEIRA / IGNACIO SERRANO H-4, X-4",expected:["H-4","X-4"]}
            ];
            for(let i=0;i<samples.length;i++){
              if(!connected())return;
              const post=samples[i],units=fourthUnits(post.text);
              if(dispatchMatches(post.text)||JSON.stringify(units)!==JSON.stringify(post.expected)){log("CUARTA PRUEBA PRIVADA: filtro inválido; sin envío");continue;}
              if(fs.existsSync(path.join(dir,"wa-fourth-test-20261214-01-"+(i+1)+".json")))continue;
              const parsed=parseDispatch(post.text),inferred=communeResolver.resolve(parsed),point=communeResolver.locate(parsed);
              await sendFourth(format(post,inferred,point),post,connected,null,units,i+1);
            }
          })().catch(()=>log("CUARTA PRUEBA PRIVADA: error aislado; sin reintento automático"));
          void testTeniente1Once({dir,env,log,format,connected:()=>!closing&&!disconnected&&socket===sock,send:async(phone,message)=>{
            if(closing||disconnected||socket!==sock)throw Error("Sin conexión");
            const sent=await sock.sendMessage(phone+"@s.whatsapp.net",{text:message,linkPreview:null});
            return Boolean(sent?.key?.id);
          }}).catch(()=>log("PRUEBA TENIENTE1: error aislado; no se repite"));
          if(env.WA_OWNER_DESCRIPTION_TEST==="2026-12-10-01"){
            let recipient="";
            try{const previous=JSON.parse(fs.readFileSync(path.join(dir,"wa-baileys-qr-recovery-1","creds.json"),"utf8"));recipient=jidNormalizedUser(previous?.me?.id||"");}catch{}
            void testOwnerDescriptionsOnce({dir,env,log,format,recipient,connected:()=>!closing&&!disconnected&&socket===sock,send:async(jid,message)=>{
              if(closing||disconnected||socket!==sock)throw Error("Sin conexión");
              const sent=await sock.sendMessage(jid,{text:message,linkPreview:null});
              return Boolean(sent?.key?.id);
            }}).catch(()=>log("PRUEBA DESCRIPCIONES: error aislado"));
          }
          void hospitalPrivateTest(sock,()=>!closing&&!disconnected&&socket===sock).catch(()=>log("Hospital prueba privada: error; sin reintento"));
          // User-authorized two-message test, gated on full local coordinate coverage.
          void (async()=>{
            if(env.WA_OSM_OWNER_TEST!=="20261214-coordinates-02")return;
            let recipient;
            try{const previous=JSON.parse(fs.readFileSync(path.join(dir,"wa-baileys-qr-recovery-1","creds.json"),"utf8"));recipient=jidNormalizedUser(previous?.me?.id||"");}catch{return log("OSM COORD PRIVADO: destino personal no disponible");}
            if(!/^\d+@s\.whatsapp\.net$/.test(recipient))return log("OSM COORD PRIVADO: destino inválido");
            const samples=[["10-4-3 BLANCO ENCALADA / BULNES RX-5, B-9","Talcahuano"],["10-3-9 NOGUEIRA / IGNACIO SERRANO MX-5","Tomé"]];
            const connected=()=>!closing&&!disconnected&&socket===sock&&!signal.aborted;
            const marker=i=>path.join(dir,"wa-osm-coordinates-owner-20261214-02-"+i+".json");
            if(samples.every((_,i)=>fs.existsSync(marker(i))))return;
            log("OSM COORD PRIVADO: dos pruebas pendientes de cobertura completa y coordenadas válidas");
            while(connected()){
              const ready=samples.map(([text,expected])=>{
                const post={text},parsed=parseDispatch(text),inferred=communeResolver.resolve(parsed),point=communeResolver.locate(parsed);
                if(inferred!==expected||point?.comuna!==expected)return null;
                const body=format(post,inferred,point);
                if(!body.includes("query="+encodeURIComponent(point.lat+","+point.lon)))return null;
                return {body,point};
              });
              const control=communeResolver.locate({street:"CALLE FICTICIA ZZZ999",corner:"ESQUINA FICTICIA ZZZ999"});
              if(ready.every(Boolean)&&!control){
                for(let i=0;i<ready.length;i++){
                  if(!connected())return;
                  const {body,point}=ready[i],file=marker(i);
                  try{fs.writeFileSync(file,JSON.stringify({state:"attempted",point}),{flag:"wx",mode:0o600});}catch{continue;}
                  try{
                    const sent=await sock.sendMessage(recipient,{text:"*PRUEBA PRIVADA — SIMULACIÓN "+(i+1)+"/2*\n_No corresponde a una emergencia real. No requiere acción._\n\n"+body+"\n\n_FIN DE LA PRUEBA_",linkPreview:null});
                    const state=sent?.key?.id?"submitted":"unknown";
                    fs.writeFileSync(file,JSON.stringify({state,point}),{mode:0o600});
                    log("OSM COORD PRIVADO: "+(i+1)+"/2; "+point.comuna+"; "+state+"; solo usuario; enlace por coordenadas");
                  }catch{log("OSM COORD PRIVADO: "+(i+1)+"/2; envío incierto; sin reintento");}
                }
                return;
              }
              await new Promise(resolve=>{const timer=setTimeout(resolve,15000);timer.unref();});
            }
          })().catch(()=>log("OSM COORD PRIVADO: error aislado"));

          return;
        }
        await selfTest(sock);
        if(!apiStarted){apiStarted=true;void runApiDry({dir,log,signal:webAbort.signal,matches,format,sendPrivateTest:async message=>{if(closing||disconnected||socket!==sock)throw Error("WhatsApp desconectado");const recipient=jidNormalizedUser(sock.user?.id||"");if(!recipient||!recipient.endsWith("@s.whatsapp.net"))throw Error("Identidad propia no verificable");let preview=null;
const url=message.match(/https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=[^\s]+/u)?.[0];
if(url){try{const info=await getUrlInfo(url,{thumbnailWidth:192,fetchOpts:{timeout:3500}});if(info?.title){preview={...info,"matched-text":url,"canonical-url":url};log("WhatsApp Maps: vista previa obtenida; miniatura "+(preview.jpegThumbnail?"sí":"no"));}else log("WhatsApp Maps: sin metadatos; se conserva enlace");}catch{log("WhatsApp Maps: vista previa no disponible; se conserva enlace");}}
if(closing||disconnected||socket!==sock)throw Error("WhatsApp desconectado");
const sent=await sock.sendMessage(recipient,{text:message,linkPreview:preview});return Boolean(sent?.key?.id);},env}).catch(e=>log("X API: simulación detenida; "+(Number.isInteger(e.status)?"HTTP "+e.status:"revisar configuración o respuesta")+"; sin envíos"));}
      }
      if(update.connection==="close"){
        disconnected=true;verifiedSocket=null;monitor.disconnected();liveController?.abort();clearTimeout(stableTimer);
        const status=update.lastDisconnect?.error?.output?.statusCode;
        log("Conexión cerrada; estado "+(Number.isInteger(status)?status:"desconocido"));
        await saveQueue;
        if(transient.has(status)&&attempt<reconnectDelays.length&&!closing){
          const delay=reconnectDelays[attempt++];
          log("Reconexión automática "+attempt+"/"+reconnectDelays.length+" en "+delay/1000+" segundos; sesión conservada");
          reconnectTimer=setTimeout(()=>{connect().catch(()=>stop(1));},delay);return;
        }
        if(status===DisconnectReason.loggedOut||status===DisconnectReason.badSession||status===DisconnectReason.connectionReplaced)log("Sesión no utilizable o reemplazada; revisar vinculación manualmente, sin borrar archivos");
        else log("Reconexión detenida: motivo no transitorio o límite alcanzado");
        await stop(1);
      }
    }catch(e){if(disconnected||socket!==sock||closing)return;log("Diagnóstico Baileys: "+(e?.name||"Error")+"; no se enviaron mensajes");await stop(1);}
  });
}
const timer=setInterval(resources,30000);
process.on("SIGTERM",()=>void stop(0));
process.on("SIGINT",()=>void stop(0));
log("Inicio diagnóstico Baileys; sesión Chromium anterior no se modifica");
resources();
connect().catch(()=>{log("No se pudo iniciar Baileys");void stop(1);});
