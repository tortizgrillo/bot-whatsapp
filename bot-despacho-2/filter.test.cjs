const {test}=require("node:test");
const assert=require("node:assert/strict");
const {matches,format}=require("./filter.cjs");
test("carros exactos y variantes",()=>{
  for(const s of ["B-5","RX-5, B-2","MX - 5","b–5","(B-5)","B-1 y RX-5"]) assert.equal(matches(s),true,s);
  for(const s of ["B-50","RX-55","AB-5","RB-5","B-2","MX-51","RX-5A","RX-5-1",""]) assert.equal(matches(s),false,s);
});
test("conserva mensaje completo y fuente",()=>{
  const p={id:"123",text:"PRUEBA B-5 y B-2",created_at:"2026-12-04T15:00:00Z"};
  const m=format(p); assert.ok(m.includes(p.text)); assert.ok(m.includes("/status/123"));
});
