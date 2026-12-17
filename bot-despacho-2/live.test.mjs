import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {runLive,eligible} from "./live.mjs";
import {selectPosts} from "./x-api.mjs";
import {createRequire} from "node:module";
const {matches,format}=createRequire(import.meta.url)("./filter.cjs");
test("ventana temporal no admite históricos ni fechas futuras",()=>{
 const now=Date.now(),p=t=>({created_at:new Date(t).toISOString()});
 assert.equal(eligible(p(now-1000),now-2000,now,120000),true);
 assert.equal(eligible(p(now-3000),now-2000,now,120000),false);
 assert.equal(eligible(p(now-130000),now-200000,now,120000),false);
 assert.equal(eligible(p(now+6000),now-2000,now,120000),false);
});
test("envío al grupo simulado: solo publicación nueva filtrada, sin reenvío",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"live-test-"));
 const file=path.join(dir,"x-live-v1.json"),now=Date.now();
 const groupId="123@g.us",uid="10";
 const env={WA_LIVE_SEND:"true",X_POLL_SECONDS:"2",X_MAX_AGE_SECONDS:"120",X_LIVE_READ_LIMIT:"700"};
 const row=(id,t,text)=>({id,author_id:uid,created_at:new Date(t).toISOString(),text});
 const data=[row("101",now-300000,"10-0 CALLE / ESQUINA B-5"),row("102",now-1000,"10-0 CALLE / ESQUINA B-9"),row("103",now-500,"10-3-9 TALCAHUANO / 1 PONIENTE RX-5, B-9")];
 fs.writeFileSync(file,JSON.stringify({uid,groupId,activated:now-10000,since:null,reads:0,submitted:0,pending:null,halt:null}));
 const ac=new AbortController(),sent=[];
 let calls=0;
 try{
 await runLive({dir,log:()=>{},signal:ac.signal,env,uid,groupId,selectPosts,matches,format,get:async()=>{calls++;if(calls>1){ac.abort();return {data:[]};}return {data};},sendGroup:async(message,p,fresh)=>{assert.ok(fresh());sent.push(p.id);assert.ok(message.startsWith("*RX-5 despachado*"));return true;}});
 const state=JSON.parse(fs.readFileSync(file));
 assert.deepEqual(sent,["103"]);assert.equal(state.since,"103");assert.equal(state.pending,null);assert.equal(state.submitted,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("envío incierto detiene y conserva ID para no duplicar",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"live-test-"));
 const now=Date.now(),uid="10",groupId="123@g.us";
 const file=path.join(dir,"x-live-v1.json");fs.writeFileSync(file,JSON.stringify({uid,groupId,activated:now-10000,since:null,reads:0,submitted:0,pending:null,halt:null}));
 const options={dir,log:()=>{},signal:new AbortController().signal,env:{WA_LIVE_SEND:"true"},uid,groupId,selectPosts,matches,format,get:async()=>({data:[{id:"104",author_id:uid,created_at:new Date(now).toISOString(),text:"10-0 CALLE / ESQUINA B-5"}]}),sendGroup:async()=>{throw Error("incierto");}};
 try{await runLive(options);const s=JSON.parse(fs.readFileSync(file));assert.equal(s.pending,"104");assert.equal(s.halt,"uncertain-send");await runLive({...options,get:async()=>{throw Error("no debe consultar");}});}finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("reactivación única del 401 conserva checkpoint y no reenvía históricos",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"live-resume-"));
 const file=path.join(dir,"x-live-v1.json"),now=Date.now(),uid="10",groupId="123@g.us";
 fs.writeFileSync(file,JSON.stringify({uid,groupId,activated:now-86400000,since:"104",reads:10,submitted:6,pending:null,halt:"http-401"}));
 const ac=new AbortController();
 try{
 await runLive({dir,log:()=>{},signal:ac.signal,env:{WA_LIVE_SEND:"true",X_RESUME_AUTH_INCIDENT:"2026-12-06"},uid,groupId,selectPosts,matches,format,get:async url=>{assert.ok(url.includes("since_id=104"));ac.abort();return {data:[]};},sendGroup:async()=>{throw Error("No debe enviar");}});
 const s=JSON.parse(fs.readFileSync(file));assert.equal(s.halt,null);assert.equal(s.since,"104");assert.equal(s.submitted,6);assert.equal(s.reads,10);
 s.halt="http-401";fs.writeFileSync(file,JSON.stringify(s));
 await runLive({dir,log:()=>{},signal:new AbortController().signal,env:{WA_LIVE_SEND:"true",X_RESUME_AUTH_INCIDENT:"2026-12-06"},uid,groupId,selectPosts,matches,format,get:async()=>{throw Error("No debe reactivar otra vez");},sendGroup:async()=>{throw Error("No debe enviar");}});
 assert.equal(JSON.parse(fs.readFileSync(file)).halt,"http-401");
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("alarmas privadas: cinco destinos, deduplicación, fallo aislado y vigencia",async()=>{
 const {createPrivateAlerts}=await import("./private-alerts.mjs");
 const {isAlarmDispatch}=createRequire(import.meta.url)("./filter.cjs");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"alarm-test-"));
 const roles=["capitan","teniente1","teniente2","teniente3","teniente4"];
 const fake=roles.map((r,i)=>"5690000000"+i);
 const env={WA_ALARM_PRIVATE:"true",WA_ALARM_RECIPIENTS:JSON.stringify(Object.fromEntries(roles.map((r,i)=>[r,fake[i]])))};
 const calls=[],logs=[];
 const options={dir,env,log:s=>logs.push(s),isAlarm:isAlarmDispatch,send:async(phone,message,fresh,preview)=>{
  calls.push({phone,message,preview});assert.ok(fresh());if(phone===fake[1])throw Error("simulado");return true;
 }};
 try{
  const p={id:"501",text:"SEGUNDA ALARMA DE INCENDIO FORESTAL CALLE / ESQUINA B-5, B-9"};
  const notify=createPrivateAlerts(options),preview={title:"simulación"};
  await notify(format(p),p,()=>true,preview);
  assert.equal(calls.length,5);assert.ok(calls.every(x=>x.message.includes("ALARMA DE INCENDIO")&&x.preview===preview));
  await createPrivateAlerts(options)(format(p),p,()=>true);
  assert.equal(calls.length,5);
  await notify("normal",{id:"502",text:"10-0-1 CALLE / ESQUINA B-5"},()=>true);
  await notify("sin filtro",{id:"503",text:"INCENDIO CALLE / ESQUINA B-50"},()=>true);
  await notify("antiguo",{...p,id:"504"},()=>false);
  await notify("apoyo",{id:"505",text:"10-12 A INCENDIO CALLE / ESQUINA B-5"},()=>true);
  assert.equal(calls.length,5);
  assert.ok(logs.some(x=>x.includes("envío incierto")));
  assert.ok(logs.every(x=>fake.every(n=>!x.includes(n))));
  await createPrivateAlerts({...options,env:{WA_ALARM_PRIVATE:"false"}})("apagado",{...p,id:"506"},()=>true);
  await createPrivateAlerts({...options,env:{WA_ALARM_PRIVATE:"true",WA_ALARM_RECIPIENTS:"{}"}})("inválido",{...p,id:"507"},()=>true);
  assert.equal(calls.length,5);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("clasificador privado solo siete alarmas y variantes, con unidades exactas",()=>{
 const {isAlarmDispatch}=createRequire(import.meta.url)("./filter.cjs");
 for(const code of ["INCENDIO","INCENDIO FORESTAL","SEGUNDA ALARMA DE INCENDIO","TERCERA ALARMA DE INCENDIO","CUARTA ALARMA DE INCENDIO","SEGUNDA ALARMA DE INCENDIO FORESTAL","TERCERA ALARMA DE INCENDIO FORESTAL","2DA ALARMA FORESTAL"]){
  assert.equal(isAlarmDispatch(code+" CALLE / ESQUINA RX-5, B-9"),true,code);
  assert.equal(isAlarmDispatch(code+" CALLE / ESQUINA B-50"),false,code);
 }
 assert.equal(isAlarmDispatch("INCENDIO RX-5 / CALLE B-9"),false);
 assert.equal(isAlarmDispatch("INCENDIO RX-5"),true);
 assert.equal(isAlarmDispatch("10-12 A INCENDIO CALLE / ESQUINA B-5"),false);
});

test("grupo y cinco oficiales empiezan en paralelo, sin esperar confirmación del grupo",async()=>{
 const {createPrivateAlerts,sendParallel}=await import("./private-alerts.mjs");
 const {isAlarmDispatch}=createRequire(import.meta.url)("./filter.cjs");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"parallel-alert-test-"));
 const roles=["capitan","teniente1","teniente2","teniente3","teniente4"];
 const env={WA_ALARM_PRIVATE:"true",WA_ALARM_RECIPIENTS:JSON.stringify(Object.fromEntries(roles.map((r,i)=>[r,"5690000000"+i])))};
 const calls=[];let releaseGroup,releasePrivate,privateTask;
 const groupGate=new Promise(resolve=>releaseGroup=resolve),privateGate=new Promise(resolve=>releasePrivate=resolve);
 const post={id:"601",text:"INCENDIO CALLE / ESQUINA B-5"};
 const notify=createPrivateAlerts({dir,env,log:()=>{},isAlarm:isAlarmDispatch,send:async()=>{calls.push("private");await privateGate;return true;}});
 try{
  const group=sendParallel({log:()=>{},sendGroup:async()=>{calls.push("group");await groupGate;return true;},notifyPrivate:()=>privateTask=notify(format(post),post,()=>true)});
  await Promise.resolve();
  assert.deepEqual(calls,["group","private","private","private","private","private"]);
  releaseGroup();assert.equal(await group,true);
  releasePrivate();await privateTask;
  await notify(format(post),post,()=>true);
  assert.equal(calls.length,6);
 }finally{releaseGroup();releasePrivate();await privateTask;fs.rmSync(dir,{recursive:true,force:true});}
});
test("fallos privados no bloquean grupo y fallo del grupo no impide inicio privado",async()=>{
 const {sendParallel}=await import("./private-alerts.mjs");
 const logs=[],calls=[];
 assert.equal(await sendParallel({log:s=>logs.push(s),sendGroup:async()=>true,notifyPrivate:async()=>{throw Error("simulado");}}),true);
 await Promise.resolve();assert.ok(logs.some(s=>s.includes("fallo aislado")));
 await assert.rejects(sendParallel({log:()=>{},sendGroup:async()=>{throw Error("grupo");},notifyPrivate:()=>{calls.push("private");}}),/grupo/);
 assert.deepEqual(calls,["private"]);
});

test("prueba de puesta en servicio solo teniente1, simulación explícita y única",async()=>{
 const {testTeniente1Once}=await import("./private-alerts.mjs");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"teniente-test-"));
 const roles=["capitan","teniente1","teniente2","teniente3","teniente4"];
 const values=Object.fromEntries(roles.map((r,i)=>[r,"5690000000"+i]));
 const calls=[],logs=[];
 const options={dir,env:{WA_ALARM_TEST_ONCE:"2026-12-09-teniente1-01",WA_ALARM_RECIPIENTS:JSON.stringify(values)},log:x=>logs.push(x),format,connected:()=>true,send:async(phone,message)=>{calls.push({phone,message});return true;}};
 try{
  await testTeniente1Once({...options,env:{...options.env,WA_ALARM_TEST_ONCE:"false"}});
  await testTeniente1Once({...options,connected:()=>false});
  assert.equal(calls.length,0);
  await Promise.all([testTeniente1Once(options),testTeniente1Once(options)]);
  await testTeniente1Once(options);
  assert.equal(calls.length,1);assert.equal(calls[0].phone,values.teniente1);
  assert.ok(calls[0].message.startsWith("*PRUEBA PRIVADA — SIMULACIÓN*"));
  assert.ok(calls[0].message.includes("No requiere acción"));
  assert.ok(!calls[0].message.includes("https://"));
  assert.ok(logs.some(x=>x.includes("enviada al socket")));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("dos pruebas de descripción solo al usuario y sin duplicados",async()=>{
 const {testOwnerDescriptionsOnce}=await import("./private-alerts.mjs");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"owner-desc-test-"));
 const calls=[],logs=[],recipient="56900000000@s.whatsapp.net";
 const options={dir,env:{WA_OWNER_DESCRIPTION_TEST:"2026-12-10-01"},log:x=>logs.push(x),format,recipient,connected:()=>true,send:async(jid,message)=>{calls.push({jid,message});return true;}};
 try{
  await testOwnerDescriptionsOnce({...options,env:{}});
  await testOwnerDescriptionsOnce({...options,recipient:"123@g.us"});
  assert.equal(calls.length,0);
  await testOwnerDescriptionsOnce(options);
  await testOwnerDescriptionsOnce(options);
  assert.equal(calls.length,2);
  assert.ok(calls.every(x=>x.jid===recipient&&x.message.startsWith("*PRUEBA PRIVADA — SIMULACIÓN*")&&x.message.includes("No requiere acción")&&!x.message.includes("https://")));
  assert.ok(calls[0].message.includes("*CLAVE* : 10-4-3\n*Descripción*: ACCIDENTE VEHICULAR MAYOR"));
  assert.ok(calls[1].message.includes("*CLAVE* : 10-0-4\n*Descripción*: INCENDIO EN SECTOR DE ALTO RIESGO"));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("comuna cartográfica solo con intersección única y cobertura completa",async()=>{
 const {communes,streetKey,pairKey,findCommune}=await import("./commune-resolver.mjs");
 assert.equal(streetKey("Av. Colón"),"colon");
 const key=pairKey("COLÓN","Los Pinos"),index=Object.fromEntries(Object.keys(communes).map(c=>[c,new Set()]));
 index.Hualpén.add(key);assert.equal(findCommune(index,"Los Pinos","AV COLÓN"),"Hualpén");
 index.Talcahuano.add(key);assert.equal(findCommune(index,"COLON","LOS PINOS"),null);
 index.Talcahuano.clear();delete index.Tomé;assert.equal(findCommune(index,"COLON","LOS PINOS"),null);
 assert.equal(findCommune(index,"COLON",""),null);
});
test("índice OSM requiere nodo compartido dentro de la comuna y no solo calles homónimas",async()=>{
 const {buildPairs,pairKey}=await import("./commune-resolver.mjs");
 const elements=[{type:"relation",id:42,tags:{boundary:"administrative"}}];
 for(let i=1;i<=25;i++)elements.push({type:"node",id:i});
 const add=(id,name,nodes,alt_name)=>elements.push({type:"way",id,nodes,tags:{highway:"residential",name,alt_name}});
 add(1,"Avenida Colón",[1,2]);add(2,"Los Pinos",[2,3]);add(3,"Lejos",[100,101]);add(4,"Otra",[101,102]);
 for(let i=5;i<=11;i++)add(i,"Calle "+i,[i+2,i+3]);
 const pairs=buildPairs(elements,42);
 assert.ok(pairs.includes(pairKey("Colon","Los Pinos")));
 assert.ok(!pairs.includes(pairKey("Lejos","Otra")));
 assert.ok(!pairs.includes(pairKey("Colón","Calle 5")));
 assert.throws(()=>buildPairs(elements,43));
});
test("mensaje enriquecido distingue inferencia y conserva comuna explícita y CB",()=>{
 const p={text:"10-15 COLÓN / LOS PINOS RX-5"};
 const inferred=format(p,"Hualpén");
 assert.ok(inferred.includes("*Comuna*: Hualpén\n"));
 assert.ok(!inferred.includes("(inferida)"));
 assert.ok(!inferred.includes("OpenStreetMap"));
 assert.ok(!inferred.includes("Comuna inferida; verificar ubicación."));
 assert.ok(decodeURIComponent(inferred).includes("COLÓN y LOS PINOS, Hualpén, Chile"));
 assert.ok(format(p).includes("*Comuna*: No informada"));
 assert.ok(format({text:"10-15 COLÓN / LOS PINOS, TALCAHUANO RX-5"},"Hualpén").includes("*Comuna*: Talcahuano"));
 assert.ok(format({text:"10-12 A 10-3 NOGUEIRA / IGNACIO SERRANO - CB TOMÉ MX-5"},"Hualpén").includes("*Comuna*: Tomé"));
});

test("descarga OSM utiliza servidor alternativo ante 502 y respeta 429",async()=>{
 const {downloadPairs,pairKey,endpoints}=await import("./commune-resolver.mjs");
 const elements=[{type:"relation",id:42,tags:{boundary:"administrative"}}];
 for(let i=1;i<=30;i++)elements.push({type:"node",id:i});
 for(let i=1;i<=11;i++)elements.push({type:"way",id:i,nodes:[i,i+1],tags:{highway:"residential",name:"Calle "+i}});
 const calls=[];
 const result=await downloadPairs({id:42,pause:async()=>{},fetcher:async url=>{
   calls.push(url);
   if(calls.length===1)return {ok:false,status:502};
   return {ok:true,text:async()=>JSON.stringify({elements})};
 }});
 assert.equal(calls.length,2);
 assert.ok(calls[0].startsWith(endpoints[0]+"?"));
 assert.ok(calls[1].startsWith(endpoints[1]+"?"));
 assert.ok(result.pairs.includes(pairKey("Calle 1","Calle 2")));
 let throttled=0;
 await assert.rejects(downloadPairs({id:42,pause:async()=>{},fetcher:async()=>{throttled++;return {ok:false,status:429};}}),/HTTP 429/);
 assert.equal(throttled,1);
});
test("descarga OSM rechaza respuesta parcial y no declara cobertura",async()=>{
 const {downloadPairs}=await import("./commune-resolver.mjs");let attempts=0;
 await assert.rejects(downloadPairs({id:42,pause:async()=>{},fetcher:async()=>{attempts++;return {ok:true,text:async()=>JSON.stringify({remark:"timeout",elements:[]})};}}),/Respuesta incompleta/);
 assert.equal(attempts,2);
});

test("errores transitorios no imponen pausa larga; límites del proveedor se respetan",async()=>{
 const {restrictionDelay}=await import("./commune-resolver.mjs");
 assert.equal(restrictionDelay({status:502}),0);
 assert.equal(restrictionDelay({status:504}),0);
 assert.equal(restrictionDelay({status:429}),60000);
 assert.equal(restrictionDelay({status:429,retryAfterMs:180000}),180000);
 assert.equal(restrictionDelay({status:403}),900000);
});
test("descarga recorre pendientes aunque fallen dos comunas y conserva archivos previos",async()=>{
 const {communes,createCommuneResolver}=await import("./commune-resolver.mjs");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"osm-retry-test-"));
 const folder=path.join(dir,"osm-intersections-v1");
 fs.mkdirSync(folder);
 fs.writeFileSync(path.join(folder,communes.Talcahuano+".json"),JSON.stringify({relation:communes.Talcahuano,fetched:Date.now(),pairs:["a|b"],coordsVersion:1,points:[["a|b",-36.7,-73.1]]}));
 const calls=[],logs=[];
 const resolver=createCommuneResolver({dir,env:{WA_OSM_COMMUNE:"true"},log:s=>logs.push(s),pause:async()=>{},fetcher:async url=>{
   const id=Number(/rel\((\d+)\)/.exec(new URL(url).searchParams.get("data"))[1]);
   calls.push(id);
   if(id===communes.Hualpén||id===communes.Concepción)return {ok:false,status:502};
   const elements=[{type:"relation",id,tags:{boundary:"administrative"}}];
   for(let i=1;i<=30;i++)elements.push({type:"node",id:i,lat:-36.7+i/10000,lon:-73.1});
   for(let i=1;i<=11;i++)elements.push({type:"way",id:i,nodes:[i,i+1],tags:{highway:"residential",name:"Calle "+i}});
   return {ok:true,text:async()=>JSON.stringify({elements})};
 }});
 try{
  await resolver.refresh();
  assert.ok(!calls.includes(communes.Talcahuano));
  assert.ok(calls.includes(communes["Santa Juana"]));
  assert.ok(logs.some(s=>s.includes("cobertura 10/12")));
  assert.ok(logs.some(s=>s.includes("pendientes en 60 s")));
  assert.equal(resolver.resolve({street:"a",corner:"b"}),null);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("OpenStreetMap es el único proveedor de comunas y no carga Geoapify",()=>{
 const source=fs.readFileSync(new URL("./baileys.mjs",import.meta.url),"utf8");
 assert.ok(source.includes("communeResolver.start()"));
 assert.ok(!/geoapify/i.test(source));
});

test("coordenadas OSM solo para nodos únicos; no inventa ni promedia cruces repetidos",async()=>{
 const {buildSnapshot,pairKey,findPoint,communes}=await import("./commune-resolver.mjs");
 const elements=[{type:"relation",id:42,tags:{boundary:"administrative"}}];
 for(let i=1;i<=30;i++)elements.push({type:"node",id:i,lat:-36.7+i/10000,lon:-73.1});
 const road=(id,name,nodes)=>elements.push({type:"way",id,nodes,tags:{highway:"residential",name}});
 road(1,"Colon",[1,2,3]);road(2,"Los Pinos",[2,4]);road(3,"Otra",[3,5]);road(4,"Otra",[1,6]);
 for(let i=5;i<=11;i++)road(i,"Calle "+i,[i+4,i+5]);
 const snap=buildSnapshot(elements,42,true),key=pairKey("Colón","Los Pinos");
 const index=Object.fromEntries(Object.keys(communes).map(c=>[c,new Set()])),points=Object.fromEntries(Object.keys(communes).map(c=>[c,new Map()]));
 index.Hualpén=new Set(snap.pairs);points.Hualpén=new Map(snap.points.map(([k,lat,lon])=>[k,[lat,lon]]));
 const p=findPoint(index,points,{street:"Colón",corner:"Los Pinos"});assert.deepEqual(p,{comuna:"Hualpén",lat:-36.7+2/10000,lon:-73.1});
 assert.ok(index.Hualpén.has(pairKey("Colon","Otra")));
 assert.equal(findPoint(index,points,{street:"Colon",corner:"Otra"}),null);
 index.Talcahuano.add(key);
 assert.equal(findPoint(index,points,{street:"Colon",corner:"Los Pinos"}),null);
 assert.deepEqual(findPoint(index,points,{street:"Colon",corner:"Los Pinos",comuna:"Hualpén"}),p);
 assert.equal(findPoint(index,points,{street:"Colon",corner:"Los Pinos",comuna:"Hualpén",comunaFuente:"CB"}),null);
 assert.equal(findPoint(index,null,{street:"Colon",corner:"Los Pinos"}),null);
 assert.throws(()=>buildSnapshot(elements.map(e=>e.type==="node"?{...e,lat:undefined}:e),42,true));
});
test("Google Maps recibe coordenadas solo si corresponden a comuna y cruce",()=>{
 const post={text:"10-15 COLÓN / LOS PINOS RX-5"},point={comuna:"Hualpén",lat:-36.7,lon:-73.1};
 const pin=format(post,"Hualpén",point);
 assert.ok(pin.includes("query=-36.7%2C-73.1"));assert.ok(pin.includes("*Comuna*: Hualpén"));
 assert.ok(!pin.includes("OpenStreetMap"));
 assert.ok(decodeURIComponent(format(post,"Hualpén",{...point,comuna:"Talcahuano"})).includes("COLÓN y LOS PINOS, Hualpén, Chile"));
 assert.ok(!format(post,"Hualpén",{...point,lat:100}).includes("query=100"));
 assert.ok(!format({text:"10-15 COLÓN / LOS PINOS, TALCAHUANO RX-5"},"Hualpén",point).includes("query=-36.7"));
});


test("ruta privada exclusiva no detiene el grupo y conserva checkpoint",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"fourth-route-"));
 const now=Date.now(),uid="10",groupId="123@g.us",file=path.join(dir,"x-live-v1.json");
 fs.writeFileSync(file,JSON.stringify({uid,groupId,activated:now-10000,since:null,reads:0,submitted:0,pending:null,halt:null}));
 const ac=new AbortController(),calls=[];
 try{
  await runLive({dir,log:()=>{},signal:ac.signal,env:{WA_LIVE_SEND:"true"},uid,groupId,
   selectPosts:rows=>rows,matches:()=>true,format:p=>p.text,
   get:async()=>({data:["101","102","103"].map(id=>({id,created_at:new Date(now).toISOString(),text:id}))}),
   onPoll:()=>ac.abort(),
   sendGroup:async(m,p)=>{calls.push(p.id);return p.id==="101"?{privateOnly:true,submitted:false}:p.id==="102"?{privateOnly:true,submitted:true}:true;}});
  const s=JSON.parse(fs.readFileSync(file));
  assert.deepEqual(calls,["101","102","103"]);assert.equal(s.halt,null);assert.equal(s.pending,null);assert.equal(s.since,"103");assert.equal(s.submitted,2);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test("recuperación 16 dic requiere autorización nueva y conserva bloqueo de envíos inciertos",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"live-resume-new-"));
 const file=path.join(dir,"x-live-v1.json"),uid="10",groupId="123@g.us";
 const original={uid,groupId,activated:Date.now()-10000,since:"104",reads:53,submitted:23,pending:null,halt:"http-401",authResumeIncident:"2026-12-06"};
 const env={WA_LIVE_SEND:"true",X_RESUME_AUTH_INCIDENT:"2026-12-16"};
 const ac=new AbortController();let reads=0;
 const options={dir,log:()=>{},signal:ac.signal,env,uid,groupId,selectPosts,matches,format,get:async url=>{reads++;assert.ok(url.includes("since_id=104"));return {data:[]};},onPoll:()=>ac.abort(),sendGroup:async()=>{throw Error("No debe enviar");}};
 try{
  fs.writeFileSync(file,JSON.stringify(original));await runLive(options);assert.equal(reads,0);
  await runLive({...options,authRecoveryIncident:"2026-12-16"});
  const s=JSON.parse(fs.readFileSync(file));assert.equal(s.halt,null);assert.equal(s.since,"104");assert.equal(s.reads,53);assert.equal(s.submitted,23);assert.equal(reads,1);
  fs.writeFileSync(file,JSON.stringify({...s,halt:"http-401"}));await runLive({...options,signal:new AbortController().signal,authRecoveryIncident:"2026-12-16"});assert.equal(reads,1);
  fs.writeFileSync(file,JSON.stringify({...original,pending:"105",halt:"uncertain-send"}));await runLive({...options,signal:new AbortController().signal,authRecoveryIncident:"2026-12-16"});assert.equal(reads,1);assert.equal(JSON.parse(fs.readFileSync(file)).pending,"105");
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
