const unitPattern = /(?<![\p{L}\p{N}-])(?:RX|MX|B)\s*[-–—]\s*5(?![\p{L}\p{N}-])/iu;
function matches(text){return typeof text==="string"&&unitPattern.test(text);}
function parseDispatch(text){
  const original=typeof text==="string"?text.trim():"";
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
function format(post){
  const original=typeof post?.text==="string"?post.text.trim():"";
  const parsed=parseDispatch(original);
  if(!parsed)return ["*Central*",original,"*Ubicación*: No determinada; revisar despacho original."].filter(Boolean).join("\n");
  const {key,street,corner,units}=parsed;
  const comuna="Talcahuano";
  const query=street+" y "+corner+", "+comuna+", Chile";
  const map="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(query);
  return ["*Central*",key,"*Calle*: "+street,"*Esquina:* "+corner,"*Comuna*: "+comuna,"*MM*: "+units,"*Ubicación*: "+map].join("\n");
}
module.exports={matches,format,parseDispatch};
