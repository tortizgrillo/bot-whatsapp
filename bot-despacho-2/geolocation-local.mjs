// Confirmed dispatch locations; no inference from the dispatching brigade.
const rows=[
 ["Hualpén","Silesia","Navarra"],
 ["Talcahuano","Las Hortensias","Las Amapolas"],
 ["Talcahuano","Casino Marina del Sol",""],
];
export function addressKey(value){
 return typeof value==="string"?value.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[’']/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim().replace(/^(?:avenida|avda|av|calle|pasaje|pje|psje|pje|psj)\s+/u,"").replace(/\s+/g," "):"";
}
export function intersectionKey(a,b){
 const x=addressKey(a),y=addressKey(b);
 return x&&y&&x!==y?[x,y].sort().join("|"):null;
}
export function confirmedCommune(parsed){
 if(!parsed?.street||parsed.comuna)return null;
 const key=parsed.corner?intersectionKey(parsed.street,parsed.corner):addressKey(parsed.street);
 if(!key)return null;
 const hits=rows.filter(([,a,b])=>Boolean(b)===Boolean(parsed.corner)&&(b?intersectionKey(a,b):addressKey(a))===key);
 const unique=[...new Set(hits.map(r=>r[0]))];
 return unique.length===1?unique[0]:null;
}
// Secondary matching against the existing complete local OSM index. Only
// punctuation and explicit street-type prefixes are normalized, no fuzzy guesses.
export function normalizedIndex(index){
 if(!index)return null;
 const result=new Map();
 for(const [commune,pairs] of Object.entries(index)){
  for(const pair of pairs){
   const fields=pair.split("|");
   if(fields.length!==2)continue;
   const key=intersectionKey(...fields);
   if(!key)continue;
   if(!result.has(key))result.set(key,new Set());
   result.get(key).add(commune);
  }
 }
 return result;
}
export function resolveHybrid(parsed,index,normalized,exact){
 if(!parsed||parsed.comuna)return null;
 const confirmed=confirmedCommune(parsed);
 if(confirmed)return confirmed;
 if(!parsed.corner||!index)return null;
 const key=intersectionKey(parsed.street,parsed.corner);
 if(!key)return null;
 const hits=new Set(normalized?.get(key)||[]);
 const existing=exact(index,parsed.street,parsed.corner);
 if(existing)hits.add(existing);
 return hits.size===1?[...hits][0]:null;
}
