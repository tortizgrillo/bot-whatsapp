const unitPattern = /(?<![\p{L}\p{N}-])(?:RX|MX|B)\s*[-–—]\s*5(?![\p{L}\p{N}-])/iu;
function matches(text) { return typeof text === "string" && unitPattern.test(text); }
function format(post) {
  const date = new Date(post.created_at);
  const time = Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",dateStyle:"short",timeStyle:"short"}).format(date);
  return ["🚨 BOT DESPACHO 2.0",post.text,time && "🕒 Publicación: "+time,"📡 Fuente: https://x.com/Central_CBT/status/"+post.id].filter(Boolean).join("\n\n");
}
module.exports={matches,format};
