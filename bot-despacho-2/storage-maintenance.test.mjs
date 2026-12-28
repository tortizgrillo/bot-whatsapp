import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {maintainStorage} from "./storage-maintenance.mjs";
test("removes only stale recognized caches and superseded staging files",async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),"bot-storage-test-"));
 const external=await fs.mkdtemp(path.join(os.tmpdir(),"bot-storage-outside-"));
 const now=Date.now(),old=new Date(now-10*86400000),fresh=new Date(now-86400000);
 async function put(name,when=old){
  const p=path.join(root,name);await fs.mkdir(path.dirname(p),{recursive:true});
  await fs.writeFile(p,"fixture");await fs.utimes(p,when,when);return p;
 }
 try{
  await put("legacy/Local State");await put("legacy/Default/Preferences");
  const cache=await put("legacy/Default/Cache/old");const recent=await put("legacy/Default/Cache/new",fresh);
  const cookie=await put("legacy/Default/Cookies");const session=await put("legacy/Default/Local Storage/keep");
  const auth=await put("wa-baileys-qr-auth/creds.json");
  await put("wa-baileys-qr-auth/Local State");await put("wa-baileys-qr-auth/Default/Preferences");
  const protectedCache=await put("wa-baileys-qr-auth/Default/Cache/keep");
  const unknown=await put("unknown/Default/Cache/keep");
  const token=await put("x-oauth-v1.json");const pending=await put("x-live-v1.json");
  const ledger=await put("wa-alarm-private-v1/keep.json");
  const staging=await put("osm-intersections-v1/123.json.tmp");
  const index=await put("osm-intersections-v1/123.json",fresh);
  const incomplete=await put("osm-intersections-v1/456.json.tmp");
  const futureIndex=await put("osm-intersections-v1/789.json",new Date(now-20*86400000));
  const newerTemp=await put("osm-intersections-v1/789.json.tmp");
  const outside=path.join(external,"outside");await fs.writeFile(outside,"outside");await fs.utimes(outside,old,old);
  await fs.symlink(external,path.join(root,"legacy/Default/Cache/link"));
  const logs=[];const result=await maintainStorage({dir:root,now,log:s=>logs.push(s)});
  assert.equal(result.cleanupComplete,true);assert.equal(result.removedFiles,2);
  await assert.rejects(fs.stat(cache),{code:"ENOENT"});await assert.rejects(fs.stat(staging),{code:"ENOENT"});
  for(const p of [recent,cookie,session,auth,protectedCache,unknown,token,pending,ledger,index,incomplete,futureIndex,newerTemp,outside])await fs.stat(p);
  assert.equal(logs.length,1);assert.ok(!logs[0].includes(root));assert.ok(!logs[0].includes("creds.json"));
 }finally{await fs.rm(root,{recursive:true,force:true});await fs.rm(external,{recursive:true,force:true});}
});
