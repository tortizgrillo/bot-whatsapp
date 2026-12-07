import test from "node:test";
import assert from "node:assert/strict";
import {selectPosts} from "./x-api.mjs";
const p=(id,text="10-0-1 TALCAHUANO / 1 PONIENTE RX-5, B-9")=>({id,author_id:"10",text,created_at:"2026-12-04T20:00:00Z"});
test("ordena y descarta historial y duplicados",()=>assert.deepEqual(selectPosts([p("103"),p("101"),p("102"),p("102")],"10","101").map(x=>x.id),["102","103"]));
test("rechaza otras cuentas y texto truncado",()=>{assert.throws(()=>selectPosts([{...p("102"),author_id:"11"}],"10","101"));assert.throws(()=>selectPosts([p("102","Texto…")],"10","101"));});
test("usa texto extenso",()=>assert.equal(selectPosts([{...p("102","Texto…"),note_tweet:{text:"Texto completo"}}],"10","101")[0].text,"Texto completo"));

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {runApiDry} from "./x-api.mjs";
test("401 renueva el token una sola vez y repite lectura",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"oauth-test-"));
 const file=path.join(dir,"x-oauth-v1.json");
 fs.writeFileSync(file,JSON.stringify({access:"old",refresh:"old-r",expires:Date.now()+3600000}));
 const env={X_API_MODE:"probe-once",X_CLIENT_ID:"test",X_CLIENT_SECRET:"test",RAILWAY_PUBLIC_DOMAIN:"test.example"};
 let refresh=0,me=0;
 const fetcher=async(url,opts)=>{
   if(url.endsWith("/oauth2/token")){refresh++;return Response.json({access_token:"new",refresh_token:"new-r",expires_in:7200});}
   if(url.endsWith("/users/me")){me++;if(me===1)return new Response("",{status:401});assert.equal(opts.headers.Authorization,"Bearer new");return Response.json({data:{id:"10",username:"Central_CBT"}});}
   return Response.json({data:[]});
 };
 try{
 await runApiDry({dir,log:()=>{},signal:new AbortController().signal,matches:()=>false,format:()=>"",env,fetcher});
 assert.equal(refresh,1);assert.equal(me,2);assert.equal(JSON.parse(fs.readFileSync(file)).refresh,"new-r");
 assert.equal(JSON.parse(fs.readFileSync(path.join(dir,"x-api-probe-v1.json"))).state,"success");
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
