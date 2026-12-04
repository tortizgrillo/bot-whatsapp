import test from "node:test";
import assert from "node:assert/strict";
import {simulate,probePublic} from "./web-integration.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const row=(id,text)=>({id:String(id),text,created_at:"2026-12-04T17:00:00Z",incomplete:false});
test("pipeline completo: histórico, filtro, texto y deduplicación",()=>{
 const base=row(1,"10-4-1 COLÓN / BAQUEDANO RB-3, RH-1");
 const target=row(2,"10-3-9 TALCAHUANO / 1 PONIENTE RX-5, B-9");
 const other=row(3,"10-4-1 COLÓN / BAQUEDANO RB-3, RH-1");
 assert.equal(simulate([base,target],null).matches.length,0);
 const r=simulate([other,target,base,target],"1");
 assert.equal(r.matches.length,1);
 assert.ok(r.matches[0].message.includes("*MM*: RX-5, B-9"));
 assert.ok(r.matches[0].message.includes("google.com/maps"));
 assert.equal(r.lastId,"3");
});
test("diagnóstico HTTP único: no repite y no almacena contenido",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"x-probe-test-"));
 let count=0;
 const fake=async()=>{count++;return new Response("test",{status:200,headers:{"content-type":"text/html"}});};
 try{
 await probePublic(dir,()=>{}, {X_PUBLIC_PROBE_ONCE:"true"},fake);
 await probePublic(dir,()=>{}, {X_PUBLIC_PROBE_ONCE:"true"},fake);
 assert.equal(count,1);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir,"x-public-probe-v1.json"),"utf8")),{http:200,contentType:"text/html",redirect:false});
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
