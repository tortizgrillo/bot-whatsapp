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

const catalog=Object.freeze({
  "0-11": "CUBRIR SECTOR",
  "10-0-1": "INCENDIO DE CASA HABITACIÓN DE 3 O MENOS NIVELES.",
  "10-0-2": "INCENDIO DE EDIFICIO (4 O MÁS NIVELES)",
  "10-0-3": "INCENDIO EN LUGAR DE GRAN AFLUENCIA DE PÚBLICO (MALL, CINES, SUPERMERCADOS, COLEGIOS, UNIVERSIDADES, ETC)",
  "10-0-4": "INCENDIO EN SECTOR DE ALTO RIESGO (TOMAS, POBLACIONES)",
  "10-0-5": "INCENDIO EN INDUSTRIA",
  "10-10": "REBROTE DE INCENDIO",
  "10-11": "EMERGENCIA AEROPORTUARIA (AVISADA POR AEROPUERTO)",
  "10-1-1": "INCENDIO EN VEHÍCULO MENOR",
  "10-1-2": "INCENDIO EN VEHÍCULO MAYOR",
  "10-1-3": "INCENDIO EN VEHÍCULO ELÉCTRICO",
  "10-13": "ATENTADO TERRORISTA",
  "10-14": "CAÍDA DE AERONAVE EN SECTOR URBANO",
  "10-15": "SIMULACRO",
  "10-16": "DERRUMBE O ALUVIÓN",
  "10-17-1": "INUNDACIÓN",
  "10-17-2": "VOLADURA DE TECHUMBRE",
  "10-18-1": "EMERGENCIA MARÍTIMA (INCENDIO EN EMBARCACIÓN)",
  "10-18-2": "EMERGENCIA MARÍTIMA (EMERGENCIA QUE, NO SIENDO INCENDIO, AFECTA UNA EMBARCACIÓN TAL COMO INUNDACIÓN, DERRAME, ETC)",
  "10-2-1": "INCENDIO DE PASTIZAL EN SECTOR URBANO",
  "10-2-2": "INCENDIO FORESTAL DE INTERFAZ",
  "10-2-3": "INCENDIO FORESTAL (SECTOR DE ALTO RIESGO, BOSQUE NATIVO O PLANTACIÓN)",
  "10-3-1": "PERSONAS ENCERRADAS EN ASCENSOR O CASA HABITACIÓN",
  "10-3-2": "RESCATE EN DESNIVEL (LADERA DE CERRO, ACANTILADOS, ROQUERÍOS, ETC)",
  "10-3-3": "RESCATE EN RÍOS O CURSOS DE AGUA",
  "10-3-4": "ATROPELLO Y/O CAÍDAS",
  "10-3-5": "RESCATE EN ALTURA (RIESGO DE CAÍDA SOBRE 3 PISOS O INTENTO DE SUICIDIO)",
  "10-3-6": "RESCATE EN ESPACIOS CONFINADOS (TUBERÍAS, SHAFT, DUCTOS Y/O ZANJAS)",
  "10-3-7": "RESCATE EN ESTRUCTURAS COLAPSADAS (LOZAS, EDIFICACIONES, CONSTRUCCIONES Y/O TIERRA)",
  "10-3-8": "PERSONA ENCERRADA EN CASA (INCONSCIENTE)",
  "10-3-9": "PERSONA EN PCR O SIMILAR",
  "10-3-10": "LLAMADO A OTROS RESCATES NO CLASIFICADOS O APOYO A SAMU EN MOVIMIENTO DE PACIENTE",
  "10-4-1": "ACCIDENTE VEHÍCULAR MENOR (MÁXIMO 4 PERSONAS LESIONADAS)",
  "10-4-2": "ACCIDENTE VEHÍCULAR MAYOR (CHOQUE, COLISIÓN O VOLCAMIENTO DE VEHÍCULOS MENORES CON 5 O MÁS PERSONAS LESIONADAS, 2 ATRAPADOS O FURGÓN ESCOLAR, MICROBUS)",
  "10-4-3": "ACCIDENTE VEHICULAR MAYOR (CHOQUE, COLISIÓN O VOLCAMIENTO DE 2 O MÁS MICROBUSES, CAMIÓN. CHOQUE O COLISIÓN DE VEHÍCULO DE CUALQUIER TIPO FERROCARRIL)",
  "10-5-1": "DERRAME DE HIDROCARBUROS",
  "10-5-2": "FUGA DE GAS O DERRAME DE SUSTANCIA DESCONOCIDA O CONOCIDA",
  "10-5-3": "ACCIDENTE VEHICULAR HAZMAT (CHOQUE, COLISIÓN O VOLCAMIENTO DE VEHÍCULO QUE TRANSPORTA ALGÚN MATERIAL PELIGROSO)",
  "10-6-1": "FUGA DE GAS INFLAMABLE (INTERIOR CASA HABITACIÓN O EDIFICIO)",
  "10-6-2": "FUGA DE GAS INFLAMABLE EN VÍA PÚBLICA (LÍNEAS DE DISTRIBUCIÓN)",
  "10-6-3": "FUGA DE GAS INFLAMABLE EN LUGAR DE GRAN AFLUENCIA DE PÚBLICO (CINES, MALL, HOSPITALES, COLEGIOS, ETC)",
  "10-7": "EMERGENCIA ELÉCTRICA",
  "10-8": "EMERGENCIAS MENORES NO CLASIFICADAS",
  "10-9": "OTROS SERVICIOS",
  "1RA ALARMA DE INCENDIO": "ALARMA DE INCENDIO ESTRUCTURAL",
  "1RA ALARMA FORESTAL": "PRIMERA ALARMA DE INCENDIO FORESTAL",
  "2DA ALARMA DE INCENDIO": "SEGUNDA ALARMA DE INCENDIO ESTRUCTURAL",
  "2DA ALARMA FORESTAL": "SEGUNDA ALARMA DE INCENDIO FORESTAL",
  "3RA ALARMA DE INCENDIO": "TERCERA ALARMA DE INCENDIO ESTRUCTURAL",
  "3RA ALARMA FORESTAL": "TERCERA ALARMA DE INCENDIO FORESTAL",
  "4TA ALARMA DE INCENDIO": "CUARTA ALARMA DE INCENDIO ESTRUCTURAL",
  "10-12 A 0-11": "APOYO A OTRO CUERPO",
  "10-12 A 10-0": "APOYO A OTRO CUERPO",
  "10-12 A 10-0-0": "APOYO A OTRO CUERPO (MÉCANICA)",
  "10-12 A 10-1": "APOYO A OTRO CUERPO",
  "10-12 A 10-11": "APOYO A OTRO CUERPO",
  "10-12 A 10-13": "APOYO A OTRO CUERPO",
  "10-12 A 10-17": "APOYO A OTRO CUERPO",
  "10-12 A 10-18": "APOYO A OTRO CUERPO",
  "10-12 A 10-2": "APOYO A OTRO CUERPO",
  "10-12 A 10-3": "APOYO A OTRO CUERPO",
  "10-12 A 10-4": "APOYO A OTRO CUERPO",
  "10-12 A 10-5": "APOYO A OTRO CUERPO",
  "10-12 A 10-6": "APOYO A OTRO CUERPO",
  "10-12 A 10-7": "APOYO A OTRO CUERPO",
  "10-12 A 10-8": "APOYO A OTRO CUERPO",
  "10-12 A 10-9": "APOYO A OTRO CUERPO",
  "10-12 A INCENDIO": "APOYO A OTRO CUERPO",
  "10-12 A INCENDIO FORESTAL": "APOYO A OTRO CUERPO"
});
const variants=Object.freeze({"10-0-1":["INCENDIO DE CASA HABITACIÓN DE 3 O MENOS NIVELES. (BRISAS DEL SOL)"]});
const xAlarmAliases=Object.freeze({
  "INCENDIO": "1RA ALARMA DE INCENDIO",
  "INCENDIO FORESTAL": "1RA ALARMA FORESTAL",
  "SEGUNDA ALARMA DE INCENDIO": "2DA ALARMA DE INCENDIO",
  "TERCERA ALARMA DE INCENDIO": "3RA ALARMA DE INCENDIO",
  "CUARTA ALARMA DE INCENDIO": "4TA ALARMA DE INCENDIO",
  "SEGUNDA ALARMA DE INCENDIO FORESTAL": "2DA ALARMA FORESTAL",
  "TERCERA ALARMA DE INCENDIO FORESTAL": "3RA ALARMA FORESTAL"
});
function describeKey(key,apoyo){
  const full=(key+(apoyo?" A "+apoyo:"")).toUpperCase().replace(/\s+/gu," ");
  if(Object.hasOwn(xAlarmAliases,full))return catalog[xAlarmAliases[full]];
  return Object.hasOwn(catalog,full)?catalog[full]:null;
}
function readHeader(value){
  // Only interpret a complete header; unknown numeric keys remain forward-compatible.
  const alarm=/^((?:1RA|2DA|3RA)\s+ALARMA\s+(?:DE\s+INCENDIO\s+FORESTAL|FORESTAL|DE\s+INCENDIO)|4TA\s+ALARMA\s+DE\s+INCENDIO)(?:\s*[:;]\s*|\s+[-–—]\s+|\s+)([\s\S]+)$/iu.exec(value);
  if(alarm){
    const key=alarm[1].toUpperCase().replace(/\s+/gu," ").replace("ALARMA DE INCENDIO FORESTAL","ALARMA FORESTAL");
    if(!Object.hasOwn(catalog,key))return null;
    return [alarm[0],key,alarm[2]];
  }
  // Official X word forms, ordered longest-first. Exclude unsupported
  // forestal variants from the shorter structural prefix.
  const written=/^((?:SEGUNDA|TERCERA)\s+ALARMA\s+DE\s+INCENDIO\s+FORESTAL|(?:SEGUNDA|TERCERA|CUARTA)\s+ALARMA\s+DE\s+INCENDIO(?!\s+FORESTAL\b))(?:\s*[:;]\s*|\s+[-–—]\s+|\s+)([\s\S]+)$/iu.exec(value);
  if(written){
    const key=written[1].toUpperCase().replace(/\s+/gu," ");
    if(!Object.hasOwn(xAlarmAliases,key))return null;
    return [written[0],key,written[2]];
  }
  // Match the longer alias first; never treat FORESTAL as an address prefix.
  const fire=/^(INCENDIO\s+FORESTAL|INCENDIO(?!\s+FORESTAL\b))(?:\s*[:;]\s*|\s+[-–—]\s+|\s+)([\s\S]+)$/iu.exec(value);
  if(fire)return [fire[0],fire[1].toUpperCase().replace(/\s+/gu," "),fire[2]];
  return /^(\d{1,3}-\d{1,3}(?:-\d{1,3})?)(?:\s*[:;]\s*|\s+[-–—]\s+|\s+)([\s\S]+)$/.exec(value);
}
function parseDispatch(text){
  const original=cleanText(text);
  // Alternate dispatch syntax: SALE <units> A <key> <address>.
  const departure=/^SALE\s+([A-ZÁÉÍÓÚÑ]{1,8}\s*[-–—]\s*\d{1,4}[A-Z]?(?:-\d+)?(?:\s*(?:[,;]|\by\b|&)\s*[A-ZÁÉÍÓÚÑ]{1,8}\s*[-–—]\s*\d{1,4}[A-Z]?(?:-\d+)?)*)\s+A\s+(.+)$/iu.exec(original);
  if(departure){
    const header=readHeader(departure[2]);
    if(!header)return null;
    return parseDispatch(departure[2]+" "+departure[1]);
  }
  const header=readHeader(original);
  if(!header)return null;
  let body=header[2].trim();
  let apoyo=null;
  const support=header[1]==="10-12"&&/^A\s+(INCENDIO\s+FORESTAL|INCENDIO|\d{1,3}-\d{1,3}(?:-\d{1,3})?)(?:\s*[:;]\s*|\s+[-–—]\s+|\s+)/iu.exec(body);
  if(support){apoyo=support[1].toUpperCase().replace(/\s+/gu," ");body=body.slice(support[0].length);}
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
function format(post,inferredCommune=null,point=null){
  const original=cleanText(post?.text);
  const parsed=parseDispatch(original);
  const selected=filteredUnits(parsed?.units||original);
  const title=selected.length?"*"+selected.join(", ")+" "+(selected.length===1?"despachado":"despachados")+"*":"*Despacho*";
  if(!parsed)return [title,original,"*Ubicación*: No determinada; revisar despacho original."].filter(Boolean).join("\n");
  const {key,street,corner,units}=parsed;
  // Landmark references are not exact incident coordinates. Never choose a
  // station for an unqualified "altura Copec" on this multi-station corridor.
  const roadKey=norm(street).replace(/[-–—]+/gu," ").replace(/\s+/gu," ");
  const copecGeneric=!corner&&roadKey==="autopista concepcion talcahuano altura copec";
  const copec7001=!corner&&parsed.comunaFuente!=="CB"&&(!parsed.comuna||parsed.comuna==="Talcahuano")&&/^(?:autopista concepcion talcahuano (?:altura )?copec (?:n[°º.]? )?7001|copec autopista concepcion talcahuano (?:n[°º.]? )?7001|autopista concepcion talcahuano 7001 (?:altura )?copec)$/u.test(roadKey);
  const inferred=!parsed.comuna&&typeof inferredCommune==="string"?lookup.get(norm(inferredCommune)):null;
  const comuna=parsed.comuna||(copec7001?"Talcahuano":inferred)||"No informada";
  const query=copec7001?"Copec Autopista Concepción-Talcahuano 7001, Talcahuano, Chile":copecGeneric?"Copec Autopista Concepción-Talcahuano, "+(parsed.comuna?parsed.comuna+", ":"")+"Gran Concepción, Chile":street+(corner?" y "+corner:"")+((parsed.comuna||inferred)?", "+comuna:"")+", Chile";
  const exact=point&&corner&&parsed.comunaFuente!=="CB"&&point.comuna===comuna&&Number.isFinite(point.lat)&&Number.isFinite(point.lon)&&point.lat>=-38&&point.lat<=-35&&point.lon>=-74&&point.lon<=-71;
  const map="https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(exact?point.lat+","+point.lon:query);
  return [title,"*CLAVE* : "+key,"*Descripción*: "+(describeKey(key,parsed.apoyo)||"No catalogada"),...(parsed.apoyo?["*Apoyo*: A "+parsed.apoyo]:[]),(corner?"*Calle*: ":"*Lugar*: ")+street,"*Esquina:* "+(corner||"No informada"),"*Comuna*: "+comuna,...(parsed.cuerpo?["*CB*: "+parsed.cuerpo]:[]),"*MM*: "+units,"*Ubicación*: "+map,...(copecGeneric?["_Referencia ambigua: hay varias estaciones Copec en el sector; confirmar con la Central._"]:copec7001?["_Mapa de la estación de referencia, no del punto exacto de la emergencia._"]:parsed.comunaFuente==="CB"?["_Comuna referencial según CB indicado; verificar ubicación antes de utilizar el mapa._"]:parsed.comuna?[]:inferred?[]:["_Comuna no informada por la Central; verificar ubicación antes de utilizar el mapa._"])].join("\n");
}
// Strictly recognize alarm headers and the monitored units in the dispatched list.
function isAlarmDispatch(text){
  const original=cleanText(text),parsedDeparture=/^SALE\s/iu.test(original)?parseDispatch(original):null,header=readHeader(original);
  if(parsedDeparture)return (Object.hasOwn(xAlarmAliases,parsedDeparture.key)||/^(?:1RA|2DA|3RA|4TA) ALARMA /.test(parsedDeparture.key))&&filteredUnits(parsedDeparture.units).length>0;
  if(!header)return false;
  const key=header[1];
  if(!Object.hasOwn(xAlarmAliases,key)&&!(Object.hasOwn(catalog,key)&&/^(?:1RA|2DA|3RA|4TA) ALARMA /.test(key)))return false;
  const parsed=parseDispatch(original);
  if(parsed)return filteredUnits(parsed.units).length>0;
  // Preserve alarms with no parseable address, but only if the final unit list is explicit.
  const unit="[A-ZÁÉÍÓÚÑ]{1,8}\\s*[-–—]\\s*\\d{1,4}[A-Z]?(?:-\\d+)?";
  const tail=new RegExp("(?:^|\\s)("+unit+"(?:\\s*(?:[,;]|\\by\\b|&)\\s*"+unit+")*)\\s*[.]?$","iu").exec(header[2].trim());
  return Boolean(tail&&filteredUnits(tail[1]).length);
}
module.exports={matches,format,parseDispatch,filteredUnits,describeKey,catalog,variants,isAlarmDispatch};
