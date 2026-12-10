import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
const roles=["capitan","teniente1","teniente2","teniente3","teniente4"];
export function createPrivateAlerts({dir,env,log,isAlarm,send}){
  if(env.WA_ALARM_PRIVATE!=="true")return async()=>{};
  let recipients;
  const ledger=path.join(dir,"wa-alarm-private-v1");
  try{
    const values=JSON.parse(env.WA_ALARM_RECIPIENTS||"{}");
    if(!values||Object.keys(values).length!==roles.length||roles.some(role=>typeof values[role]!=="string"||!/^569\d{8}$/.test(values[role]))||new Set(Object.values(values)).size!==roles.length)throw Error("Destinos inválidos");
    recipients=roles.map(role=>({role,phone:values[role]}));
    fs.mkdirSync(ledger,{recursive:true,mode:0o700});
  }catch{log("ALARMAS PRIVADAS: configuración o registro inválido; desactivadas; grupo sin cambios");return async()=>{};}
  log("ALARMAS PRIVADAS: habilitadas; "+recipients.length+" destinos configurados; solo alarmas filtradas");
  return async(message,post,fresh,preview=null)=>{
    if(!/^\d{1,25}$/.test(post?.id||"")||!isAlarm(post.text)||!fresh())return;
    const alert="*🚨 ALARMA DE INCENDIO 🚨*\n\n"+message;
    await Promise.allSettled(recipients.map(async({role,phone})=>{
      if(!fresh())return;
      const key=createHash("sha256").update(post.id+":"+phone).digest("hex");
      const marker=path.join(ledger,key+".json");
      try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",id:post.id,role,at:new Date().toISOString()}),{flag:"wx",mode:0o600});}
      catch(e){if(e.code!=="EEXIST")log("ALARMAS PRIVADAS: registro no disponible; destino "+role+" omitido");return;}
      let state="unknown";
      try{
        if(!fresh()){state="expired";return;}
        state=await send(phone,alert,fresh,preview)?"submitted":"unknown";
      }catch{state="unknown";}
      finally{
        try{fs.writeFileSync(marker,JSON.stringify({state,id:post.id,role,at:new Date().toISOString()}),{mode:0o600});}catch{}
        log("ALARMAS PRIVADAS: "+role+"; ID "+post.id+"; "+(state==="submitted"?"enviado al socket; entrega no confirmada":state==="expired"?"omitido por vigencia":"envío incierto; sin reintento"));
      }
    }));
  };
}

// Start both branches independently, without waiting for either delivery.
// Group success/failure remains authoritative for the existing live checkpoint.
export function sendParallel({sendGroup,notifyPrivate,log}){
  const group=Promise.resolve().then(sendGroup);
  void Promise.resolve().then(notifyPrivate).catch(()=>log("ALARMAS PRIVADAS: fallo aislado; grupo sin cambios"));
  return group;
}

// Explicit, one-time commissioning message. Never enters the X or group pipeline.
export async function testTeniente1Once({dir,env,log,format,connected,send}){
  if(env.WA_ALARM_TEST_ONCE!=="2026-12-09-teniente1-01"||!connected())return;
  const marker=path.join(dir,"wa-alarm-test-teniente1-20261209-01.json");
  let phone;
  try{
    const values=JSON.parse(env.WA_ALARM_RECIPIENTS||"{}");
    if(!values||Object.keys(values).length!==roles.length||roles.some(role=>typeof values[role]!=="string"||!/^569\d{8}$/.test(values[role]))||new Set(Object.values(values)).size!==roles.length)throw Error("Destinos inválidos");
    phone=values.teniente1;
  }catch{log("PRUEBA TENIENTE1: configuración inválida; ningún envío");return;}
  const body=format({text:"INCENDIO CALLE DE PRUEBA / ESQUINA DE PRUEBA, TALCAHUANO B-5, B-9"}).split("\n").filter(line=>!line.startsWith("*Ubicación*")).join("\n");
  const message="*PRUEBA PRIVADA — SIMULACIÓN*\n_No corresponde a una emergencia real. No requiere acción._\n\n*🚨 ALARMA DE INCENDIO — PRUEBA 🚨*\n\n"+body+"\n*Ubicación*: No aplica (dirección ficticia).\n\n_FIN DE LA PRUEBA_";
  try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}
  catch(e){if(e.code==="EEXIST")log("PRUEBA TENIENTE1: ya registrada; no se repite");else log("PRUEBA TENIENTE1: registro no disponible; sin envío");return;}
  let state="unknown";
  try{if(!connected()){state="disconnected";return;}state=await send(phone,message)?"submitted":"unknown";}
  catch{state="unknown";}
  finally{
    try{fs.writeFileSync(marker,JSON.stringify({state,at:new Date().toISOString()}),{mode:0o600});}catch{}
    log("PRUEBA TENIENTE1: "+(state==="submitted"?"enviada al socket; entrega no confirmada":state==="disconnected"?"sin conexión; omitida":"envío incierto; no se repite")+"; únicamente teniente1; sin envío de prueba al grupo ni otros oficiales");
  }
}

// One-time, private format verification, outside the live dispatch pipeline.
export async function testOwnerDescriptionsOnce({dir,env,log,format,connected,recipient,send}){
  if(env.WA_OWNER_DESCRIPTION_TEST!=="2026-12-10-01"||!connected())return;
  if(typeof recipient!=="string"||!/^\d+@s\.whatsapp\.net$/.test(recipient)){log("PRUEBA DESCRIPCIONES: destino personal no verificable; sin envío");return;}
  const samples=[
    ["10-4-3","10-4-3 CALLE DE PRUEBA / ESQUINA DE PRUEBA, TALCAHUANO RX-5, B-9"],
    ["10-0-4","10-0-4 CALLE DE PRUEBA / ESQUINA DE PRUEBA, TALCAHUANO B-5, B-9"]
  ];
  for(const [key,text] of samples){
    if(!connected())return;
    const body=format({text});
    if(!body.includes("*CLAVE* : "+key)||!body.includes("*Descripción*: ")||body.includes("*Descripción*: No catalogada")){log("PRUEBA DESCRIPCIONES "+key+": formato inválido; sin envío");continue;}
    const message="*PRUEBA PRIVADA — SIMULACIÓN*\n_No corresponde a una emergencia real. No requiere acción._\n\n"+body.replace(/^\*Ubicación\*: .*$/mu,"*Ubicación*: No aplica (dirección ficticia).")+"\n\n_FIN DE LA PRUEBA_";
    const marker=path.join(dir,"wa-owner-description-test-20261210-01-"+key+".json");
    try{fs.writeFileSync(marker,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{flag:"wx",mode:0o600});}
    catch(e){log("PRUEBA DESCRIPCIONES "+key+": "+(e.code==="EEXIST"?"ya registrada; no se repite":"registro no disponible; sin envío"));continue;}
    let state="unknown";
    try{if(!connected()){state="disconnected";continue;}state=await send(recipient,message)?"submitted":"unknown";}
    catch{state="unknown";}
    finally{
      try{fs.writeFileSync(marker,JSON.stringify({state,at:new Date().toISOString()}),{mode:0o600});}catch{}
      log("PRUEBA DESCRIPCIONES "+key+": "+(state==="submitted"?"enviada al socket; entrega no confirmada":state==="disconnected"?"omitida por desconexión":"envío incierto; sin reintento")+"; solo usuario; sin envío de prueba al grupo ni oficiales");
    }
  }
}
