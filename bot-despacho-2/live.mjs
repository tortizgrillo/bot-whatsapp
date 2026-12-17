import fs from "node:fs";
import path from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
const validId=x=>typeof x==="string"&&/^\d{1,25}$/.test(x);
function save(file,state){fs.writeFileSync(file+".tmp",JSON.stringify(state),{mode:0o600});fs.renameSync(file+".tmp",file);}
export function eligible(post,activated,now,maxAgeMs){
 const t=Date.parse(post.created_at);
 return Number.isFinite(t)&&t>=activated&&t<=now+5000&&now-t<=maxAgeMs;
}
export async function runLive({dir,log,signal,env,get,uid,selectPosts,matches,format,sendGroup,groupId,onPoll=()=>{},authRecoveryIncident}){
 if(env.WA_LIVE_SEND!=="true"||typeof sendGroup!=="function"||typeof groupId!=="string"||!groupId.endsWith("@g.us"))throw Error("Destino operativo no autorizado");
 const interval=Number(env.X_POLL_SECONDS||2)*1000;
 const maxAge=Number(env.X_MAX_AGE_SECONDS||120)*1000;
 const readLimit=Number(env.X_LIVE_READ_LIMIT||700);
 if(!Number.isFinite(interval)||interval<2000||!Number.isFinite(maxAge)||maxAge<10000||maxAge>600000||!Number.isSafeInteger(readLimit)||readLimit<5)throw Error("Configuración operativa inválida");
 const file=path.join(dir,"x-live-v1.json");
 let s=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):null;
 if(!s){s={uid,groupId,activated:Date.now(),since:null,reads:0,submitted:0,pending:null,halt:null};save(file,s);}
 if(s.uid!==uid||s.groupId!==groupId||!Number.isFinite(s.activated)||!Number.isSafeInteger(s.reads)||s.reads<0||(s.since&&!validId(s.since)))throw Error("Estado operativo inválido o grupo cambió");
 const incident=env.X_RESUME_AUTH_INCIDENT;
 if(!s.pending&&s.halt==="http-401"&&s.authResumeIncident!==incident&&(incident==="2026-12-06"||(incident==="2026-12-16"&&authRecoveryIncident===incident))){
   s.halt=null;s.authResumeIncident=incident;save(file,s);log("BOT LIVE: autorización de X verificada; reactivación única del incidente 401, historial conservado");
 }
 if(s.pending||s.halt){log("BOT LIVE: detenido por incidencia persistente; revisar antes de reactivar");return;}
 log("BOT LIVE: operativo; destino exacto verificado; intervalo objetivo "+interval/1000+" s; sin histórico; lecturas acumuladas "+s.reads+"/"+readLimit);
 let errors=0,ticks=0;
 while(!signal.aborted){
   const start=Date.now();
   try{
     if(s.reads+5>readLimit){s.halt="read-limit";save(file,s);log("BOT LIVE: límite local de lecturas alcanzado; envío y consultas detenidos");return;}
     const q=new URLSearchParams({max_results:"5","tweet.fields":"author_id,created_at,note_tweet",exclude:"retweets"});
     if(s.since)q.set("since_id",s.since);else q.set("start_time",new Date(s.activated-10000).toISOString().replace(/\.\d{3}Z$/,"Z"));
     const rows=[];let next=null,pages=0;
     do{
       if(signal.aborted)return;
       if(++pages>20||s.reads+5>readLimit){s.halt="backlog-or-limit";save(file,s);log("BOT LIVE: límite o atraso; revisión requerida; sin envío parcial");return;}
       if(next)q.set("pagination_token",next);
       const r=await get("https://api.x.com/2/users/"+uid+"/tweets?"+q);
       if(!Array.isArray(r.data||[]))throw Error("Respuesta no válida");
       s.reads+=(r.data||[]).length;save(file,s);
       rows.push(...(r.data||[]));next=r.meta?.next_token||null;
     }while(next);
     const posts=selectPosts(rows,uid,s.since);
     for(const p of posts){
       if(signal.aborted)return;
       if(!eligible(p,s.activated,Date.now(),maxAge)||!matches(p.text)){
         if(matches(p.text))log("BOT LIVE: despacho antiguo omitido ID "+p.id);
         s.since=p.id;save(file,s);continue;
       }
       const message=format(p);
       const fresh=()=>!signal.aborted&&eligible(p,s.activated,Date.now(),maxAge);
       s.pending=p.id;save(file,s);
       try{
         const sent=await sendGroup(message,p,fresh);
         if(sent?.privateOnly===true){
           if(sent.submitted)s.submitted++;
           s.since=p.id;s.pending=null;save(file,s);
           log("BOT LIVE: ruta privada exclusiva; "+(sent.submitted?"envío al socket":"sin confirmación de envío privado")+"; ID "+p.id);
           continue;
         }
         if(!sent)throw Error("Envío no confirmado");
         s.submitted++;s.since=p.id;s.pending=null;save(file,s);
         log("BOT LIVE: mensaje enviado al socket; entrega no confirmada; ID "+p.id);
       }catch{
         s.halt="uncertain-send";save(file,s);log("BOT LIVE: envío incierto ID "+p.id+"; detenido para evitar duplicados");return;
       }
     }
     onPoll();
     errors=0;ticks++;
     if(ticks%30===0)log("BOT LIVE: activo; lecturas "+s.reads+"/"+readLimit+"; envíos al socket "+s.submitted);
   }catch(e){
     if(signal.aborted)return;
     if(e.status===402||e.status===401||e.status===403){s.halt="http-"+e.status;save(file,s);log("BOT LIVE: HTTP "+e.status+"; detenido; revisar saldo o autorización");return;}
     if(e.status===429){const delay=Math.max(60000,(e.reset*1000-Date.now())||60000);log("BOT LIVE: límite API; pausa "+Math.ceil(delay/1000)+" s");await sleep(delay,undefined,{signal}).catch(()=>{});continue;}
     if(++errors>=5){s.halt="repeated-error";save(file,s);log("BOT LIVE: errores repetidos; detenido");return;}
     log("BOT LIVE: error de lectura; reintento acotado "+errors+"/5");await sleep(15000*errors,undefined,{signal}).catch(()=>{});continue;
   }
   await sleep(Math.max(0,interval-(Date.now()-start)),undefined,{signal}).catch(()=>{});
 }
}
