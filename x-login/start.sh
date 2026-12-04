#!/bin/sh
set -eu
umask 077
if [ -z "${X_REMOTE_PASSWORD:-}" ] || [ "${#X_REMOTE_PASSWORD}" -lt 24 ]; then
  echo 'Acceso deshabilitado: configure X_REMOTE_PASSWORD con al menos 24 caracteres aleatorios.'
  exit 1
fi
PROFILE=/data/x-profile
test -n "${RAILWAY_VOLUME_MOUNT_PATH:-}" && test "$RAILWAY_VOLUME_MOUNT_PATH" = /data || { echo 'Se requiere volumen privado independiente en /data.'; exit 1; }
mkdir -p "$PROFILE"
chown browser:browser "$PROFILE"
chmod 700 "$PROFILE"
printf '%s\n' "$X_REMOTE_PASSWORD" | htpasswd -B -i -c /etc/nginx/x-users operator >/dev/null 2>&1
unset X_REMOTE_PASSWORD
chown root:www-data /etc/nginx/x-users
chmod 640 /etc/nginx/x-users
cat >/etc/nginx/sites-enabled/default <<'NGINX'
server {
  listen 8080;
  server_name _;
  auth_basic "Acceso privado BOT Despacho";
  auth_basic_user_file /etc/nginx/x-users;
  access_log off;
  add_header Cache-Control "no-store" always;
  add_header X-Frame-Options "DENY" always;
  location = / { return 302 /vnc.html?autoconnect=true&resize=scale; }
  location / {
    proxy_pass http://127.0.0.1:6080;
    proxy_set_header Authorization "";
  }
  location = /websockify {
    if ($http_origin != "https://$host") { return 403; }
    proxy_pass http://127.0.0.1:6080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Authorization "";
    proxy_read_timeout 300s;
  }
}
NGINX
export DISPLAY=:99
Xvfb :99 -screen 0 1280x800x24 -nolisten tcp &
xvfb_pid=$!
sleep 2
runuser -u browser -- chromium --no-sandbox --disable-dev-shm-usage --no-first-run --no-default-browser-check --user-data-dir="$PROFILE" https://x.com/i/flow/login >/dev/null 2>&1 &
browser_pid=$!
x11vnc -display :99 -localhost -rfbport 5900 -forever -nopw -noxdamage >/dev/null 2>&1 &
vnc_pid=$!
websockify --web /usr/share/novnc 127.0.0.1:6080 127.0.0.1:5900 >/dev/null 2>&1 &
ws_pid=$!
trap 'kill "$browser_pid" "$ws_pid" "$vnc_pid" "$xvfb_pid" 2>/dev/null || true; nginx -s quit 2>/dev/null || true' TERM INT EXIT
nginx -t
nginx -g 'daemon off;' &
nginx_pid=$!
echo 'Interfaz manual protegida iniciada; no se leen ni envían publicaciones automáticamente.'
wait "$nginx_pid"
