// Diagnostic only: no messages, no API calls, no automatic login or challenge handling.
// Use only with authorization from X for automated website access.
const fs = require("node:fs");
const path = require("node:path");
const {matches} = require("./filter.cjs");
const puppeteer = require("puppeteer");
const {once} = require("node:events");
const url = "https://x.com/Central_CBT";
async function main(){
  if(process.env.X_AUTHORIZED_WEB_READ!=="true")
    throw Error("Lectura web desactivada. Se requiere autorización de X.");
  const profile=process.env.X_PROFILE_DIR;
  if(!profile||!path.isAbsolute(profile))throw Error("Configurar perfil independiente X_PROFILE_DIR (ruta absoluta)");
  const resolved=path.resolve(profile);
  if(/(?:^|[/\\])wa-auth(?:[/\\]|$)/i.test(resolved))throw Error("No se permite usar el perfil de WhatsApp");
  fs.mkdirSync(resolved,{recursive:true,mode:0o700});
  const login=process.argv.includes("--login");
  const browser=await puppeteer.launch({headless:!login,userDataDir:resolved,
    executablePath:process.env.PUPPETEER_EXECUTABLE_PATH||"/usr/bin/chromium",
    args:["--no-sandbox","--disable-setuid-sandbox","--disable-dev-shm-usage"]});
  try{
    const page=(await browser.pages())[0]||await browser.newPage();
    if(login){
      await page.goto("https://x.com/i/flow/login",{waitUntil:"domcontentloaded",timeout:45000});
      console.log("Inicie sesión personalmente en el sitio oficial de X. Presione Enter en esta terminal para cerrar y conservar el perfil.");
      process.stdin.resume();await once(process.stdin,"data");process.stdin.pause();
      return;
    }
    const response=await page.goto(url,{waitUntil:"domcontentloaded",timeout:45000});
    if(response&&response.status()>=400)throw Error("X respondió HTTP "+response.status()+"; detener prueba");
    if(/\/(?:i\/flow\/login|login|account\/access|i\/flow\/challenge)/i.test(new URL(page.url()).pathname))throw Error("X solicita autenticación o comprobación; detener prueba");
    await page.waitForSelector('article[data-testid="tweet"]',{timeout:25000});
    const posts=await page.evaluate(()=>{
      const out=[];
      for(const a of document.querySelectorAll('article[data-testid="tweet"]')){
        const header=a.querySelector('[data-testid="User-Name"]');
        const date=a.querySelector("time");
        const link=date?.closest("a");
        const raw=link?.getAttribute("href")||"";
        const m=/^\/Central_CBT\/status\/(\d+)(?:[?#].*)?$/i.exec(raw);
        const author=header?.innerText||"";
        if(!m||!/(^|\s)@Central_CBT(\s|$)/i.test(author))continue;
        const body=a.querySelector('[data-testid="tweetText"]');
        if(!body||!date?.dateTime)continue;
        // A truncated post is not safe for dispatch filtering.
        if(a.querySelector('[data-testid="tweet-text-show-more-link"]')||
          [...a.querySelectorAll("button,a")].some(x=>/^(show more|mostrar más|ver más)$/i.test(x.innerText.trim())))continue;
        const text=body.innerText.trim();
        if(text)out.push({id:m[1],text,created_at:date.dateTime});
      }
      return out;
    });
    const unique=[...new Map(posts.map(p=>[p.id,p])).values()];
    if(!unique.length)throw Error("No se encontraron publicaciones completas y verificables de la cuenta; detener prueba");
    const matching=unique.filter(p=>matches(p.text));
    console.log(JSON.stringify({mode:"diagnostic",read:unique.length,matches:matching.length,ids:matching.map(p=>p.id)},null,2));
  }finally{await browser.close();}
}
main().catch(e=>{console.error("Diagnóstico X: "+e.message);process.exitCode=1;});
