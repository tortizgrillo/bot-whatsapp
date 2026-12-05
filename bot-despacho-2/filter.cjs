const unitPattern = /(?<![\p{L}\p{N}-])(?:RX|MX|B)\s*[-–—]\s*5(?![\p{L}\p{N}-])/iu;
function cleanText(text){
  if(typeof text!=="string")return "";
  return text.trim().replace(/(?:\s+https?:\/\/t\.co\/[A-Za-z0-9]+[.,;]?\s*)+$/iu,"").trim();
}
function matches(text){return unitPattern.test(cleanText(text));}
function parseDispatch(text){
  const original=cleanText(text);
  const header=/^(\d{1,3}-\d{1,3}(?:-\d{1,3})?)\s+([\s\S]+)$/.exec(original);
  if(!header)return null;
  const body=header[2].trim();
  const unit="[A-ZÁÉÍÓÚÑ]{1,8}\\s*[-–—]\\s*\\d{1,4}[A-Z]?(?:-\\d+)?";
  const list=new RegExp("(?:^|\\s)("+unit+"(?:\\s*(?:[,;]|\\by\\b|&)\\s*"+unit+")*)\\s*[.]?$","iu").exec(body);
  if(!list)return null;
  const address=body.slice(0,list.index).trim();
  const parts=address.split(/\s*\/\s*/u).map(p=>p.trim());
  if(parts.length>2||!parts[0]||! /\p{L}/u.test(parts[0]))return null;
  const street=parts[0],corner=parts[1]||"";
  return {key:header[1],street,corner,units:list[1].trim()};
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
  const comuna="Talcahuano";
  const query=street+(corner?" y "+corner:"")+", "+comuna+", Chile";
  const map="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(query);
  return [title,key,(corner?"*Calle*: ":"*Lugar*: ")+street,"*Esquina:* "+(corner||"No informada"),"*Comuna*: "+comuna,"*MM*: "+units,"*Ubicación*: "+map].join("\n");
}
module.exports={matches,format,parseDispatch,filteredUnits};
