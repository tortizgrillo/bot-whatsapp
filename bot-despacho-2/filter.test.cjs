const {test}=require("node:test");
const assert=require("node:assert/strict");
const {matches,format,parseDispatch}=require("./filter.cjs");
test("carros exactos y variantes",()=>{
  for(const s of ["B-5","RX-5, B-2","MX - 5","b–5","(B-5)","B-1 y RX-5"]) assert.equal(matches(s),true,s);
  for(const s of ["B-50","RX-55","AB-5","RB-5","B-2","MX-51","RX-5A","RX-5-1",""]) assert.equal(matches(s),false,s);
});
test("formato solicitado y enlace de ubicación",()=>{
  const m=format({text:"10-0-1 TALCAHUANO / 1 PONIENTE RX-5, B-9"});
  assert.equal(m,["*RX-5 despachado*","*CLAVE* : 10-0-1","*Descripción*: INCENDIO DE CASA HABITACIÓN DE 3 O MENOS NIVELES.","*Calle*: TALCAHUANO","*Esquina:* 1 PONIENTE","*Comuna*: No informada","*MM*: RX-5, B-9","*Ubicación*: https://www.google.com/maps/search/?api=1&query=TALCAHUANO%20y%201%20PONIENTE%2C%20Chile","_Comuna no informada por la Central; verificar ubicación antes de utilizar el mapa._"].join("\n"));
});
test("ejemplos reales conservan clave y todos los carros",()=>{
  assert.equal(matches("10-4-1 COLÓN / BAQUEDANO RB-3, RH-1"),false);
  const text="10-3-9 TALCAHUANO / 1 PONIENTE RX-5, B-9";
  assert.equal(matches(text),true);
  assert.equal(parseDispatch(text).key,"10-3-9");
  assert.equal(parseDispatch(text).units,"RX-5, B-9");
});
test("refuerzo con formato desconocido conserva texto sin inventar ubicación",()=>{
  const text="REFUERZO B-5 y B-2";
  const m=format({text});
  assert.ok(m.includes(text));assert.ok(!m.includes("google.com"));assert.ok(m.includes("No determinada"));
});
test("calles numeradas y múltiples carros",()=>{
  const p=parseDispatch("10-0 CALLE 2 / AV. LOS PINOS B-5, MX-5 y B-9");
  assert.deepEqual(p,{key:"10-0",street:"CALLE 2",corner:"AV. LOS PINOS",units:"B-5, MX-5 y B-9"});
});

test("regresión del despacho real con enlace t.co",()=>{
  const text="10-3-9 TALCAHUANO / 1 PONIENTE RX-5, B-9 https://t.co/60GEGsQefh";
  assert.deepEqual(parseDispatch(text),{key:"10-3-9",street:"TALCAHUANO",corner:"1 PONIENTE",units:"RX-5, B-9"});
  assert.equal(format({text}),["*RX-5 despachado*","*CLAVE* : 10-3-9","*Descripción*: PERSONA EN PCR O SIMILAR","*Calle*: TALCAHUANO","*Esquina:* 1 PONIENTE","*Comuna*: No informada","*MM*: RX-5, B-9","*Ubicación*: https://www.google.com/maps/search/?api=1&query=TALCAHUANO%20y%201%20PONIENTE%2C%20Chile","_Comuna no informada por la Central; verificar ubicación antes de utilizar el mapa._"].join("\n"));
  assert.equal(matches("10-4-1 COLÓN / BAQUEDANO RB-3, RH-1 https://t.co/B5"),false);
});
test("enlaces múltiples y salto de línea",()=>{
  const text="10-0 CALLE 2 / AV. LOS PINOS B-5, MX-5 y B-9\nhttps://t.co/abc https://t.co/def";
  assert.equal(parseDispatch(text).units,"B-5, MX-5 y B-9");
});

test("encabezado singular y plural con carros exactos, sin duplicados",()=>{
  assert.equal(format({text:"10-0 CALLE 2 / AV. LOS PINOS B-5, MX-5 y B-9"}).split("\n")[0],"*B-5, MX-5 despachados*");
  assert.equal(format({text:"10-0 CALLE / ESQUINA RX-5, RX-5, B-9"}).split("\n")[0],"*RX-5 despachado*");
  assert.equal(format({text:"10-0 CALLE / ESQUINA RB-5, B-50"}).split("\n")[0],"*Despacho*");
  assert.equal(format({text:"REFUERZO mx – 5 y B-2"}).split("\n")[0],"*MX-5 despachado*");
});

test("recinto sin esquina: regresión Estadio CAP",()=>{
  const text="10-3-9 COMPLEJO DEPORTIVO ESTADIO CAP /  RX-5, H-4";
  assert.deepEqual(parseDispatch(text),{key:"10-3-9",street:"COMPLEJO DEPORTIVO ESTADIO CAP",corner:"",units:"RX-5, H-4"});
  assert.equal(format({text}),["*RX-5 despachado*","*CLAVE* : 10-3-9","*Descripción*: PERSONA EN PCR O SIMILAR","*Lugar*: COMPLEJO DEPORTIVO ESTADIO CAP","*Esquina:* No informada","*Comuna*: No informada","*MM*: RX-5, H-4","*Ubicación*: https://www.google.com/maps/search/?api=1&query=COMPLEJO%20DEPORTIVO%20ESTADIO%20CAP%2C%20Chile","_Comuna no informada por la Central; verificar ubicación antes de utilizar el mapa._"].join("\n"));
  assert.equal(parseDispatch(text+" https://t.co/abc").corner,"");
});
test("dirección sin barra y ausencia real de ubicación",()=>{
  const p=parseDispatch("10-0 CALLE COLÓN 1234 B-5, MX-5");
  assert.deepEqual(p,{key:"10-0",street:"CALLE COLÓN 1234",corner:"",units:"B-5, MX-5"});
  for(const text of ["10-3-9 / RX-5, H-4","10-3-9 RX-5, H-4","10-3-9 / / RX-5, H-4","10-3-9 CALLE / ESQUINA / TERCERA RX-5"]){
    assert.equal(parseDispatch(text),null,text);
    assert.ok(!format({text}).includes("google.com"),text);
  }
});

test("comunas explícitas antes y después del material mayor",()=>{
 const cases=[
 ["10-4-1 CALLE / ESQUINA, HUALPEN RX-5, B-9","Hualpén"],
 ["10-4-1 CALLE / ESQUINA RX-5, B-9, HUALPEN","Hualpén"],
 ["10-4-1 CALLE / ESQUINA / HUALPEN RX-5, B-9","Hualpén"],
 ["10-4-1 CALLE / ESQUINA (SAN PEDRO DE LA PAZ) B-5","San Pedro de la Paz"],
 ["10-4-1 RUTA 160 / RX-5, B-9 COMUNA: Coronel","Coronel"],
 ["10-4-1 CALLE / ESQUINA COMUNA: Santiago MX-5","Santiago"],
 ["10-4-1 CALLE / ESQUINA, TALCAHUANO RX-5","Talcahuano"]
 ];
 for(const [text,comuna] of cases){
   assert.equal(parseDispatch(text).comuna,comuna);
   const message=format({text});
   assert.ok(message.includes("*Comuna*: "+comuna));
   assert.ok(decodeURIComponent(message).includes(", "+comuna+", Chile"));
 }
});
test("nombres de calles y autopistas no se confunden con comunas",()=>{
 for(const text of ["10-4-1 TALCAHUANO / 1 PONIENTE RX-5","10-4-1 AV. COLON / CONCEPCION RX-5","10-4-1 AUTOPISTA CONCEPCIÓN-TALCAHUANO / RX-5","10-4-1 CALLE / ESQUINA B-5"]){
   assert.equal(parseDispatch(text).comuna,undefined);
   const message=format({text});
   assert.ok(message.includes("*Comuna*: No informada"));
   assert.ok(!decodeURIComponent(message).includes(", Talcahuano, Chile"));
 }
});
test("comunas contradictorias conservan texto original sin ubicación inventada",()=>{
 const text="10-4-1 CALLE / ESQUINA, HUALPEN RX-5, B-9 COMUNA: Coronel";
 assert.equal(parseDispatch(text),null);
 assert.ok(format({text}).includes(text));
 assert.ok(!format({text}).includes("google.com"));
});

test("regresión real apoyo a Tomé, separa código y CB del enlace",()=>{
 const text="10-12 A 10-3 NOGUEIRA / IGNACIO SERRANO - CB TOMÉ MX-5";
 assert.deepEqual(parseDispatch(text),{key:"10-12",street:"NOGUEIRA",corner:"IGNACIO SERRANO",units:"MX-5",comuna:"Tomé",cuerpo:"Tomé",comunaFuente:"CB",apoyo:"10-3"});
 const msg=format({text});
 assert.ok(msg.includes("*Apoyo*: A 10-3"));
 assert.ok(msg.includes("*Comuna*: Tomé"));
 assert.ok(msg.includes("*CB*: Tomé"));
 assert.ok(msg.includes("https://www.google.com/maps/search/?api=1&query=NOGUEIRA%20y%20IGNACIO%20SERRANO%2C%20Tom%C3%A9%2C%20Chile"));
 assert.ok(msg.includes("Comuna referencial"));
});
test("CB con variantes, sin modificar calles ni unidades",()=>{
 for(const text of ["10-12 A 10-3 CALLE / ESQUINA - C.B. CONCEPCION MX-5","10-12 A 10-3 CALLE / ESQUINA MX-5 - CB CONCEPCION","10-12 A 10-3 CALLE / ESQUINA - CUERPO DE BOMBEROS DE CONCEPCION MX-5"]){
  const p=parseDispatch(text);assert.equal(p.comuna,"Concepción");assert.equal(p.corner,"ESQUINA");assert.equal(p.units,"MX-5");assert.equal(p.comunaFuente,"CB");
 }
});
test("comuna expresamente indicada prevalece sobre CB",()=>{
 const p=parseDispatch("10-12 A 10-3 CALLE / ESQUINA - CB TOMÉ MX-5 COMUNA: Penco");
 assert.equal(p.comuna,"Penco");assert.equal(p.cuerpo,"Tomé");assert.equal(p.comunaFuente,undefined);
});
test("no interpreta CB desconocido como comuna ni elimina código de apoyo fuera de 10-12",()=>{
 const p=parseDispatch("10-4-1 CALLE / ESQUINA - CB DESCONOCIDO RX-5");assert.equal(p.comuna,undefined);
 assert.equal(parseDispatch("10-4-1 A 10-3 CALLE / ESQUINA RX-5").street,"A 10-3 CALLE");
});

test("catálogo CBT: todas las claves visibles, apoyos y alarmas",()=>{
 const {catalog,describeKey}=require("./filter.cjs");
 assert.equal(Object.keys(catalog).length,69);
 for(const [code,description] of Object.entries(catalog)){
   const p=parseDispatch(code+" CALLE / ESQUINA, TOMÉ RX-5, B-9");
   assert.ok(p,code);assert.equal(p.street,"CALLE",code);assert.equal(p.corner,"ESQUINA",code);
   assert.equal(p.comuna,"Tomé",code);assert.equal(p.units,"RX-5, B-9",code);
   assert.equal(describeKey(p.key,p.apoyo),description,code);
   assert.equal(format({text:code+" CALLE / ESQUINA, TOMÉ RX-5, B-9"}).split("\n")[2],"*Descripción*: "+description,code);
   assert.ok(format({text:code+" CALLE / ESQUINA, TOMÉ RX-5, B-9"}).includes("query=CALLE%20y%20ESQUINA"));
 }
});
test("alarma escrita en texto: normaliza variantes sin contaminar dirección",()=>{
 const p=parseDispatch("2da alarma de incendio forestal: CALLE / ESQUINA, HUALPÉN B-5");
 assert.equal(p.key,"2DA ALARMA FORESTAL");assert.equal(p.street,"CALLE");
 assert.equal(p.comuna,"Hualpén");assert.equal(matches("1RA ALARMA DE INCENDIO CALLE / ESQUINA B-50"),false);
 assert.equal(parseDispatch("1RA ALARMA DE INCENDIO RX-5"),null);
 assert.ok(format({text:"1RA ALARMA DE INCENDIO RX-5"}).includes("No determinada"));
});
test("apoyo textual e incendio forestal no se convierten en calles",()=>{
 for(const type of ["INCENDIO","INCENDIO FORESTAL"]){
  const p=parseDispatch("10-12 a "+type+" NOGUEIRA / IGNACIO SERRANO - CB TOMÉ MX-5");
  assert.equal(p.apoyo,type);assert.equal(p.street,"NOGUEIRA");assert.equal(p.comuna,"Tomé");
 }
});
test("claves no catalogadas se preservan, sin inventar clasificación",()=>{
 const {describeKey}=require("./filter.cjs");
 const p=parseDispatch("10-99 CALLE / ESQUINA B-5");assert.equal(p.key,"10-99");
 assert.equal(describeKey(p.key),null);
});

test("INCENDIO es alias de primera alarma estructural y conserva etiqueta de X",()=>{
 const {describeKey}=require("./filter.cjs");
 for(const prefix of ["INCENDIO ","incendio: ","INCENDIO - "]){
   const text=prefix+"CALLE / ESQUINA, TOMÉ B-5, B-9";
   const p=parseDispatch(text);
   assert.equal(p.key,"INCENDIO");
   assert.equal(p.street,"CALLE");
   assert.equal(p.corner,"ESQUINA");
   assert.equal(p.comuna,"Tomé");
   assert.equal(describeKey(p.key),describeKey("1RA ALARMA DE INCENDIO"));
   assert.equal(format({text}).split("\n")[1],"*CLAVE* : INCENDIO");
 }
 assert.equal(parseDispatch("INCENDIO FORESTAL CALLE / ESQUINA B-5").key,"INCENDIO FORESTAL");
 assert.equal(parseDispatch("INCENDIO B-5"),null);
 assert.equal(parseDispatch("10-12 A INCENDIO CALLE / ESQUINA - CB TOMÉ MX-5").apoyo,"INCENDIO");
 assert.equal(parseDispatch("10-12 A INCENDIO FORESTAL CALLE / ESQUINA MX-5").apoyo,"INCENDIO FORESTAL");
 assert.equal(matches("INCENDIO CALLE / ESQUINA B-50"),false);
});

test("INCENDIO FORESTAL es primera alarma forestal y se diferencia de INCENDIO",()=>{
 const {describeKey}=require("./filter.cjs");
 for(const prefix of ["INCENDIO FORESTAL ","incendio forestal: ","INCENDIO FORESTAL - ","INCENDIO  FORESTAL "]){
   const text=prefix+"CALLE / ESQUINA, TOMÉ B-5, B-9";
   const p=parseDispatch(text);
   assert.equal(p.key,"INCENDIO FORESTAL");assert.equal(p.street,"CALLE");assert.equal(p.corner,"ESQUINA");assert.equal(p.comuna,"Tomé");
   assert.equal(describeKey(p.key),describeKey("1RA ALARMA FORESTAL"));
   assert.equal(format({text}).split("\n")[1],"*CLAVE* : INCENDIO FORESTAL");
 }
 assert.equal(parseDispatch("INCENDIO FORESTAL B-5"),null);
 assert.equal(parseDispatch("INCENDIO FORESTAL"),null);
 assert.equal(matches("INCENDIO FORESTAL CALLE / ESQUINA B-50"),false);
 assert.equal(parseDispatch("INCENDIO CALLE / ESQUINA B-5").key,"INCENDIO");
 assert.equal(parseDispatch("10-12 A INCENDIO FORESTAL CALLE / ESQUINA MX-5").apoyo,"INCENDIO FORESTAL");
});

test("nombres completos de alarmas publicados por Central_CBT",()=>{
 const {describeKey}=require("./filter.cjs");
 const pairs=[
 ["SEGUNDA ALARMA DE INCENDIO","2DA ALARMA DE INCENDIO"],
 ["TERCERA ALARMA DE INCENDIO","3RA ALARMA DE INCENDIO"],
 ["CUARTA ALARMA DE INCENDIO","4TA ALARMA DE INCENDIO"],
 ["SEGUNDA ALARMA DE INCENDIO FORESTAL","2DA ALARMA FORESTAL"],
 ["TERCERA ALARMA DE INCENDIO FORESTAL","3RA ALARMA FORESTAL"]
 ];
 for(const [label,code] of pairs){
   for(const prefix of [label+" ",label.toLowerCase()+": ",label+" - ",label.replaceAll(" ","  ")+" "]){
     const text=prefix+"CALLE / ESQUINA, TOMÉ B-5, B-9";
     const p=parseDispatch(text);
     assert.equal(p.key,label);assert.equal(p.street,"CALLE");assert.equal(p.corner,"ESQUINA");assert.equal(p.comuna,"Tomé");
     assert.equal(p.units,"B-5, B-9");assert.equal(describeKey(p.key),describeKey(code));
     assert.equal(format({text}).split("\n")[1],"*CLAVE* : "+label);
     assert.ok(format({text}).includes("query=CALLE%20y%20ESQUINA"));
   }
   assert.equal(parseDispatch(label+" B-5"),null);
   assert.equal(matches(label+" CALLE / ESQUINA B-50"),false);
 }
 assert.equal(parseDispatch("CUARTA ALARMA DE INCENDIO FORESTAL CALLE / ESQUINA B-5"),null);
 assert.equal(parseDispatch("10-12 A INCENDIO FORESTAL CALLE / ESQUINA MX-5").apoyo,"INCENDIO FORESTAL");
});

test("etiqueta CLAVE en códigos numéricos, alarmas y apoyos",()=>{
 for(const [text,key] of [
 ["10-3-9 HOSPITAL LAS HIGUERAS / RX-5","10-3-9"],
 ["SEGUNDA ALARMA DE INCENDIO FORESTAL CALLE DE PRUEBA / ESQUINA DE PRUEBA, TALCAHUANO B-5, B-9","SEGUNDA ALARMA DE INCENDIO FORESTAL"],
 ["10-12 A 10-3 NOGUEIRA / IGNACIO SERRANO - CB TOMÉ MX-5","10-12"]
 ])assert.equal(format({text}).split("\n")[1],"*CLAVE* : "+key);
});

test("formato exacto simulacro HOSPITAL HIGUERAS, descripción debajo de clave",()=>{
 const text="10-15 HOSPITAL HIGUERAS / LOS SAUCES B-8, F-1, F-6, BQ-7, X-4, RX-5";
 assert.equal(format({text}),[
 "*RX-5 despachado*","*CLAVE* : 10-15","*Descripción*: SIMULACRO","*Calle*: HOSPITAL HIGUERAS","*Esquina:* LOS SAUCES","*Comuna*: No informada","*MM*: B-8, F-1, F-6, BQ-7, X-4, RX-5","*Ubicación*: https://www.google.com/maps/search/?api=1&query=HOSPITAL%20HIGUERAS%20y%20LOS%20SAUCES%2C%20Chile","_Comuna no informada por la Central; verificar ubicación antes de utilizar el mapa._"].join("\n"));
});
test("descripciones de las siete alarmas X, apoyos y claves no catalogadas",()=>{
 const {describeKey}=require("./filter.cjs");
 for(const key of ["INCENDIO","INCENDIO FORESTAL","SEGUNDA ALARMA DE INCENDIO","TERCERA ALARMA DE INCENDIO","CUARTA ALARMA DE INCENDIO","SEGUNDA ALARMA DE INCENDIO FORESTAL","TERCERA ALARMA DE INCENDIO FORESTAL"]){
   const description=describeKey(key);
   assert.ok(description);
   assert.equal(format({text:key+" CALLE / ESQUINA B-5"}).split("\n")[2],"*Descripción*: "+description);
 }
 const support=format({text:"10-12 A 10-3 NOGUEIRA / IGNACIO SERRANO - CB TOMÉ MX-5"}).split("\n");
 assert.equal(support[2],"*Descripción*: APOYO A OTRO CUERPO");
 assert.equal(support[3],"*Apoyo*: A 10-3");
 assert.equal(format({text:"10-99 CALLE / ESQUINA B-5"}).split("\n")[2],"*Descripción*: No catalogada");
});

test("SALE: despacho RX-5 con clave y cruce",()=>{
 const text="SALE RX-5 A 10-3-4 ISLA TENQUEHUEN / ISLA ATILIO";
 assert.deepEqual(parseDispatch(text),{key:"10-3-4",street:"ISLA TENQUEHUEN",corner:"ISLA ATILIO",units:"RX-5"});
 const msg=format({text});
 assert.ok(msg.includes("ATROPELLO Y/O CAÍDAS"));
 assert.ok(msg.includes("google.com/maps"));
});
test("SALE: varias unidades y comuna explícita",()=>{
 const p=parseDispatch("SALE B-5, RX-5 A 10-3-4 CALLE / ESQUINA, HUALPÉN");
 assert.equal(p.comuna,"Hualpén");assert.equal(p.units,"B-5, RX-5");
});


test("referencia Copec sin número conserva ambigüedad y no inventa comuna",()=>{
 const m=format({text:"10-3-4 AUTOPISTA CONCEPCIÓN-TALCAHUANO ALTURA COPEC RX-5"});
 assert.ok(m.includes("*Comuna*: No informada"));
 assert.ok(m.includes("Referencia ambigua"));
 assert.ok(decodeURIComponent(m).includes("query=Copec Autopista Concepción-Talcahuano, Gran Concepción, Chile"));
 assert.ok(!m.includes("7001"));
});
test("referencia Copec 7001 explícita identifica Talcahuano sin afirmar punto exacto del incidente",()=>{
 const m=format({text:"10-3-4 AUTOPISTA CONCEPCIÓN-TALCAHUANO ALTURA COPEC 7001 RX-5"});
 assert.ok(m.includes("*Comuna*: Talcahuano"));
 assert.ok(decodeURIComponent(m).includes("query=Copec Autopista Concepción-Talcahuano 7001, Talcahuano, Chile"));
 assert.ok(m.includes("no del punto exacto"));
});
test("referencia Copec 7001 no reemplaza comuna contradictoria informada por Central",()=>{
 const m=format({text:"10-3-4 AUTOPISTA CONCEPCIÓN-TALCAHUANO ALTURA COPEC 7001, HUALPÉN RX-5"});
 assert.ok(m.includes("*Comuna*: Hualpén"));
 assert.ok(!m.includes("*Comuna*: Talcahuano"));
});
