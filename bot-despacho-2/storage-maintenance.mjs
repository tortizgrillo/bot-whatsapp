import fs from "node:fs/promises";
import path from "node:path";
import { constants } from "node:fs";

const DAY=86400000, WEEK=7*DAY;
const MARKER="storage-maintenance-v1.json";
const CACHE_NAMES=["Cache","Code Cache","GPUCache","ShaderCache","GrShaderCache","GraphiteDawnCache","DawnGraphiteCache","DawnWebGPUCache"];
const PROTECTED=/^(?:wa-baileys-|wa-alarm-|wa-fourth-|osm-intersections-|x-|supervision)/;
const sizeOf=s=>Number.isFinite(s.blocks)?s.blocks*512:s.size;
const stat=async p=>{try{return await fs.lstat(p);}catch{return null;}};
const children=async p=>{try{return await fs.readdir(p,{withFileTypes:true});}catch{return [];}};
const isDir=s=>Boolean(s?.isDirectory()&&!s.isSymbolicLink());
const isFile=s=>Boolean(s?.isFile()&&!s.isSymbolicLink());
const inside=(root,p)=>p===root||p.startsWith(root+path.sep);

async function disk(root){
 try{const s=await fs.statfs(root);return {capacityBytes:s.blocks*s.bsize,availableBytes:s.bavail*s.bsize};}
 catch{return null;}
}

// No path names or file contents are logged. The only removal targets are old
// Chromium-generated caches and superseded OSM staging files, never auth/state.
export async function maintainStorage({dir,log=()=>{},now=Date.now(),budgetMs=30000,maxEntries=100000}){
 const root=await fs.realpath(dir),rootStat=await fs.lstat(root);
 if(!isDir(rootStat))throw Error("volume unavailable");
 const deadline=Date.now()+budgetMs;
 let inspected=0,partial=false,removedFiles=0,removedBytes=0,errors=0;
 const before=await disk(root);
 function tick(){if(++inspected>maxEntries||Date.now()>deadline){partial=true;return false;}return true;}
 async function local(p){
  if(!inside(root,p))return null;
  const s=await stat(p);
  return s?.dev===rootStat.dev&&!s.isSymbolicLink()?s:null;
 }
 async function directory(p){return isDir(await local(p));}
 async function removeOld(p,s){
  if(!isFile(s)||s.nlink!==1||now-s.mtimeMs<WEEK)return;
  try{
   const check=await local(p);
   if(!isFile(check)||check.nlink!==1||check.ino!==s.ino||check.mtimeMs!==s.mtimeMs||check.size!==s.size)return;
   await fs.unlink(p);removedFiles++;removedBytes+=sizeOf(check);
  }catch{errors++;}
 }
 async function cleanCache(p){
  if(!tick()||!await directory(p))return;
  for(const item of await children(p)){
   if(!tick())break;
   const target=path.join(p,item.name),s=await local(target);
   if(isDir(s))await cleanCache(target);
   else await removeOld(target,s);
  }
 }
 async function browser(p){
  if(!await directory(p))return false;
  const defaultProfile=path.join(p,"Default");
  return isFile(await local(path.join(p,"Local State")))&&await directory(defaultProfile)&&isFile(await local(path.join(defaultProfile,"Preferences")));
 }
 const roots=new Set();
 if(await browser(root))roots.add(root);
 for(const e of await children(root)){
  if(!tick())break;
  if(!e.isDirectory()||PROTECTED.test(e.name))continue;
  const p=path.join(root,e.name);
  if(!await directory(p))continue;
  if(await browser(p)){roots.add(p);continue;}
  // Chromium can be one directory below its legacy session parent.
  for(const c of await children(p)){
   if(!tick())break;
   if(!c.isDirectory()||PROTECTED.test(c.name))continue;
   const q=path.join(p,c.name);
   if(await browser(q))roots.add(q);
  }
 }
 for(const p of roots){
  if(partial)break;
  for(const name of CACHE_NAMES){
   await cleanCache(path.join(p,name));
   await cleanCache(path.join(p,"Default",name));
  }
 }
 const osm=path.join(root,"osm-intersections-v1");
 if(await directory(osm)){
  for(const e of await children(osm)){
   if(!tick())break;
   if(!e.isFile()||!/^\d+\.json\.tmp$/.test(e.name))continue;
   const p=path.join(osm,e.name),s=await local(p),final=await local(p.slice(0,-4));
   // Never delete an unfinished newer index or a staging file without its final.
   if(isFile(s)&&isFile(final)&&final.size>0&&final.mtimeMs>=s.mtimeMs)await removeOld(p,s);
  }
 }
 const cleanupComplete=!partial&&errors===0;
 const after=await disk(root);
 // Aggregate occupied blocks by purpose; no private names or contents leave the disk.
 let inventoryPartial=false,seen=0;
 const inventoryDeadline=Date.now()+Math.min(budgetMs,30000);
 const categories={whatsappAuth:0,osmIndex:0,privateLedger:0,legacyBrowser:0,other:0};
 async function inventory(p,category){
  if(++seen>maxEntries||Date.now()>inventoryDeadline){inventoryPartial=true;return;}
  const s=await local(p);if(!s)return;
  categories[category]+=sizeOf(s);
  if(isDir(s)){
   for(const item of await children(p)){
    if(inventoryPartial)break;
    await inventory(path.join(p,item.name),category);
   }
  }
 }
 for(const e of await children(root)){
  if(inventoryPartial)break;
  const p=path.join(root,e.name);
  const cat=e.name.startsWith("wa-baileys-")?"whatsappAuth":e.name==="osm-intersections-v1"?"osmIndex":e.name.startsWith("wa-alarm-")||e.name.startsWith("wa-fourth-")?"privateLedger":[...roots].some(q=>q===p||q.startsWith(p+path.sep))?"legacyBrowser":"other";
  await inventory(p,cat);
 }
 const result={cleanupComplete,removedFiles,removedBytes,errors,browserProfiles:roots.size,inventoryPartial,before,after,categories};
 log("ALMACENAMIENTO LIMPIEZA: "+JSON.stringify(result));
 return result;
}

export function scheduleStorageMaintenance({dir,log}){
 let running=false;
 const marker=path.join(dir,MARKER);
 async function tick(){
  if(running)return;
  running=true;
  try{
   let last=0;
   const previous=await stat(marker);
   if(isFile(previous)&&previous.size<4096){
    try{last=JSON.parse(await fs.readFile(marker,"utf8")).lastCompleted||0;}catch{}
   }
   if(Number.isFinite(last)&&last>0&&Date.now()-last<WEEK&&last<=Date.now())return;
   const result=await maintainStorage({dir,log});
   if(result.cleanupComplete){
    await fs.writeFile(marker,JSON.stringify({lastCompleted:Date.now()}),{mode:0o600,flag:constants.O_WRONLY|constants.O_CREAT|constants.O_TRUNC|constants.O_NOFOLLOW});
    log("ALMACENAMIENTO: mantenimiento semanal registrado");
   }else log("ALMACENAMIENTO: limpieza parcial; próximo intento en una hora");
  }catch{log("ALMACENAMIENTO: mantenimiento no completado; BOT sin cambios");}
  finally{running=false;}
 }
 const startup=setTimeout(()=>void tick(),15000);startup.unref();
 const hourly=setInterval(()=>void tick(),3600000);hourly.unref();
 return ()=>{clearTimeout(startup);clearInterval(hourly);};
}
