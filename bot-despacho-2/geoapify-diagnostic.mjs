import fs from "node:fs";
import path from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
// Diagnostic only: no live dispatch text, no WhatsApp sends, no coordinates used operationally.
export const samples=Object.freeze([
 {label:"Talcahuano",a:"Blanco Encalada",b:"Bulnes"},
 {label:"Concepción",a:"O'Higgins",b:"Aníbal Pinto"},
 {label:"Tomé",a:"Nogueira",b:"Ignacio Serrano"}
]);
const clean=x=>typeof x==="string"?x.replace(/[^\p{L}\p{N} .,'’()-]/gu,"").slice(0,100):"";
export function safeResult(r){
 return {street:clean(r.street),name:clean(r.name),city:clean(r.city),county:clean(r.county),district:clean(r.district),type:clean(r.result_type),confidence:Number.isFinite(r.rank?.confidence)?r.rank.confidence:null};
}
export async function runGeoapifyDiagnostic({dir,env,log,fetcher=fetch,pause=sleep}){
 if(env.GEOAPIFY_DIAGNOSTIC!=="20261214-v1")return;
 const key=env.GEOAPIFY_API_KEY;
 if(typeof key!=="string"||!key.trim()||key==="PEGAR_CLAVE_AQUI"){log("GEOAPIFY PRUEBA: falta clave válida; sin consultas");return;}
 const marker=path.join(dir,"geoapify-diagnostic-20261214-v1.json");
 try{fs.writeFileSync(marker,JSON.stringify({state:"started",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}
 catch(e){log("GEOAPIFY PRUEBA: "+(e.code==="EEXIST"?"ya ejecutada; sin repetir":"registro no disponible; sin consultas"));return;}
 let count=0,done=0,state="completed";
 const queries=samples.flatMap(s=>[
  {id:s.label+" cruce",text:s.a+" y "+s.b+", Biobío, Chile"},
  {id:s.label+" calle 1",text:s.a+", Biobío, Chile",type:"street"},
  {id:s.label+" calle 2",text:s.b+", Biobío, Chile",type:"street"}
 ]).concat([{id:"control inexistente",text:"CALLE ZZZQX NO EXISTE 123456 y PASAJE QZZX NO EXISTE 987654, Biobío, Chile"}]);
 try{
  for(const q of queries){
   const params=new URLSearchParams({text:q.text,format:"json",lang:"es",limit:"8",filter:"countrycode:cl|rect:-73.5,-37.4,-72.4,-36.25",apiKey:key});
   if(q.type)params.set("type",q.type);
   count++;
   try{
    const response=await fetcher("https://api.geoapify.com/v1/geocode/search?"+params,{signal:AbortSignal.timeout(5000),redirect:"error"});
    if(!response.ok){
     log("GEOAPIFY PRUEBA: "+q.id+" HTTP "+response.status);
     if([401,403,402,429].includes(response.status)){state="stopped";break;}
    }else{
     const data=await response.json();
     if(!Array.isArray(data.results))throw Error("invalid");
     // Only report known geographic fields; never log the request or raw response.
     log("GEOAPIFY PRUEBA: "+q.id+" "+JSON.stringify(data.results.slice(0,8).map(safeResult)));
     done++;
    }
   }catch{log("GEOAPIFY PRUEBA: "+q.id+" sin respuesta válida");}
   await pause(700);
  }
 }finally{
  try{fs.writeFileSync(marker,JSON.stringify({state,count,done,at:new Date().toISOString()}),{mode:0o600});}catch{}
  log("GEOAPIFY PRUEBA: finalizada; "+done+"/"+count+" respuestas válidas; sin cambio en despachos reales");
 }
}
