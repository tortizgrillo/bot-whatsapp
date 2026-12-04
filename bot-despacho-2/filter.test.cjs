const {test}=require("node:test");
const assert=require("node:assert/strict");
const {matches,format,parseDispatch}=require("./filter.cjs");
test("carros exactos y variantes",()=>{
  for(const s of ["B-5","RX-5, B-2","MX - 5","b–5","(B-5)","B-1 y RX-5"]) assert.equal(matches(s),true,s);
  for(const s of ["B-50","RX-55","AB-5","RB-5","B-2","MX-51","RX-5A","RX-5-1",""]) assert.equal(matches(s),false,s);
});
test("formato solicitado y enlace de ubicación",()=>{
  const m=format({text:"10-0-1 TALCAHUANO / 1 PONIENTE RX-5, B-9"});
  assert.equal(m,["*Central RX-5 despachado*","10-0-1","*Calle*: TALCAHUANO","*Esquina:* 1 PONIENTE","*Comuna*: Talcahuano","*MM*: RX-5, B-9","*Ubicación*: https://www.google.com/maps/search/?api=1&query=TALCAHUANO%20y%201%20PONIENTE%2C%20Talcahuano%2C%20Chile"].join("\n"));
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
  assert.equal(format({text}),["*Central RX-5 despachado*","10-3-9","*Calle*: TALCAHUANO","*Esquina:* 1 PONIENTE","*Comuna*: Talcahuano","*MM*: RX-5, B-9","*Ubicación*: https://www.google.com/maps/search/?api=1&query=TALCAHUANO%20y%201%20PONIENTE%2C%20Talcahuano%2C%20Chile"].join("\n"));
  assert.equal(matches("10-4-1 COLÓN / BAQUEDANO RB-3, RH-1 https://t.co/B5"),false);
});
test("enlaces múltiples y salto de línea",()=>{
  const text="10-0 CALLE 2 / AV. LOS PINOS B-5, MX-5 y B-9\nhttps://t.co/abc https://t.co/def";
  assert.equal(parseDispatch(text).units,"B-5, MX-5 y B-9");
});

test("encabezado singular y plural con carros exactos, sin duplicados",()=>{
  assert.equal(format({text:"10-0 CALLE 2 / AV. LOS PINOS B-5, MX-5 y B-9"}).split("\n")[0],"*Central B-5, MX-5 despachados*");
  assert.equal(format({text:"10-0 CALLE / ESQUINA RX-5, RX-5, B-9"}).split("\n")[0],"*Central RX-5 despachado*");
  assert.equal(format({text:"10-0 CALLE / ESQUINA RB-5, B-50"}).split("\n")[0],"*Central*");
  assert.equal(format({text:"REFUERZO mx – 5 y B-2"}).split("\n")[0],"*Central MX-5 despachado*");
});
