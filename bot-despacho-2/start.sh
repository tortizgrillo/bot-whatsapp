#!/bin/sh
set -eu
echo "[arranque] BOT Despacho 2.0"
cd /app
if [ "${WA_HEADFUL:-false}" != true ]; then
  echo "[arranque] Chromium invisible"
  exec node bot.cjs
fi
export DISPLAY=:99
echo "[arranque] Iniciando pantalla virtual Xvfb"
Xvfb "$DISPLAY" -screen 0 1280x800x24 -nolisten tcp -ac >/tmp/bot-xvfb.log 2>&1 &
xpid=$!
npid=""
cleanup() {
  if [ -n "$npid" ]; then
    kill -TERM "$npid" 2>/dev/null || true
    wait "$npid" 2>/dev/null || true
  fi
  kill "$xpid" 2>/dev/null || true
  wait "$xpid" 2>/dev/null || true
}
trap 'cleanup; exit 143' TERM
trap 'cleanup; exit 130' INT
trap 'cleanup' EXIT
i=0
while ! timeout 2 xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; do
  if ! kill -0 "$xpid" 2>/dev/null || [ "$i" -ge 20 ]; then
    echo "[arranque] ERROR: pantalla virtual no disponible"
    cat /tmp/bot-xvfb.log >&2
    exit 1
  fi
  i=$((i+1))
  sleep 1
done
echo "[arranque] Pantalla virtual lista; iniciando Node.js"
node bot.cjs &
npid=$!
set +e
wait "$npid"
code=$?
npid=""
set -e
echo "[arranque] Node.js finalizó con código $code"
exit "$code"
