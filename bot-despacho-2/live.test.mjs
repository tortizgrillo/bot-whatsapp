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
