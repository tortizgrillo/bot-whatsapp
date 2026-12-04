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
  const parts=address.split(/\s*\/\s*/u);
  if(parts.length!==2||parts.some(p=>!p.trim()))return null;
  return {key:header[1],street:parts[0].trim(),corner:parts[1].trim(),units:list[1].trim()};
}
function filteredUnits(text){
  const found=cleanText(text).match(new RegExp(unitPattern.source,"giu"))||[];
  return [...new Set(found.map(unit=>unit.toUpperCase().replace(/\s+/gu,"").replace(/[–—]/gu,"-")))];
}
function format(post){
  const original=cleanText(post?.text);
  const parsed=parseDispatch(original);
  const selected=filteredUnits(parsed?.units||original);
  const title=selected.length?"*Central "+selected.join(", ")+" "+(selected.length===1?"despachado":"despachados")+"*":"*Central*";
  if(!parsed)return [title,original,"*Ubicación*: No determinada; revisar despacho original."].filter(Boolean).join("\n");
  const {key,street,corner,units}=parsed;
  const comuna="Talcahuano";
  const query=street+" y "+corner+", "+comuna+", Chile";
  const map="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(query);
  return [title,key,"*Calle*: "+street,"*Esquina:* "+corner,"*Comuna*: "+comuna,"*MM*: "+units,"*Ubicación*: "+map].join("\n");
}
module.exports={matches,format,parseDispatch,filteredUnits};
