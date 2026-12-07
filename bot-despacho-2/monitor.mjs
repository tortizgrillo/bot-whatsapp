import fs from "node:fs";
import path from "node:path";
export function healthState({ready,lastPoll,started,reason,now,threshold=180000}){
 if(reason)return "fallo";
 if(!ready)return now-started>=threshold?"whatsapp":"inicio";
 if(!lastPoll)return now-started>=threshold?"sin-lectura":"inicio";
 return now-lastPoll>=threshold?"sin-lectura":"saludable";
}
export function createMonitor({dir,log,sendPrivate,enabled=true}){
 const file=path.join(dir,"supervision-v1.json");
 let ready=false,lastPoll=0,started=Date.now(),reason="",busy=false,previousLog="",lastLog=0,closed=false;
 let saved={state:"nuevo"};
 try{if(fs.existsSync(file))saved=JSON.parse(fs.readFileSync(file,"utf8"));}catch{log("SUPERVISION: historial no disponible");}
 function persist(state){const next={state,at:new Date().toISOString()};fs.writeFileSync(file+".tmp",JSON.stringify(next),{mode:0o600});fs.renameSync(file+".tmp",file);saved=next;}
 async function check(){
   if(!enabled||closed||busy)return;
   const now=Date.now(),state=healthState({ready,lastPoll,started,reason,now});
   if(previousLog!==state||now-lastLog>=60000){
     log("SUPERVISION: "+state+"; "+(lastPoll?"última lectura correcta hace "+Math.floor((now-lastPoll)/1000)+" s":"sin lectura confirmada")+(reason?"; "+reason:""));
     previousLog=state;lastLog=now;
   }
   if(state==="inicio"||!ready||saved.state===state)return;
   const recovery=state==="saludable"&&saved.state!=="nuevo";
   const text=state==="saludable"
    ?recovery?"✅ BOT Despacho 2.0 — SERVICIO RESTABLECIDO\nLectura de X y conexión con WhatsApp verificadas.":"✅ BOT Despacho 2.0 — SUPERVISIÓN ACTIVA\nLectura de X y conexión con WhatsApp verificadas."
    :"⚠️ BOT Despacho 2.0 — ALERTA TÉCNICA\n"+(reason||"Sin lectura exitosa de X durante al menos 3 minutos.")+"\nRevisa Railway. Utiliza los canales oficiales de alarma.";
   busy=true;
   try{
     // Persist the attempt first: do not repeat ambiguous WhatsApp deliveries.
     persist(state);
     const ok=await sendPrivate(text);
     log("SUPERVISION: aviso privado "+(ok?"enviado al socket; entrega no confirmada":"sin confirmación")+"; nunca al grupo");
   }catch{log("SUPERVISION: aviso privado no confirmado; canal externo de respaldo");}
   finally{busy=false;}
 }
 const timer=setInterval(()=>void check(),15000);timer.unref();
 return {
   connected(){ready=true;started=Date.now();lastPoll=0;reason="";},
   disconnected(){ready=false;started=Date.now();lastPoll=0;reason="";log("SUPERVISION: WhatsApp desconectado");},
   poll(){if(ready){lastPoll=Date.now();reason="";}},
   failed(message){reason=message||"Lector detenido";void check();},
   stop(){closed=true;clearInterval(timer);}
 };
}
