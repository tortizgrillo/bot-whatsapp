const test=require("node:test");const assert=require("node:assert/strict");const {orderedPosts,readWeb}=require("./x-web-source.cjs");
const p=(id,text="B-5")=>({id:String(id),text,created_at:"2026-12-04T16:00:00Z",incomplete:false});
test("inicio no reenvía histórico",()=>assert.deepEqual(orderedPosts([p(4),p(3)],null),{baseline:"4",posts:[]}));
test("ordena y elimina duplicados",()=>assert.deepEqual(orderedPosts([p(6),p(4),p(5),p(5)],"4").posts.map(x=>x.id),["5","6"]));
test("sin punto de continuidad pausa",()=>assert.throws(()=>orderedPosts([p(6)],"4"),/atraso/));
test("publicación truncada nueva pausa",()=>assert.throws(()=>orderedPosts([p(4),{...p(5),incomplete:true}],"4"),/incompleta/));
test("lectura vacía pausa",()=>assert.throws(()=>orderedPosts([],"4"),/verificables/));
test("no usa navegador sin autorización",async()=>assert.rejects(readWeb(null,null,{}),/autorización/));
test("datos contradictorios pausa",()=>assert.throws(()=>orderedPosts([p(4),p(5),p(5,"MX-5")],"4"),/contradictorios/));
