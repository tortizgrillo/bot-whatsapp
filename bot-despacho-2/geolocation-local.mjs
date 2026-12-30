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

// Curated reference catalog: exact aliases, never generic facility categories.
const landmarks=[
 ["Talcahuano",["mall plaza el trebol","mallplaza el trebol","mall plaza trebol","mallplaza trebol"]],
 ["Talcahuano",["casino marina del sol"]],
 ["Talcahuano",["brisas del sol"]],
];
function landmarkCommune(value){
 const key=addressKey(value);
 const hits=landmarks.filter(([,aliases])=>aliases.includes(key));
 const communes=new Set(hits.map(([c])=>c));
 return communes.size===1?[...communes][0]:null;
}
export function contextualCommune(parsed){
 if(!parsed?.street||parsed.comuna||parsed.corner)return null;
 const key=addressKey(parsed.street);
 const direct=landmarkCommune(key);
 if(direct)return direct;
 // Require an entire known reference after an explicit contextual marker.
 // Unknown suffixes, multiple references, and ambiguous routes stay unresolved.
 const match=/^(.*?)\b(?:altura(?:\s+(?:de|del|a la))?|frente\s+(?:a|al)|sector)\s+(.+)$/u.exec(key);
 if(!match)return null;
 const prefix=match[1].trim(),reference=match[2].replace(/^(?:el|la)\s+/u,"");
 const candidate=landmarkCommune(reference);
 if(!candidate)return null;
 // Only the verified motorway corridor or a standalone reference is accepted.
 // A named but unverified road is not proof that its location shares a commune.
 if(prefix&&!/^(?:autopista concepcion talcahuano|autopista talcahuano concepcion)$/u.test(prefix))return null;
 return candidate;
}

export function confirmedCommune(parsed){
 if(!parsed?.street||parsed.comuna)return null;
 const key=parsed.corner?intersectionKey(parsed.street,parsed.corner):addressKey(parsed.street);
 if(!key)return null;
 const hits=rows.filter(([,a,b])=>Boolean(b)===Boolean(parsed.corner)&&(b?intersectionKey(a,b):addressKey(a))===key);
 const unique=[...new Set(hits.map(r=>r[0]))];
 return unique.length===1?unique[0]:unique.length===0?contextualCommune(parsed):null;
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
