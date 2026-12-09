const unitPattern = /(?<![\p{L}\p{N}-])(?:RX|MX|B)\s*[-–—]\s*5(?![\p{L}\p{N}-])/iu;
function cleanText(text){
  if(typeof text!=="string")return "";
  return text.trim().replace(/(?:\s+https?:\/\/t\.co\/[A-Za-z0-9]+[.,;]?\s*)+$/iu,"").trim();
}
function matches(text){return unitPattern.test(cleanText(text));}
// No commune is assumed from a street name or from the dispatching account.
const names=["Talcahuano","Hualpén","Concepción","Chiguayante","San Pedro de la Paz","Coronel","Lota","Penco","Tomé","Hualqui","Santa Juana","Florida","Arauco","Curanilahue","Lebu","Los Álamos","Cañete","Contulmo","Tirúa","Los Ángeles","Cabrero","Yumbel","Yungay","Chillán","Chillán Viejo","Bulnes","Quillón","Coelemu","Quirihue","San Carlos","Santa Bárbara","Mulchén","Nacimiento","Negrete","Laja","San Rosendo","Quilleco","Antuco","Tucapel","Alto Biobío","Quilaco"];
const norm=s=>s.normalize("NFD").replace(/\p{M}/gu,"").trim().replace(/\s+/gu," ").toLowerCase();
const lookup=new Map(names.map(n=>[norm(n),n]));
function extractCommune(value){
  const text=value.trim();
  const explicit=/(?:^|[\s,;/(])comuna(?:\s+de\s+|\s*[:=]\s*)([\p{L}][\p{L} .’'-]{0,60})\)?\s*$/iu.exec(text);
  if(explicit){
    const name=explicit[1].trim().replace(/\.$/,"");
    return {text:text.slice(0,explicit.index).replace(/[\s,;]+$/u,"").trim(),comuna:lookup.get(norm(name))||name};
  }
  for(const [kind,pattern] of [["paren",/\(([^()]+)\)\s*$/u],["comma",/[,;]\s*([^,;()/]+)\s*$/u],["slash",/\/\s*([^/]+)\s*$/u]]){
    const match=pattern.exec(text);
    if(!match)continue;
    const name=lookup.get(norm(match[1]));
    const prefix=text.slice(0,match.index).trim();
    if(name&&(kind!=="slash"||prefix.includes("/")))return {text:prefix,comuna:name};
  }
  return {text,comuna:null};
}
// A named fire brigade is a locality hint, not verified coordinates.
function extractBrigade(value){
  const text=value.trim();
  const match=/(?:^|\s+[-–—]\s*|[,;]\s*|\s+)(?:C\.?\s*B\.?|CUERPO\s+DE\s+BOMBEROS)(?:\s+DE)?\s+([\p{L}][\p{L} .’'-]{0,60})\s*$/iu.exec(text);
  if(!match)return {text,cuerpo:null};
  const name=match[1].trim().replace(/\.$/,"");
  const comuna=lookup.get(norm(name));
  if(!comuna)return {text,cuerpo:null};
  return {text:text.slice(0,match.index).trim(),cuerpo:comuna};
}
function parseDispatch(text){
  const original=cleanText(text);
  const header=/^(\d{1,3}-\d{1,3}(?:-\d{1,3})?)\s+([\s\S]+)$/.exec(original);
  if(!header)return null;
  let body=header[2].trim();
  let apoyo=null;
  const support=header[1]==="10-12"&&/^A\s+(\d{1,3}-\d{1,3}(?:-\d{1,3})?)\s+/iu.exec(body);
  if(support){apoyo=support[1];body=body.slice(support[0].length);}
  const unit="[A-ZÁÉÍÓÚÑ]{1,8}\\s*[-–—]\\s*\\d{1,4}[A-Z]?(?:-\\d+)?";
  const unitRegex=new RegExp("(?:^|\\s)("+unit+"(?:\\s*(?:[,;]|\\by\\b|&)\\s*"+unit+")*)\\s*[.]?$","iu");
  let list=unitRegex.exec(body),trailingCommune=null,trailingBrigade=null;
  if(!list){
    const tail=extractCommune(body);
    const brigade=extractBrigade(tail.text);
    if(tail.comuna||brigade.cuerpo){body=brigade.text;list=unitRegex.exec(body);trailingCommune=tail.comuna;trailingBrigade=brigade.cuerpo;}
  }
  if(!list)return null;
  const rawAddress=body.slice(0,list.index).trim();
  const before=extractCommune(rawAddress);
  const brigade=extractBrigade(before.text);
  const extra=extractCommune(brigade.text);
  const explicit=[before.comuna,extra.comuna,trailingCommune].filter(Boolean);
  if(new Set(explicit.map(norm)).size>1)return null;
  if(brigade.cuerpo&&trailingBrigade&&brigade.cuerpo!==trailingBrigade)return null;
  const cuerpo=brigade.cuerpo||trailingBrigade;
  const comuna=explicit[0]||cuerpo;
  const address=extra.text;
  const parts=address.split(/\s*\/\s*/u).map(p=>p.trim());
  if(parts.length>2||!parts[0]||! /\p{L}/u.test(parts[0]))return null;
  const street=parts[0],corner=parts[1]||"";
  return {key:header[1],street,corner,units:list[1].trim(),...(comuna?{comuna}:{}),...(cuerpo?{cuerpo}:{}),...(cuerpo&&!explicit.length?{comunaFuente:"CB"}:{}),...(apoyo?{apoyo}:{})};
}
function filteredUnits(text){
  const found=cleanText(text).match(new RegExp(unitPattern.source,"giu"))||[];
  return [...new Set(found.map(unit=>unit.toUpperCase().replace(/\s+/gu,"").replace(/[–—]/gu,"-")))];
}
function format(post){
  const original=cleanText(post?.text);
  const parsed=parseDispatch(original);
  const selected=filteredUnits(parsed?.units||original);
  const title=selected.length?"*"+selected.join(", ")+" "+(selected.length===1?"despachado":"despachados")+"*":"*Despacho*";
  if(!parsed)return [title,original,"*Ubicación*: No determinada; revisar despacho original."].filter(Boolean).join("\n");
  const {key,street,corner,units}=parsed;
  const comuna=parsed.comuna||"No informada";
  const query=street+(corner?" y "+corner:"")+(parsed.comuna?", "+parsed.comuna:"")+", Chile";
  const map="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(query);
  return [title,key,...(parsed.apoyo?["*Apoyo*: A "+parsed.apoyo]:[]),(corner?"*Calle*: ":"*Lugar*: ")+street,"*Esquina:* "+(corner||"No informada"),"*Comuna*: "+comuna,...(parsed.cuerpo?["*CB*: "+parsed.cuerpo]:[]),"*MM*: "+units,"*Ubicación*: "+map,...(parsed.comunaFuente==="CB"?["_Comuna referencial según CB indicado; verificar ubicación antes de utilizar el mapa._"]:parsed.comuna?[]:["_Comuna no informada por la Central; verificar ubicación antes de utilizar el mapa._"])].join("\n");
}
module.exports={matches,format,parseDispatch,filteredUnits};
