const puppeteer = require("puppeteer");
const axios = require("axios");
const cheerio = require("cheerio");
const { Client, LocalAuth } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");

const CUENTA = "Central_CBT";

const MAQUINAS = ["B-5", "RX-5", "MX-5"];

let ultimoTweet = "";

// WHATSAPP
const client = new Client({
  authStrategy: new LocalAuth()
});

client.on("qr", qr => {
  qrcode.generate(qr, { small: true });
});

client.on("ready", () => {
  console.log("WhatsApp listo");
  iniciarBot();
});

client.initialize();

function extraerDireccion(texto) {

  const regex = /(?:en|EN)\s(.+)/;
  const match = texto.match(regex);

  if(match){
    let direccion = match[1];
    direccion = direccion.split("\n")[0];
    direccion = direccion.split("(")[0];
    return direccion.trim();
  }

  return null;
}

async function obtenerTweet(){

  const url = `https://nitter.net/${CUENTA}`;

  const { data } = await axios.get(url);

  const $ = cheerio.load(data);

  const tweet = $(".timeline-item").first();

  const texto = tweet.find(".tweet-content").text().trim();

  return texto;

}

async function iniciarBot(){

  console.log("Bot iniciado");

  while(true){

    try{

      const tweet = await obtenerTweet();

      if(!tweet) continue;

      if(tweet === ultimoTweet) continue;

      ultimoTweet = tweet;

      console.log("Nuevo tweet:", tweet);

      const contieneMaquina = MAQUINAS.some(m => tweet.includes(m));

      if(!contieneMaquina) continue;

      const direccion = extraerDireccion(tweet);

      let mensaje = `🚨 EMERGENCIA\n\n${tweet}`;

      if(direccion){

        const direccionURL = direccion.replace(/ /g,"+");

        const mapa = `https://www.google.com/maps/search/?api=1&query=${direccionURL}`;

        mensaje += `\n\n📍 Dirección:\n${direccion}\n\n🗺️ Mapa:\n${mapa}`;
      }

      const chats = await client.getChats();

      const grupo = chats.find(chat => chat.name === "Prueba llamados");

      if(grupo){

        grupo.sendMessage(mensaje);

        console.log("Mensaje enviado a WhatsApp");
      }

    }catch(e){

      console.log("Error leyendo tweets:", e.message);

    }

    await new Promise(r => setTimeout(r, 5000));
  }

}