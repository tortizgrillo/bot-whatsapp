import test from "node:test";
import assert from "node:assert/strict";
import {confirmedCommune,normalizedIndex,resolveHybrid} from "./geolocation-local.mjs";
import {findCommune} from "./commune-resolver.mjs";
import filter from "./filter.cjs";
const cases=[
 ["10-12 A INCENDIO SILESIA / NAVARRA B-5, Q-2","Hualpén"],
 ["10-1-1 LAS HORTENSIAS / LAS AMAPOLAS B-5","Talcahuano"],
 ["10-6-3 CASINO MARINA DEL SOL H-9, H-4, RX-5, B-3, RH-2","Talcahuano"]
];
for(const [text,expected] of cases)test("verified location "+expected+" "+text.split(" ").slice(1,4).join(" "),()=>{
 const parsed=filter.parseDispatch(text);
 assert.ok(parsed);const commune=resolveHybrid(parsed,null,null,findCommune);
 assert.equal(commune,expected);
 const out=filter.format({text},commune);
 assert.ok(out.includes("*Comuna*: "+expected));
 assert.ok(out.includes(encodeURIComponent(expected)));
 assert.ok(!out.includes("Comuna inferida mediante índice geográfico local"));
});
test("reverse intersection, abbreviations and punctuation",()=>{
 assert.equal(confirmedCommune({street:"Pje. Navarra",corner:"Avda. Silesia"}),"Hualpén");
 assert.equal(confirmedCommune({street:"CASINO MARINA DEL SOL"}),"Talcahuano");
});
test("explicit central commune is never overridden",()=>{
 assert.equal(confirmedCommune({street:"Casino Marina del Sol",comuna:"Concepción"}),null);
});
test("ambiguous normalized intersections remain unresolved",()=>{
 const index={"Talcahuano":new Set(["avda los pinos|las rosas"]),"Hualpén":new Set(["las rosas|los pinos"])};
 assert.equal(resolveHybrid({street:"Los Pinos",corner:"Las Rosas"},index,normalizedIndex(index),()=>null),null);
});
test("unique normalized intersection resolves",()=>{
 const index={"Talcahuano":new Set(["avda los pinos|las rosas"])};
 assert.equal(resolveHybrid({street:"Los Pinos",corner:"Las Rosas"},index,normalizedIndex(index),()=>null),"Talcahuano");
});
test("unknown place stays unknown and map is regional",()=>{
 const text="10-1-1 LUGAR FICTICIO ZZZ B-5";
 assert.equal(confirmedCommune(filter.parseDispatch(text)),null);
 const out=filter.format({text});
 assert.ok(out.includes("*Comuna*: No informada"));
 assert.ok(out.includes(encodeURIComponent("Región del Biobío")));
});

test("contextual references resolve conservatively",()=>{
 for(const street of ["AUTOPISTA CONCEPCIÓN-TALCAHUANO ALTURA MALL PLAZA EL TRÉBOL","AUTOPISTA TALCAHUANO CONCEPCIÓN ALTURA DEL MALLPLAZA EL TRÉBOL","FRENTE AL CASINO MARINA DEL SOL","SECTOR BRISAS DEL SOL","MALLPLAZA EL TRÉBOL"]){
  assert.equal(confirmedCommune({street}),"Talcahuano",street);
 }
 for(const street of ["AUTOPISTA CONCEPCIÓN-TALCAHUANO","RUTA 160 ALTURA MALL PLAZA EL TRÉBOL","AUTOPISTA CONCEPCIÓN-TALCAHUANO ALTURA MALL PLAZA EL TRÉBOL O CASINO MARINA DEL SOL","SECTOR DESCONOCIDO"]){
  assert.equal(confirmedCommune({street}),null,street);
 }
 assert.equal(confirmedCommune({street:"SECTOR BRISAS DEL SOL",comuna:"Hualpén"}),null);
 const text="10-4-1 AUTOPISTA CONCEPCIÓN-TALCAHUANO ALTURA MALL PLAZA EL TRÉBOL RX-5, H-9, B-3";
 const parsed=filter.parseDispatch(text);assert.ok(parsed);
 const c=resolveHybrid(parsed,null,null,findCommune);assert.equal(c,"Talcahuano");
 const msg=filter.format({text},c);assert.ok(msg.includes("*Comuna*: Talcahuano"));
 assert.ok(!msg.includes("Comuna inferida mediante índice geográfico local"));
});
