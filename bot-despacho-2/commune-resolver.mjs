import fs from "node:fs";
import path from "node:path";
import {normalizedIndex,resolveHybrid,confirmedCommune} from "./geolocation-local.mjs";
import {setTimeout as sleep} from "node:timers/promises";
// OSM administrative relations, province of Concepción, Biobío, Chile.
// https://wiki.openstreetmap.org/wiki/ES:Chile/Divisi%C3%B3n_pol%C3%ADtico_administrativa
// Data © OpenStreetMap contributors, ODbL: https://www.openstreetmap.org/copyright
export const communes=Object.freeze({"Talcahuano":1614638,"Hualpén":1614641,"Concepción":1620105,"Penco":1614637,"Tomé":1558890,"San Pedro de la Paz":1622326,"Chiguayante":1622086,"Coronel":1622313,"Lota":1654885,"Hualqui":1620107,"Florida":1622109,"Santa Juana":1622274});
export function streetKey(value){
 return typeof value==="string"?value.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/^(?:avenida|av|calle|pasaje|pje|psje)\s+/u,"").replace(/\s+/g," "):"";
}
export function pairKey(a,b){const x=streetKey(a),y=streetKey(b);return x&&y&&x!==y?[x,y].sort().join("|"):null;}
const validCoordinate=(lat,lon)=>Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=-38&&lat<=-35&&lon>=-74&&lon<=-71;
export function buildSnapshot(elements,relationId,coordinates=false){
 if(!Array.isArray(elements)||!elements.some(e=>e.type==="relation"&&e.id===relationId&&e.tags?.boundary==="administrative"))throw Error("Límite ausente");
 const nodes=new Map(elements.filter(e=>e.type==="node").map(e=>[e.id,e]));
 const inside=new Set(nodes.keys());
 if(coordinates&&[...nodes.values()].some(n=>!validCoordinate(n.lat,n.lon)))throw Error("Coordenadas incompletas o fuera de región");
 const roads=elements.filter(e=>e.type==="way"&&Array.isArray(e.nodes)&&e.tags?.highway&&e.tags?.name);
 if(inside.size<20||roads.length<10)throw Error("Cobertura insuficiente");
 const atNode=new Map();
 for(const way of roads){
  const names=new Set([way.tags.name,way.tags.alt_name,way.tags.official_name,way.tags.short_name].filter(Boolean).flatMap(x=>String(x).split(";")).map(streetKey).filter(Boolean));
  for(const id of way.nodes){
   if(!inside.has(id))continue;
   if(!atNode.has(id))atNode.set(id,new Map());
   atNode.get(id).set(way.id,names);
  }
 }
 const pairs=new Set(),unique=new Map();
 for(const [nodeId,ways] of atNode){
  if(ways.size<2)continue;
  const rows=[...ways.values()];
  for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++)for(const a of rows[i])for(const b of rows[j]){
   const k=pairKey(a,b);if(k){pairs.add(k);if(coordinates){if(!unique.has(k))unique.set(k,nodeId);else if(unique.get(k)!==nodeId)unique.set(k,null);}}
  }
 }
 if(!pairs.size)throw Error("Sin intersecciones");
 return {pairs:[...pairs].sort(),points:[...unique].filter(([,id])=>id!==null).map(([k,id])=>[k,nodes.get(id).lat,nodes.get(id).lon])};
}
export function buildPairs(elements,relationId){return buildSnapshot(elements,relationId).pairs;}
export function findPoint(index,points,parsed){
 if(!parsed?.corner||!index||!points||parsed.comunaFuente==="CB")return null;
 const key=pairKey(parsed.street,parsed.corner);if(!key)return null;
 const comuna=parsed.comuna||findCommune(index,parsed.street,parsed.corner);
 if(!comuna||!index[comuna]?.has(key))return null;
 const point=points[comuna]?.get(key);return point?{comuna,lat:point[0],lon:point[1]}:null;
}
export function findCommune(index,street,corner){
 const key=pairKey(street,corner);
 if(!key||!index||Object.keys(communes).some(c=>!index[c]))return null;
 const candidates=Object.keys(communes).filter(c=>index[c].has(key));
 return candidates.length===1?candidates[0]:null;
}
export const endpoints=Object.freeze(["https://overpass-api.de/api/interpreter","https://overpass.private.coffee/api/interpreter"]);
export async function downloadPairs({id,fetcher=fetch,pause=sleep,log=()=>{},coordinates=false}){
 const q='[out:json][timeout:60];rel('+id+')->.r;.r out tags;.r map_to_area ->.a;way(area.a)["highway"]["name"]->.roads;.roads out body;node(w.roads)(area.a);out '+(coordinates?"skel":"ids")+';';
 let last;
 for(let i=0;i<endpoints.length;i++){
  const url=endpoints[i];
  try{
   // GET is supported by Overpass; no personal dispatch data is transmitted.
   const r=await fetcher(url+"?"+new URLSearchParams({data:q}),{headers:{"User-Agent":"BOT-Despacho-2/2.0 (infrequent regional OSM snapshot)","Accept":"application/json"},signal:AbortSignal.timeout(75000)});
   if(!r.ok){
    const error=Error("HTTP "+r.status);
    error.status=r.status;
    const retry=r.headers?.get?.("retry-after");
    if(retry){const seconds=Number(retry);error.retryAfterMs=Number.isFinite(seconds)?Math.max(0,seconds*1000):Math.max(0,Date.parse(retry)-Date.now())||0;}
    throw error;
   }
   const text=await r.text();if(text.length>25000000)throw Error("Respuesta excesiva");
   const data=JSON.parse(text);if(data.remark)throw Error("Respuesta incompleta");
   return {...buildSnapshot(data.elements,id,coordinates),source:new URL(url).hostname};
  }catch(e){
   last=e;log("COMUNAS OSM: "+new URL(url).hostname+"; "+(e.status?"HTTP "+e.status:"respuesta incompleta o tiempo agotado"));
   // Respect provider throttling; do not route around a rate limit.
   if([403,406,429].includes(e.status))throw e;
   if(i+1<endpoints.length)await pause(30000);
  }
 }
 throw last||Error("Sin servidor disponible");
}

const DAY=86400000, MINUTE=60000, MAX_AGE=90*DAY, REFRESH=30*DAY;
export function restrictionDelay(error){
 if([403,406].includes(error?.status))return Math.max(15*MINUTE,error.retryAfterMs||0);
 if(error?.status===429)return Math.max(MINUTE,error.retryAfterMs||0);
 return 0;
}
export function createCommuneResolver({dir,log,env=process.env,fetcher=fetch,pause=sleep}){
 const folder=path.join(dir,"osm-intersections-v1");let index=null,normalized=null,pointIndex=null,coordinateCoverage=0,running=false,nextAllowed=0,started=false,reported=false;
 if(env.WA_OSM_COMMUNE!=="true")return {resolve:()=>null,locate:()=>null,start:()=>{}};
 function file(c){return path.join(folder,communes[c]+".json");}
 function read(c){
  try{const d=JSON.parse(fs.readFileSync(file(c),"utf8"));if(d.relation!==communes[c]||!Number.isFinite(d.fetched)||Date.now()-d.fetched>MAX_AGE||!Array.isArray(d.pairs)||!d.pairs.length||!d.pairs.every(x=>typeof x==="string"))return null;return d;}catch{return null;}
 }
 function hasPoints(d){if(d?.coordsVersion!==1||!Array.isArray(d.points))return false;const keys=new Set(d.pairs),seen=new Set();return d.points.every(p=>Array.isArray(p)&&p.length===3&&keys.has(p[0])&&!seen.has(p[0])&&seen.add(p[0])&&validCoordinate(p[1],p[2]));}
 function load(){
  const next={},points={};for(const c of Object.keys(communes)){const d=read(c);if(d){next[c]=new Set(d.pairs);if(hasPoints(d))points[c]=new Map(d.points.map(([k,lat,lon])=>[k,[lat,lon]]));}}
  index=Object.keys(next).length===Object.keys(communes).length?next:null;
  normalized=normalizedIndex(index);
  log("COMUNAS OSM: cobertura "+Object.keys(next).length+"/"+Object.keys(communes).length+"; "+(index?"índice local listo":"incompleta; no se inferirán comunas"));
  coordinateCoverage=Object.keys(points).length;pointIndex=coordinateCoverage===Object.keys(communes).length?points:null;
  log("COORDENADAS OSM: cobertura "+coordinateCoverage+"/"+Object.keys(communes).length+"; "+(pointIndex?"índice listo":"se conserva búsqueda por dirección"));
  if(pointIndex&&!reported){reported=true;for(const [street,corner] of [["BLANCO ENCALADA","BULNES"],["O'HIGGINS","ANÍBAL PINTO"],["NOGUEIRA","IGNACIO SERRANO"],["CALLE FICTICIA ZZZ999","ESQUINA FICTICIA ZZZ999"]]){const p=findPoint(index,pointIndex,{street,corner});log("COORDENADAS OSM PRUEBA: "+JSON.stringify({street,corner,point:p}));}}
 }
 async function refresh(){
  if(running||Date.now()<nextAllowed)return;running=true;
  try{
   fs.mkdirSync(folder,{recursive:true,mode:0o700});load();
   let failed=0;
   for(const [c,id] of Object.entries(communes)){
    const old=read(c);if(old&&hasPoints(old)&&Date.now()-old.fetched<REFRESH)continue;
    try{
     const {pairs,points,source}=await downloadPairs({id,fetcher,log,pause,coordinates:true});
     const f=file(c);fs.writeFileSync(f+".tmp",JSON.stringify({relation:id,fetched:Date.now(),pairs,points,coordsVersion:1,source}),{mode:0o600});fs.renameSync(f+".tmp",f);
     log("COMUNAS OSM: "+c+"; "+pairs.length+" cruces indexados; fuente "+source);log("COORDENADAS OSM: "+c+"; "+points.length+" cruces con nodo único");load();
    }catch(e){
     failed++;
     log("COMUNAS OSM: descarga pendiente para "+c+"; se conserva índice anterior si existe; "+(e.status?"HTTP "+e.status:"servidores no disponibles o respuesta incompleta"));
     const delay=restrictionDelay(e);
     if(delay){nextAllowed=Date.now()+delay;log("COMUNAS OSM: límite explícito del proveedor; próximo intento tras "+Math.ceil(delay/1000)+" s; despachos sin cambios");break;}
     await pause(30000);
    }
    await pause(5000);
   }
   if(failed&&Date.now()>=nextAllowed){nextAllowed=Date.now()+MINUTE;log("COMUNAS OSM: pasada finalizada; se reintentarán solo comunas pendientes en 60 s");}
  }catch{nextAllowed=Date.now()+MINUTE;log("COMUNAS OSM: índice no disponible; envío original sin cambios");}
  finally{running=false;}
 }
 return {resolve:(parsed)=>{
   return resolveHybrid(parsed,index,normalized,findCommune);
 },locate:parsed=>{const known=confirmedCommune(parsed);return findPoint(index,pointIndex,known?{...parsed,comuna:known}:parsed);},refresh,start:()=>{if(started)return;started=true;const tick=async()=>{await refresh();const delay=Math.max(1000,nextAllowed-Date.now(),pointIndex?DAY:MINUTE);const timer=setTimeout(()=>void tick(),delay);timer.unref();};void tick();}};
}
