import test from "node:test";
import assert from "node:assert/strict";
import {selectPosts} from "./x-api.mjs";
const p=(id,text="10-0-1 TALCAHUANO / 1 PONIENTE RX-5, B-9")=>({id,author_id:"10",text,created_at:"2026-12-04T20:00:00Z"});
test("ordena y descarta historial y duplicados",()=>assert.deepEqual(selectPosts([p("103"),p("101"),p("102"),p("102")],"10","101").map(x=>x.id),["102","103"]));
test("rechaza otras cuentas y texto truncado",()=>{assert.throws(()=>selectPosts([{...p("102"),author_id:"11"}],"10","101"));assert.throws(()=>selectPosts([p("102","Texto…")],"10","101"));});
test("usa texto extenso",()=>assert.equal(selectPosts([{...p("102","Texto…"),note_tweet:{text:"Texto completo"}}],"10","101")[0].text,"Texto completo"));
