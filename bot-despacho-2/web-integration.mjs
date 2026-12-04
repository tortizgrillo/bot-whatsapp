import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {matches,format}=require("./filter.cjs");
const {readWeb,orderedPosts}=require("./x-web-source.cjs");
export function simulate(rows,sinceId){
 const result=orderedPosts(rows,sinceId);
 return {baseline:result.baseline,matches:result.posts.filter(p=>matches(p.text)).map(p=>({id:p.id,message:format(p)})),lastId:result.posts.at(-1)?.id||sinceId||result.baseline};
}
export async function probePublic(dir,log,env=process.env,fetcher=fetch){
 if(env.X_PUBLIC_PROBE_ONCE!=="true")return;
 const marker=path.join(dir,"x-public-probe-v1.json");
 try{fs.writeFileSync(marker,JSON.stringify({started:new Date().toISOString()}),{flag:"wx",mode:0o600});}
 catch(e){if(e.code==="EEXIST"){log("X: prueba HTTP única ya ejecutada o iniciada");return;}throw e;}
 try{
   const res=await fetcher("https://x.com/Central_CBT",{redirect:"manual",signal:AbortSignal.timeout(15000)});
   const result={http:res.status,contentType:(res.headers.get("content-type")||"").split(";")[0],redirect:res.status>=300&&res.status<400};
   await res.body?.cancel();
   fs.writeFileSync(marker,JSON.stringify(result),{mode:0o600});
   log("X: diagnóstico HTTP público "+JSON.stringify(result)+"; no confirma acceso a publicaciones");
 }catch(e){log("X: diagnóstico HTTP fallido ("+(e?.name||"Error")+")");}
}
export async function runAuthorizedSimulation({dir,log,env=process.env,signal}){
 if(env.X_AUTHORIZED_WEB_READ!=="true"||env.X_WEB_SIMULATION!=="true")return;
 const seconds=Number(env.WEB_POLL_SECONDS||2);
 if(!Number.isFinite(seconds)||seconds<2)throw Error("Intervalo web inválido");
 const {default:puppeteer}=await import("puppeteer-core");
 const browser=await puppeteer.launch({headless:true,executablePath:env.PUPPETEER_EXECUTABLE_PATH||"/usr/bin/chromium",args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--renderer-process-limit=2"]});
 const file=path.join(dir,"baileys-web-simulation.json");
 let sinceId=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")).sinceId:null;
 try{
   while(!signal.aborted){
     const started=Date.now();
     const r=await readWeb(browser,sinceId,env);
     if(signal.aborted)break;
     if(r.baseline){sinceId=r.baseline;log("X: punto de partida establecido; sin reenvío de histórico");}
     for(const p of r.posts){if(matches(p.text)){format(p);log("X: simulación de despacho ID "+p.id+"; no enviado");}sinceId=p.id;}
     if(sinceId){fs.writeFileSync(file+".tmp",JSON.stringify({sinceId}),{mode:0o600});fs.renameSync(file+".tmp",file);}
     const delay=Math.max(0,seconds*1000-(Date.now()-started));
     if(!signal.aborted)await new Promise(resolve=>setTimeout(resolve,delay));
   }
 }finally{await browser.close();}
}

export async function probeRenderedOnce(dir,log,env=process.env){
 if(env.X_RENDER_PROBE_ONCE!=="true")return;
 const marker=path.join(dir,"x-render-probe-v1.json");
 try{fs.writeFileSync(marker,JSON.stringify({started:new Date().toISOString()}),{flag:"wx",mode:0o600});}
 catch(e){if(e.code==="EEXIST"){log("X: comprobación visual única ya iniciada");return;}throw e;}
 let browser;
 try{
   const {default:puppeteer}=await import("puppeteer-core");
   browser=await puppeteer.launch({headless:true,executablePath:env.PUPPETEER_EXECUTABLE_PATH||"/usr/bin/chromium",timeout:20000,args:["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--renderer-process-limit=2","--js-flags=--max-old-space-size=256"]});
   const page=await browser.newPage();
   await page.setRequestInterception(true);
   page.on("request",r=>{const method=["image","media","font"].includes(r.resourceType())?"abort":"continue";void r[method]().catch(()=>{});});
   const response=await page.goto("https://x.com/Central_CBT",{waitUntil:"domcontentloaded",timeout:25000});
   let visible=false;
   if(response?.status()===200&&new URL(page.url()).pathname.toLowerCase().replace(/\/$/,"")==="/central_cbt"){
     try{await page.waitForSelector('article[data-testid="tweet"]',{visible:true,timeout:12000});visible=true;}catch{}
   }
   const result={http:response?.status()??null,profilePage:new URL(page.url()).pathname.toLowerCase().replace(/\/$/,"")==="/central_cbt",visiblePostElement:visible};
   fs.writeFileSync(marker,JSON.stringify(result),{mode:0o600});
   log("X: comprobación visual pública "+JSON.stringify(result)+"; no se extrajo contenido");
 }catch(e){log("X: comprobación visual no disponible ("+(e?.name||"Error")+")");}
 finally{if(browser)await browser.close().catch(()=>{});}
}
