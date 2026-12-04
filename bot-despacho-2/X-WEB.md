# Diagnóstico de lectura web de X

Rama experimental. No está conectada al despliegue de producción ni envía mensajes. No utiliza la contraseña de X, tokens de sesión copiados ni mecanismos para evitar verificaciones. Las reglas de automatización de X prohíben la automatización del sitio sin autorización: https://help.x.com/en/rules-and-policies/x-automation . No activar sin autorización aplicable.

El script `x-web-probe.cjs` ejecuta una sola lectura de diagnóstico y devuelve conteos e IDs, no textos de publicaciones ni credenciales. Requiere Chromium y Puppeteer (dependencia instalada por whatsapp-web.js en el proyecto actual; comprobar en el entorno de ejecución).

Variables: `X_AUTHORIZED_WEB_READ=true` únicamente si existe autorización; `X_PROFILE_DIR` ruta absoluta de perfil privado y persistente independiente de WhatsApp; `PUPPETEER_EXECUTABLE_PATH` opcional. Ejecutar `node x-web-probe.cjs` para una lectura. En un equipo con interfaz gráfica privada y autorizada, `node x-web-probe.cjs --login` abre el sitio oficial de X para autenticación personal; no es una interfaz remota disponible en Railway. No colocar credenciales en GitHub ni compartir cookies. No incluir el directorio del perfil en el repositorio.

Si X exige iniciar sesión, devuelve error, solicita comprobaciones o no muestra publicaciones completas, el diagnóstico se detiene. Los selectores del sitio pueden cambiar y el diagnóstico no está validado contra el perfil real. No se implementa sondeo continuo ni entrega a WhatsApp. No utilizar para despacho oficial.
