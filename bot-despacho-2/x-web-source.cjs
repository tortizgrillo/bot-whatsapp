// Optional website source. Enable only with X's authorization.
// Uses an isolated temporary browser context; no credentials or WhatsApp storage are shared.
function pause(message){const e=new Error(message);e.pause=true;return e;}
function orderedPosts(rows,sinceId){
  if(!Array.isArray(rows)||!rows.length)throw pause("X web: no hay publicaciones verificables");
  const byId=new Map();
  for(const p of rows){
    if(!p||!/^\d{1,25}$/.test(p.id)||!Number.isFinite(Date.parse(p.created_at)))throw pause("X web: publicación no verificable");
    if(p.incomplete&&(!sinceId||BigInt(p.id)>BigInt(sinceId)))throw pause("X web: publicación nueva incompleta");
    if(!p.incomplete&&typeof p.text!=="string")throw pause("X web: texto no verificable");
    const prev=byId.get(p.id);
    if(prev&&prev.text!==p.text)throw pause("X web: datos contradictorios");
    byId.set(p.id,p);
  }
  const sorted=[...byId.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1);
  // First read establishes a baseline: never resend old dispatches.
  if(!sinceId)return {baseline:sorted.at(-1).id,posts:[]};
  if(!byId.has(sinceId))throw pause("X web: no se encontró el último ID; posible atraso, revisión manual");
  return {baseline:null,posts:sorted.filter(p=>BigInt(p.id)>BigInt(sinceId))};
}
async function readWeb(browser,sinceId,env=process.env){
  if(env.X_AUTHORIZED_WEB_READ!=="true")throw pause("Lectura web desactivada: requiere autorización de X");
  if(!browser?.createBrowserContext)throw pause("Navegador sin contexto aislado disponible");
  const context=await browser.createBrowserContext();
  try{
    const page=await context.newPage();
    const r=await page.goto("https://x.com/Central_CBT",{waitUntil:"domcontentloaded",timeout:40000});
    if(!r||r.status()>=400)throw pause("X web: acceso no disponible");
    if(new URL(page.url()).pathname.toLowerCase().replace(/\/$/,"")!=="/central_cbt")throw pause("X web: redirección o acceso restringido");
    await page.waitForSelector('article[data-testid="tweet"]',{timeout:20000});
    const rows=await page.evaluate(()=>{
      const out=[];
      for(const a of document.querySelectorAll('article[data-testid="tweet"]')){
        const header=a.querySelector('[data-testid="User-Name"]');
        const t=a.querySelector("time");
        const href=t?.closest("a")?.getAttribute("href")||"";
        const m=/^\/Central_CBT\/status\/(\d+)(?:[?#].*)?$/i.exec(href);
        if(!m||!/(^|\s)@Central_CBT(\s|$)/i.test(header?.innerText||""))continue;
        const body=a.querySelector('[data-testid="tweetText"]');
        const incomplete=!body||!!a.querySelector('[data-testid="tweet-text-show-more-link"]')||
          [...a.querySelectorAll("button,a")].some(x=>/^(show more|mostrar más|ver más)$/i.test((x.innerText||"").trim()));
        out.push({id:m[1],text:body?.innerText?.trim()||"",created_at:t?.dateTime,incomplete});
      }
      return out;
    });
    return orderedPosts(rows,sinceId);
  }catch(e){if(e.pause)throw e;throw pause("X web: lectura fallida; no se intentará eludir restricciones");}
  finally{await context.close();}
}
module.exports={orderedPosts,readWeb};
