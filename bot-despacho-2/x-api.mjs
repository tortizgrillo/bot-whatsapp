import fs from "node:fs";
import {runLive} from "./live.mjs";
import path from "node:path";
import http from "node:http";
import {randomBytes,createHash,timingSafeEqual} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
const API="https://api.x.com";
const validId=x=>typeof x==="string"&&/^\d{1,25}$/.test(x);
function write(file,obj){fs.writeFileSync(file+".tmp",JSON.stringify(obj),{mode:0o600});fs.renameSync(file+".tmp",file);}
function read(file){return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):null;}
const tokenFile=dir=>path.join(dir,"x-oauth-v1.json");
function safeEqual(a,b){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);}
function oauthConfig(env){
 const domain=env.RAILWAY_PUBLIC_DOMAIN;
 if(!domain||!/^[a-z0-9.-]+$/i.test(domain)||!env.X_CLIENT_ID||!env.X_CLIENT_SECRET)throw Error("Configuración OAuth incompleta");
 return {id:env.X_CLIENT_ID,secret:env.X_CLIENT_SECRET,redirect:"https://"+domain+"/x/callback"};
}
async function exchange(cfg,params,fetcher=fetch){
 const resp=await fetcher(API+"/2/oauth2/token",{method:"POST",redirect:"error",headers:{"Authorization":"Basic "+Buffer.from(cfg.id+":"+cfg.secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(params),signal:AbortSignal.timeout(20000)});
 if(!resp.ok){const e=Error("OAuth HTTP "+resp.status);e.status=resp.status;throw e;}
 const t=await resp.json();
 if(!t.access_token||!t.refresh_token||!Number.isFinite(Number(t.expires_in)))throw Error("Token incompleto");
 return {access:t.access_token,refresh:t.refresh_token,expires:Date.now()+Number(t.expires_in)*1000};
}
const recoveryId="2026-12-16";
function canRecover(dir,env){
 if(env.X_RESUME_AUTH_INCIDENT!==recoveryId)return false;
 const s=read(path.join(dir,"x-live-v1.json")),t=read(tokenFile(dir));
 return Boolean(s&&t&&s.halt==="http-401"&&!s.pending&&s.authResumeIncident!==recoveryId&&t.recoveryIncident!==recoveryId&&validId(s.uid));
}
export function startOAuth({dir,log,env=process.env,fetcher=fetch}){
 if(env.X_OAUTH_SETUP!=="true")return null;
 let cfg;
 try{cfg=oauthConfig(env);if(!env.X_SETUP_PASSWORD||env.X_SETUP_PASSWORD.length<16)throw Error("Falta clave privada de configuración");}
 catch{log("X OAuth: faltan variables privadas; servidor de vinculación desactivado");return null;}
 let pending=null,busy=false;
 const server=http.createServer(async(req,res)=>{
   res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Content-Security-Policy","default-src 'none'; frame-ancestors 'none'");
   const reply=(status,msg)=>{res.writeHead(status,{"Content-Type":"text/plain; charset=utf-8"});res.end(msg);};
   try{
     const u=new URL(req.url,"https://"+env.RAILWAY_PUBLIC_DOMAIN);
     if(req.method!=="GET")return reply(405,"Método no permitido");
     if(u.pathname==="/x/connect"){
       const expected="Basic "+Buffer.from("admin:"+env.X_SETUP_PASSWORD).toString("base64");
       if(!safeEqual(req.headers.authorization||"",expected)){res.setHeader("WWW-Authenticate",'Basic realm="BOT Despacho X"');return reply(401,"Acceso privado");}
       if(busy)return reply(409,"Autorización en curso");
       const recovering=fs.existsSync(tokenFile(dir));
       if(recovering&&!canRecover(dir,env))return reply(409,"Ya hay una sesión X guardada. No se reemplaza automáticamente.");
       const verifier=randomBytes(48).toString("base64url"),state=randomBytes(32).toString("base64url");
       pending={verifier,state,expires:Date.now()+600000,recovering};
       const q=new URLSearchParams({response_type:"code",client_id:cfg.id,redirect_uri:cfg.redirect,scope:"tweet.read users.read offline.access",state,code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"});
       res.writeHead(302,{Location:"https://x.com/i/oauth2/authorize?"+q});return res.end();
     }
     if(u.pathname!=="/x/callback")return reply(404,"No disponible");
     if(busy||!pending||Date.now()>pending.expires||!safeEqual(u.searchParams.get("state")||"",pending.state))return reply(400,"Autorización inválida o vencida");
     const p=pending;pending=null;
     if(!u.searchParams.get("code"))return reply(400,"No se concedió autorización");
     busy=true;
     try{
       if(p.recovering?!canRecover(dir,env):fs.existsSync(tokenFile(dir)))return reply(409,"El estado cambió; inicia una nueva autorización.");
       const t=await exchange(cfg,{grant_type:"authorization_code",code:u.searchParams.get("code"),redirect_uri:cfg.redirect,code_verifier:p.verifier},fetcher);
       if(p.recovering){
         const identity=await fetcher(API+"/2/users/me",{headers:{Authorization:"Bearer "+t.access},redirect:"error",signal:AbortSignal.timeout(15000)});
         if(!identity.ok)return reply(502,"No se pudo verificar la cuenta X; sesión anterior conservada.");
         const me=(await identity.json()).data,s=read(path.join(dir,"x-live-v1.json"));
         if(me?.username?.toLowerCase()!=="central_cbt"||me.id!==s?.uid||!canRecover(dir,env))return reply(409,"Cuenta X distinta o estado modificado; sesión anterior conservada.");
         t.recoveryIncident=recoveryId;
       }
       write(tokenFile(dir),t);log(p.recovering?"X OAuth: nueva autorización verificada; recuperación pendiente de arranque":"X OAuth: sesión guardada; lectura aún no validada");
       return reply(200,"Autorización guardada. No se han leído publicaciones ni enviado despachos. Puedes cerrar esta pestaña.");
     }
     finally{busy=false;}
   }catch{log("X OAuth: error de autorización; detalles privados omitidos");return reply(502,"No se pudo completar la autorización. Revisa configuración y vuelve a conectar.");}
 });
 server.requestTimeout=30000;server.headersTimeout=10000;
 server.on("error",()=>log("X OAuth: servidor de vinculación no disponible"));
 server.listen(Number(env.PORT||3000),"0.0.0.0",()=>log("X OAuth: vinculación privada disponible"));
 return server;
}
export function selectPosts(rows,userId,since){
 if(!Array.isArray(rows)||!validId(userId))throw Error("Respuesta X inválida");
 const map=new Map();
 for(const p of rows){
   if(!validId(p.id)||p.author_id!==userId||typeof p.text!=="string"||!Number.isFinite(Date.parse(p.created_at)))throw Error("Publicación X inválida");
   const text=p.note_tweet?.text||p.text;
   if(typeof text!=="string"||!text.trim()||/\u2026$/.test(text))throw Error("Publicación incompleta");
   if(!since||BigInt(p.id)>BigInt(since))map.set(p.id,{id:p.id,text,created_at:p.created_at});
 }
 return [...map.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1);
}
export async function runApiDry({dir,log,signal,matches,format,sendPrivateTest,sendGroup,groupId,onPoll,env=process.env,fetcher=fetch}){
 const live=env.X_API_MODE==="live";
 const historical=env.X_API_MODE==="historical-self-test";
 const probe=env.X_API_MODE==="probe-once";
 const trial=env.X_API_MODE==="trial";
 if(!live&&!historical&&!probe&&!trial&&env.X_API_MODE!=="dry-run"){log("X API: lectura desactivada");return;}
 const cfg=oauthConfig(env),file=tokenFile(dir),checkpoint=path.join(dir,"x-api-checkpoint-v1.json");
 if(!fs.existsSync(file)){log("X API: falta autorización OAuth");return;}
 const seconds=Number(env.X_POLL_SECONDS||2);
 if(!Number.isFinite(seconds)||seconds<2)throw Error("Intervalo inválido");
 async function get(url){
   let t=read(file);
   let renewed=false;
   const refresh=async()=>{
     if(signal.aborted)throw Error("Lectura interrumpida");
     try{const previousIncident=t.recoveryIncident;t=await exchange(cfg,{grant_type:"refresh_token",refresh_token:t.refresh},fetcher);if(previousIncident)t.recoveryIncident=previousIncident;write(file,t);renewed=true;log("X OAuth: renovación de acceso correcta");}
     catch(e){log("X OAuth: renovación fallida; "+(Number.isInteger(e.status)?"HTTP "+e.status:"error de conexión"));if(e.status===400)e.status=401;throw e;}
   };
   const request=()=>fetcher(url,{headers:{Authorization:"Bearer "+t.access},redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
   if(Date.now()+120000>=t.expires)await refresh();
   let r=await request();
   if(r.status===401&&!renewed&&!signal.aborted){
     log("X OAuth: HTTP 401; intentando una renovación y una sola repetición");
     await refresh();
     r=await request();
   }
   if(!r.ok){const e=Error("X API HTTP "+r.status);e.status=r.status;e.reset=Number(r.headers.get("x-rate-limit-reset"));throw e;}
   const j=await r.json();if(j.errors?.length)throw Error("Respuesta X parcial");return j;
 }
 if(historical){
   const testId=env.X_HISTORICAL_TEST_ID||"v1";
   if(!/^[a-z0-9-]{1,32}$/.test(testId))throw Error("Identificador de prueba inválido");
   const marker=path.join(dir,"x-historical-self-test-"+testId+".json");
   if(typeof sendPrivateTest!=="function")throw Error("Destino privado no disponible");
   try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}catch(e){if(e.code==="EEXIST"){log("X prueba histórica: ya registrada; no se repite");return;}throw e;}
   try{
     const me=await get(API+"/2/users/me");
     if(me.data?.username?.toLowerCase()!=="central_cbt"||!validId(me.data.id))throw Error("Cuenta incorrecta");
     const cutoff=Date.now()-600000;
     const q=new URLSearchParams({max_results:"10","tweet.fields":"author_id,created_at,note_tweet",exclude:"retweets",end_time:new Date(cutoff).toISOString()});
     const prior=["v2","v3","v4"].includes(testId)?read(path.join(dir,"x-historical-self-test-v1.json")):null;
     if(["v2","v3","v4"].includes(testId)&&!validId(prior?.id))throw Error("No se encontró ID de la prueba original");
     const result=prior?await get(API+"/2/tweets/"+prior.id+"?"+new URLSearchParams({"tweet.fields":"author_id,created_at,note_tweet"})):await get(API+"/2/users/"+me.data.id+"/tweets?"+q);
     const posts=selectPosts(prior?[result.data]:result.data||[],me.data.id,null);
     const selected=posts.filter(p=>Date.parse(p.created_at)<cutoff&&matches(p.text)).at(-1);
     if(!selected){write(marker,{state:"no-match",read:posts.length});log("X prueba histórica: no hubo coincidencias en las publicaciones leídas; sin envío");return;}
     const date=new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",dateStyle:"short",timeStyle:"short"}).format(new Date(selected.created_at));
     const message=[format(selected),"","_Prueba histórica ("+date+" Chile). No corresponde a una emergencia vigente._"].join("\n");
     write(marker,{state:"sending",id:selected.id,read:posts.length});
     const ok=await sendPrivateTest(message);
     write(marker,{state:ok?"submitted":"unknown",id:selected.id,read:posts.length});
     log("X prueba histórica: "+(ok?"mensaje privado enviado al socket; entrega por confirmar":"envío sin confirmación")+"; ID "+selected.id+"; ningún mensaje al grupo");
   }catch(e){write(marker,{state:"failed",http:e.status||null});log("X prueba histórica: detenida; "+(Number.isInteger(e.status)?"HTTP "+e.status:"error de lectura o envío")+"; sin reintento");}
   return;
 }
 if(probe){
   const attemptId=env.X_API_PROBE_ID||"v1";
   if(!/^[a-z0-9-]{1,32}$/.test(attemptId))throw Error("Identificador de prueba inválido");
   const marker=path.join(dir,"x-api-probe-"+attemptId+".json");
   try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}catch(e){if(e.code==="EEXIST"){log("X API: prueba única ya registrada");return;}throw e;}
   try{
     const me=await get(API+"/2/users/me");
     if(me.data?.username?.toLowerCase()!=="central_cbt"||!validId(me.data.id))throw Error("Cuenta incorrecta");
     log("X API: identidad Central_CBT verificada");
     const q=new URLSearchParams({max_results:"5","tweet.fields":"author_id,created_at,note_tweet",exclude:"retweets"});
     const result=await get(API+"/2/users/"+me.data.id+"/tweets?"+q);
     const posts=selectPosts(result.data||[],me.data.id,null);
     const count=posts.filter(p=>matches(p.text)).length;
     for(const p of posts.filter(p=>matches(p.text)))format(p);
     write(marker,{state:"success",count:posts.length,matches:count});
     log("X API: prueba única correcta; publicaciones "+posts.length+"; coincidencias "+count+"; sin envíos ni lectura continua");
   }catch(e){write(marker,{state:"failed",http:e.status||null});log("X API: prueba única detenida; "+(Number.isInteger(e.status)?"HTTP "+e.status:"identidad o respuesta no válida")+"; sin reintento");}
   return;
 }
 if(trial){
   const marker=path.join(dir,"x-api-trial-v1.json");
   const started=Date.now(),end=started+600000;
   let since=null,reads=0,queries=0,hits=0;
   try{fs.writeFileSync(marker,JSON.stringify({state:"started",started,reads,queries,hits}),{flag:"wx",mode:0o600});}catch(e){if(e.code==="EEXIST"){log("X API: simulación limitada ya registrada");return;}throw e;}
   try{
     const me=await get(API+"/2/users/me");
     if(me.data?.username?.toLowerCase()!=="central_cbt"||!validId(me.data.id))throw Error("Cuenta incorrecta");
     log("X API: simulación de 10 minutos iniciada; intervalo objetivo "+seconds+" s; sin historial ni envíos");
     while(!signal.aborted&&Date.now()<end&&reads<=45&&queries<300){
       const tick=Date.now();
       const q=new URLSearchParams({max_results:"5","tweet.fields":"author_id,created_at,note_tweet",exclude:"retweets"});
       if(since)q.set("since_id",since);else q.set("start_time",new Date(started).toISOString());
       queries++;
       const r=await get(API+"/2/users/"+me.data.id+"/tweets?"+q);
       reads+=(r.data||[]).length;
       if(r.meta?.next_token)throw Error("Atraso requiere revisión");
       const posts=selectPosts(r.data||[],me.data.id,since);
       for(const p of posts){if(Date.parse(p.created_at)>=started&&matches(p.text)){format(p);hits++;log("X API: nueva coincidencia simulada ID "+p.id+"; sin envío");}since=p.id;}
       write(marker,{state:"running",started,reads,queries,hits});
       if(queries%30===0)log("X API: simulación consultas "+queries+"; publicaciones "+reads+"; coincidencias "+hits);
       if(!signal.aborted&&Date.now()<end)await sleep(Math.max(0,seconds*1000-(Date.now()-tick)),undefined,{signal});
     }
     write(marker,{state:"finished",started,reads,queries,hits});
     log("X API: simulación finalizada; consultas "+queries+"; publicaciones "+reads+"; coincidencias "+hits+"; ningún envío");
   }catch(e){write(marker,{state:"stopped",started,reads,queries,hits,http:e.status||null});log("X API: simulación limitada detenida; "+(Number.isInteger(e.status)?"HTTP "+e.status:"interrupción o respuesta no válida")+"; sin reintento ni envío");}
   return;
 }
 const me=await get(API+"/2/users/me");
 if(me.data?.username?.toLowerCase()!=="central_cbt"||!validId(me.data.id))throw Error("Cuenta X distinta de Central_CBT");
 const uid=me.data.id;
 if(live)return runLive({dir,log,signal,env,get,uid,selectPosts,matches,format,sendGroup,groupId,onPoll,authRecoveryIncident:read(file)?.recoveryIncident});
 let state=read(checkpoint);
 if(state&&state.uid!==uid)throw Error("Identidad X cambió");
 if(state?.since&&!validId(state.since))throw Error("Checkpoint inválido");
 log("X API: identidad Central_CBT confirmada; simulación sin envíos");
 while(!signal.aborted){
   const start=Date.now();
   try{
     const q=new URLSearchParams({max_results:state?"100":"5","tweet.fields":"author_id,created_at,note_tweet",exclude:"retweets"});
     if(state?.since)q.set("since_id",state.since);else if(state?.start)q.set("start_time",state.start);
     const started=new Date().toISOString();
     let page=0,next,rows=[];
     do{
       if(++page>5)throw Error("Demasiadas páginas; revisión manual");
       if(next)q.set("pagination_token",next);
       const r=await get(API+"/2/users/"+uid+"/tweets?"+q);
       rows.push(...(r.data||[]));next=state?r.meta?.next_token:null;
     }while(next);
     const posts=selectPosts(rows,uid,state?.since);
     if(!state){state={uid,since:posts.at(-1)?.id||null,start:started};log("X API: punto de partida registrado; sin historial");}
     else for(const p of posts){if(matches(p.text)){format(p);log("X API: coincidencia simulada ID "+p.id+"; sin envío");}state.since=p.id;}
     write(checkpoint,state);
   }catch(e){
     if(signal.aborted)return;
     if(e.status===429){const delay=Math.max(60000,Math.min(900000,(e.reset*1000-Date.now())||60000));log("X API: límite temporal; pausa de "+Math.ceil(delay/1000)+" segundos");await sleep(delay,undefined,{signal});continue;}
     throw e;
   }
   await sleep(Math.max(0,seconds*1000-(Date.now()-start)),undefined,{signal});
 }
}
