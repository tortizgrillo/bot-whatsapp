import test from "node:test";
import assert from "node:assert/strict";
import {healthState} from "./monitor.mjs";
test("supervisor distingue arranque, lectura saludable, silencio y parada",()=>{
 const now=1000000;
 assert.equal(healthState({ready:false,lastPoll:0,started:now-1000,now}),"inicio");
 assert.equal(healthState({ready:false,lastPoll:0,started:now-181000,now}),"whatsapp");
 assert.equal(healthState({ready:true,lastPoll:now-1000,started:now-2000,now}),"saludable");
 assert.equal(healthState({ready:true,lastPoll:now-180000,started:now-200000,now}),"sin-lectura");
 assert.equal(healthState({ready:true,lastPoll:0,started:now-180000,now}),"sin-lectura");
 assert.equal(healthState({ready:true,lastPoll:now-1000,started:now-2000,reason:"HTTP 401",now}),"fallo");
});
