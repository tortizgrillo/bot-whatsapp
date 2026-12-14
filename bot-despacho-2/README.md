# BOT Despacho 2.0

Servicio auxiliar de avisos, no sustituto de los canales oficiales de alarma.

## Railway
Crear un proyecto y servicio desde el repositorio, seleccionando la rama bot-despacho-2 y Root Directory /bot-despacho-2 antes de desplegar. Usar Dockerfile, una réplica, volumen persistente montado en /data. No necesita dominio público. No incluir credenciales en GitHub.

## Variables privadas de Railway
- BOT_MODE=setup (solo vinculación; no consulta X ni envía mensajes). off desactiva el proceso.
- WA_PHONE_NUMBER: número de la cuenta exclusiva, en formato internacional, solo dígitos.
- WA_GROUP_NAME: nombre exacto del grupo destino; si hay homónimos configurar WA_GROUP_ID.
- WA_PAIR_LOG=true: habilitar temporalmente el código de vinculación en logs privados. No compartirlo; eliminar esta variable tras vincular.
- TZ=America/Santiago
- POLL_SECONDS=60 (ajustar según límites, latencia y presupuesto).
- X_BEARER_TOKEN: token de API X, solo requerido para dry-run/live. Verificar permisos y costos antes de usar.
- DATA_DIR=/data (si Railway no inyecta RAILWAY_VOLUME_MOUNT_PATH).

Para vincular: con la cuenta exclusiva ya incorporada al grupo, revisar código temporal en los logs privados y en WhatsApp abrir Dispositivos vinculados > Vincular dispositivo > Vincular con número de teléfono, si está disponible. Tras confirmar el grupo, quitar WA_PAIR_LOG y redeplegar.
Cambiar a dry-run para comprobar lectura y filtro sin enviar. El modo usa estado separado. Cambiar a live solo tras validar y autorizar gastos; al primer inicio no se reenvían publicaciones históricas. No hay garantía de tiempo real ni de disponibilidad 24/7. La librería WhatsApp Web no es oficial y puede dejar de funcionar o causar restricciones de cuenta.
Si una entrega queda incierta, el bot se detiene para evitar un reenvío automático duplicado. Revisar manualmente el grupo y el archivo dispatch-state.json del volumen antes de limpiar pending (si se entregó, avanzar sinceId al ID pendiente; si no, conservar sinceId para reintentar). Detener el servicio antes de modificar el archivo y guardar copia. No borrar la sesión.
Para pruebas locales: npm install y npm test. Docker ejecuta pruebas unitarias durante la compilación. No se ha validado aún la entrega real ni el build en Railway.

## Fuente cartográfica

La detección local de comunas utiliza datos © OpenStreetMap contributors, bajo ODbL: https://www.openstreetmap.org/copyright. Los resultados inferidos no son confirmaciones de la Central; los destinatarios deben comprobar la ubicación antes de actuar. Los mensajes individuales muestran la comuna como inferida, sin pie cartográfico.
