#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
#  Marketa · instalador para servidores Linux con Docker
#
#  Desde internet (imagen publicada):
#    curl -fsSL https://github.com/Jamesllm/marketa/releases/latest/download/install.sh | sudo bash
#
#  Desde el código fuente (construye la imagen en el servidor):
#    sudo ./deploy/install.sh
#
#  Sin preguntas (todo por variables):
#    sudo DOMAIN=marketa.miempresa.com ACME_EMAIL=ti@miempresa.com UI_UPDATES=s ./deploy/install.sh
#
#  Desinstalar:
#    sudo marketa uninstall            (conserva los datos)
#    sudo marketa uninstall --purge    (borra todo)
# ─────────────────────────────────────────────────────────────
set -euo pipefail

MARKETA_DIR="${MARKETA_DIR:-/opt/marketa}"
MARKETA_IMAGE="${MARKETA_IMAGE:-}"
BIN_LINK="/usr/local/bin/marketa"

if [ -t 1 ]; then B=$'\e[1m'; D=$'\e[2m'; G=$'\e[32m'; R=$'\e[31m'; Y=$'\e[33m'; N=$'\e[0m'; else B= D= G= R= Y= N=; fi
step() { printf '\n%s==>%s %s%s%s\n' "$G" "$N" "$B" "$*" "$N"; }
info() { printf '    %s\n' "$*"; }
warn() { printf '%s  ! %s%s\n' "$Y" "$*" "$N"; }
die()  { printf '\n%sError:%s %s\n' "$R" "$N" "$*" >&2; exit 1; }

# Pregunta solo si la variable no vino ya definida (aunque venga vacía). Lee de /dev/tty para funcionar con curl | bash.
ask() {
  local var=$1 question=$2 default=${3:-} answer=''
  if [ -n "${!var+x}" ]; then return; fi
  if { : < /dev/tty; } 2>/dev/null; then
    printf '    %s%s: ' "$question" "${default:+ ${D}[$default]${N}}" > /dev/tty
    IFS= read -r answer < /dev/tty || true
  fi
  printf -v "$var" '%s' "${answer:-$default}"
}
ask_yn() {
  ask "$1" "$2 (s/n)" "$3"
  case "${!1}" in s|S|si|sí|Si|Sí|y|Y|yes) printf -v "$1" s ;; *) printf -v "$1" n ;; esac
}
# Escribe KEY='valor' (literal para Docker Compose y para bash)
kv() {
  case "$2" in *"'"*|*$'\n'*) die "El valor de $1 no puede contener comillas simples ni saltos de línea." ;; esac
  printf "%s='%s'\n" "$1" "$2"
}
en_uso() { command -v ss >/dev/null 2>&1 && ss -ltnH "sport = :$1" 2>/dev/null | grep -q .; }

# Todo vive en main(): bash lee la función completa antes de ejecutarla.
# Así, con "curl … | bash", ningún comando puede "comerse" el resto del script desde la tubería.
main() {
exec </dev/null

if [ "${1:-}" = --uninstall ]; then
  shift
  [ -x "$BIN_LINK" ] || die "No hay una instalación de Marketa con el comando $BIN_LINK."
  exec "$BIN_LINK" uninstall "$@"
fi

printf '\n%sMarketa%s · instalación\n' "$B" "$N"

# ── 1. Requisitos ────────────────────────────────────────────
step 'Revisando el servidor'
[ "$(uname -s)" = Linux ] || die 'Este instalador es para Linux. En Windows siga "En su PC, sin Docker" del README.'
[ "$(id -u)" -eq 0 ] || die 'Ejecútelo con sudo.'
[ -f "$MARKETA_DIR/.env" ] && die "Ya hay una instalación en $MARKETA_DIR. Para actualizar use: sudo marketa upgrade · para volver a iniciarla: sudo marketa start"

if ! command -v docker >/dev/null 2>&1; then
  ask_yn INSTALL_DOCKER 'Docker no está instalado. ¿Instalarlo ahora?' s
  [ "$INSTALL_DOCKER" = s ] || die 'Marketa necesita Docker.'
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker >/dev/null 2>&1 || true
fi
CV="$(docker compose version --short 2>/dev/null | sed 's/^v//')" || true
[ -n "$CV" ] || die 'Falta Docker Compose v2 (el comando "docker compose").'
CV_MAJOR=${CV%%.*}; CV_MINOR=${CV#*.}; CV_MINOR=${CV_MINOR%%.*}
if [ "$CV_MAJOR" -lt 2 ] || { [ "$CV_MAJOR" -eq 2 ] && [ "$CV_MINOR" -lt 20 ]; }; then
  die "Docker Compose $CV es antiguo. Marketa necesita 2.20 o superior: actualice Docker."
fi
info "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?') · Compose $CV"

# Código fuente al lado del instalador = se construye la imagen aquí mismo
SRC_DIR=''
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "$(dirname "${BASH_SOURCE[0]}")/../Dockerfile" ]; then
  SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fi
if [ -n "$MARKETA_IMAGE" ]; then SRC_DIR=''
elif [ -n "$SRC_DIR" ]; then MARKETA_IMAGE='marketa:local'
else MARKETA_IMAGE='ghcr.io/jamesllm/marketa:latest'; fi

# ── 2. Acceso web ────────────────────────────────────────────
step 'Acceso web'
info 'Con dominio, Marketa obtiene HTTPS automático (Let’s Encrypt). El dominio debe apuntar a este servidor.'
ask DOMAIN 'Dominio (vacío para usar la IP del servidor)' ''
DOMAIN="${DOMAIN#http://}"; DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%%/*}"
PROFILE=''; ACME_EMAIL_FINAL=''
if [ -n "$DOMAIN" ]; then
  [[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]] || die "El dominio \"$DOMAIN\" no es válido."
  APP_BIND=127.0.0.1; APP_PORT="${APP_PORT:-4310}"; PUBLIC_URL="https://$DOMAIN"; BEHIND_PROXY=1
  if [ "${PROXY:-}" = propio ]; then
    info "Su propio proxy debe enviar $DOMAIN a http://127.0.0.1:$APP_PORT"
  else
    if en_uso 80 || en_uso 443; then
      die "Los puertos 80 o 443 ya los usa otro programa (por ejemplo SysPass). Instale con PROXY=propio y envíe $DOMAIN a http://127.0.0.1:$APP_PORT desde ese proxy, o deje el dominio vacío para entrar por IP."
    fi
    ask ACME_EMAIL 'Correo para avisos del certificado (opcional)' ''
    [[ "$ACME_EMAIL" =~ ^[^[:space:]{}]*$ ]] || die 'El correo no es válido.'
    ACME_EMAIL_FINAL="$ACME_EMAIL"; PROFILE=https
  fi
else
  ask APP_PORT 'Puerto web' '4310'
  APP_BIND=0.0.0.0; BEHIND_PROXY=0
  HOST_IP="$(hostname -I 2>/dev/null | awk '{print $1}')" || true
  PUBLIC_URL="http://${HOST_IP:-IP-DEL-SERVIDOR}$([ "$APP_PORT" = 80 ] || echo ":$APP_PORT")"
  warn 'Sin dominio el tráfico va sin cifrar. Úselo solo dentro de la red interna o la VPN.'
fi
{ [[ "$APP_PORT" =~ ^[0-9]+$ ]] && [ "$APP_PORT" -ge 1 ] && [ "$APP_PORT" -le 65535 ]; } || die 'El puerto debe ser un número de 1 a 65535.'
if en_uso "$APP_PORT"; then die "El puerto $APP_PORT ya está en uso. Elija otro con APP_PORT."; fi

ask_yn UI_UPDATES '¿Permitir actualizar Marketa desde la web, con un botón?' s

# ── 3. Archivos ──────────────────────────────────────────────
step "Creando $MARKETA_DIR"
mkdir -p "$MARKETA_DIR"/{datos,marca,publicaciones,respaldos}
cd "$MARKETA_DIR"
chown 1000:1000 datos marca publicaciones respaldos   # 1000 = usuario "node" del contenedor
chmod 700 datos respaldos

umask 077
{
  echo "# Marketa · configuración generada el $(date '+%Y-%m-%d %H:%M')"
  echo '# Las claves de la IA y de las redes se escriben en la web y quedan en datos/credenciales.json.'
  kv MARKETA_IMAGE "$MARKETA_IMAGE"
  kv MARKETA_SOURCE "$SRC_DIR"
  kv COMPOSE_PROFILES "$PROFILE"
  kv PUBLIC_URL "$PUBLIC_URL"
  kv APP_BIND "$APP_BIND"
  kv APP_PORT "$APP_PORT"
  kv BEHIND_PROXY "$BEHIND_PROXY"
} > .env
umask 022

cat > docker-compose.yml <<'EOF'
# Marketa · generado por el instalador. Configuración en .env
name: marketa

services:
  app:
    image: ${MARKETA_IMAGE}
    restart: unless-stopped
    init: true
    # Permite llegar a un PostgreSQL instalado en este mismo servidor
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      DETRAS_DE_PROXY: ${BEHIND_PROXY:-0}
      RESPALDOS_DIR: /app/respaldos
    volumes:
      - ./datos:/app/datos
      - ./marca:/app/marca
      - ./publicaciones:/app/publicaciones
      - ./respaldos:/app/respaldos
    ports:
      - "${APP_BIND:-0.0.0.0}:${APP_PORT:-4310}:4310"

  # Solo con dominio (perfil "https")
  caddy:
    image: caddy:2-alpine
    profiles: ["https"]
    restart: unless-stopped
    depends_on: [app]
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config

volumes:
  caddy_data:
  caddy_config:
EOF

if [ "$PROFILE" = https ]; then
  {
    [ -n "$ACME_EMAIL_FINAL" ] && printf '{\n\temail %s\n}\n\n' "$ACME_EMAIL_FINAL"
    printf '%s {\n\tencode zstd gzip\n\treverse_proxy app:4310\n}\n' "$DOMAIN"
  } > Caddyfile
fi

# ── CLI de administración ────────────────────────────────────
cat > marketa <<'CLI'
#!/usr/bin/env bash
# Marketa · administración del servidor
set -euo pipefail
DIR="${MARKETA_DIR:-/opt/marketa}"
BIN_LINK=/usr/local/bin/marketa
[ -f "$DIR/.env" ] || { echo "No hay instalación de Marketa en $DIR" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || { echo "Use sudo: sudo marketa ${*:-help}" >&2; exit 1; }
ORIGEN="$PWD"   # las rutas que escribe la persona parten de su carpeta
cd "$DIR"
set -a; . ./.env; set +a
MARKETA_SOURCE="${MARKETA_SOURCE:-}"
MARKETA_INSTALLER_URL="${MARKETA_INSTALLER_URL:-https://github.com/Jamesllm/marketa/releases/latest/download/install.sh}"

dc() { docker compose --project-directory "$DIR" "$@"; }
# Ejecuta un programa de Marketa, esté encendida o apagada
en_app() {
  if [ -n "$(dc ps -q --status running app 2>/dev/null)" ]; then dc exec -T app node --no-warnings "$@"; else dc run --rm --no-deps -T app node --no-warnings "$@"; fi
}

wait_healthy() {
  printf 'Esperando a Marketa'
  for _ in $(seq 1 60); do
    if dc exec -T app node -e "fetch('http://127.0.0.1:4310/api/salud').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" >/dev/null 2>&1; then echo ' listo'; return 0; fi
    printf '.'; sleep 2
  done
  echo; echo 'Marketa no respondió. Revise: sudo marketa logs' >&2; return 1
}

build_or_pull() {
  if [ -n "$MARKETA_SOURCE" ] && [ -f "$MARKETA_SOURCE/Dockerfile" ]; then
    # git se ejecuta con el dueño de la carpeta: como root no confiaría en ella
    if [ -d "$MARKETA_SOURCE/.git" ]; then sudo -u "#$(stat -c %u "$MARKETA_SOURCE")" git -C "$MARKETA_SOURCE" pull --ff-only || return 1; fi
    docker build -t "$MARKETA_IMAGE" "$MARKETA_SOURCE"
  else
    dc pull app
  fi
}

ask_tty() { local a=''; { : < /dev/tty; } 2>/dev/null && { read -r -p "$1" a < /dev/tty || true; }; printf '%s' "$a"; }
image_id() { docker image inspect -f '{{.Id}}' "$MARKETA_IMAGE" 2>/dev/null || true; }

# Cada paso corta con error explícito (también dentro de "if", donde set -e no aplica)
do_upgrade() {
  local old_image new_image
  echo 'Respaldo previo a la actualización'
  en_app src/respaldo.js auto || return 1
  old_image="$(image_id)"
  build_or_pull || return 1
  if ! dc up -d || ! wait_healthy; then
    [ -n "$old_image" ] || return 1
    echo 'La versión nueva no arrancó: se vuelve a la anterior.' >&2
    docker tag "$old_image" "$MARKETA_IMAGE" && dc up -d && wait_healthy || true
    return 1
  fi
  # Borra solo la imagen anterior de Marketa (no toca las de otros programas del servidor)
  new_image="$(image_id)"
  if [ -n "$old_image" ] && [ "$old_image" != "$new_image" ]; then docker image rm "$old_image" >/dev/null 2>&1 || true; fi
  self_update || echo 'Aviso: no se pudo actualizar el comando marketa (la web sí se actualizó).' >&2
  echo 'Marketa actualizada'
}

# ── Actualizaciones desde la web ──
# La web solo deja un archivo "update-request" en control/ (no tiene acceso a Docker).
# Un servicio de systemd (o cron) lo detecta y ejecuta do_upgrade, escribiendo el estado en control/status.
CONTROL_DIR="$DIR/control"
UNIT_DIR=/etc/systemd/system
UPD_STARTED=''

app_version() { dc exec -T app node --no-warnings -e "import('/app/src/sistema.js').then((m) => console.log(m.VERSION))" 2>/dev/null | tr -d '\r' || true; }

write_status() {
  local tmp="$CONTROL_DIR/status.tmp" fin=''
  [ "$1" = running ] || fin="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  printf 'state=%s\nfrom=%s\nto=%s\nstarted=%s\nfinished=%s\n' "$1" "$2" "$3" "$UPD_STARTED" "$fin" > "$tmp"
  chmod 644 "$tmp"; mv -f "$tmp" "$CONTROL_DIR/status"
}

ui_update_run() {
  local req="$CONTROL_DIR/update-request" from
  [ -f "$req" ] || return 0
  UPD_STARTED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  from="$(app_version)"
  # La carpeta la puede escribir la web: se borra antes para no seguir nunca un enlace puesto allí
  rm -f "$CONTROL_DIR/update.log" "$CONTROL_DIR/status.tmp"
  : > "$CONTROL_DIR/update.log"; chmod 644 "$CONTROL_DIR/update.log"
  write_status running "$from" ''
  rm -f "$req"
  if do_upgrade >> "$CONTROL_DIR/update.log" 2>&1; then
    write_status 'done' "$from" "$(app_version)"
  else
    write_status failed "$from" "$(app_version)"
  fi
}

ui_update_off() {
  if command -v systemctl >/dev/null 2>&1; then systemctl disable --now marketa-updater.path >/dev/null 2>&1 || true; fi
  rm -f "$UNIT_DIR/marketa-updater.path" "$UNIT_DIR/marketa-updater.service" /etc/cron.d/marketa-updater
  if command -v systemctl >/dev/null 2>&1; then systemctl daemon-reload >/dev/null 2>&1 || true; fi
}

ui_update() {
  case "${1:-status}" in
    enable)
      mkdir -p "$CONTROL_DIR"
      chown 1000:1000 "$CONTROL_DIR"; chmod 750 "$CONTROL_DIR"
      cat > docker-compose.override.yml <<'OVR'
# Marketa · actualizaciones desde la web (sudo marketa ui-update disable para quitarlas)
services:
  app:
    environment:
      MARKETA_CONTROL: /control
    volumes:
      - ./control:/control
OVR
      if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
        cat > "$UNIT_DIR/marketa-updater.path" <<UNIT
[Unit]
Description=Marketa: aplicar actualizaciones pedidas desde la web

[Path]
PathExists=$CONTROL_DIR/update-request
Unit=marketa-updater.service

[Install]
WantedBy=multi-user.target
UNIT
        cat > "$UNIT_DIR/marketa-updater.service" <<UNIT
[Unit]
Description=Marketa: actualización pedida desde la web

[Service]
Type=oneshot
Environment=MARKETA_DIR=$DIR
ExecStart=$BIN_LINK ui-update run
UNIT
        systemctl daemon-reload
        systemctl enable --now marketa-updater.path >/dev/null 2>&1
        echo 'Servicio marketa-updater activo (systemd)'
      elif [ ! -d /etc/cron.d ]; then
        rm -f docker-compose.override.yml
        echo 'Este servidor no tiene systemd ni cron: actualice con "sudo marketa upgrade".' >&2; exit 1
      else
        printf 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n* * * * * root MARKETA_DIR=%s %s ui-update run >/dev/null 2>&1\n' "$DIR" "$BIN_LINK" > /etc/cron.d/marketa-updater
        chmod 644 /etc/cron.d/marketa-updater
        echo 'Tarea programada activa (cron, revisa cada minuto)'
      fi
      dc up -d app && wait_healthy
      echo 'Listo: ya se puede actualizar Marketa desde la web.' ;;
    disable)
      ui_update_off
      rm -f docker-compose.override.yml
      dc up -d app && wait_healthy
      echo 'Actualizaciones desde la web desactivadas.' ;;
    run) ui_update_run ;;
    status)
      if [ -f docker-compose.override.yml ]; then echo 'Actualizaciones desde la web: activadas'
      else echo 'Actualizaciones desde la web: desactivadas (activar: sudo marketa ui-update enable)'; fi
      if [ -f "$CONTROL_DIR/status" ]; then echo; echo 'Última actualización:'; sed 's/^/  /' "$CONTROL_DIR/status"; fi ;;
    *) echo 'Uso: sudo marketa ui-update [enable | disable | status]' >&2; exit 1 ;;
  esac
}

# Reemplaza este comando por el de la última versión del instalador.
# Se escribe en un archivo temporal y se mueve (mv es atómico): no se rompe el script en ejecución.
self_update() {
  local src tmp
  tmp="$(mktemp)"
  if [ -n "$MARKETA_SOURCE" ] && [ -f "$MARKETA_SOURCE/deploy/install.sh" ]; then
    src="$MARKETA_SOURCE/deploy/install.sh"
  else
    src="$(mktemp)"
    curl -fsSL "$MARKETA_INSTALLER_URL" -o "$src" || { echo 'No se pudo descargar el instalador.' >&2; rm -f "$tmp" "$src"; return 1; }
  fi
  sed -n "/^cat > marketa <<'CLI'\$/,/^CLI\$/p" "$src" | sed '1d;$d' > "$tmp"
  [ "$src" = "$MARKETA_SOURCE/deploy/install.sh" ] || rm -f "$src"
  if [ ! -s "$tmp" ] || ! bash -n "$tmp"; then echo 'El comando descargado no es válido; se conserva el actual.' >&2; rm -f "$tmp"; return 1; fi
  if cmp -s "$tmp" "$DIR/marketa"; then echo 'El comando marketa ya está al día.'; rm -f "$tmp"; return 0; fi
  chmod 755 "$tmp"
  mv -f "$tmp" "$DIR/marketa"
  echo 'Comando marketa actualizado.'
}

# Reemplaza los datos por los de un respaldo, hecho aquí o en otra PC con "npm run respaldo"
restore() {
  local f="${1:-}" tmp d
  [ -n "$f" ] || { echo 'Uso: sudo marketa restore <archivo.tar.gz>' >&2; exit 1; }
  case "$f" in /*) ;; *) f="$ORIGEN/$f" ;; esac
  [ -f "$f" ] || { echo "No existe el archivo $f" >&2; exit 1; }
  f="$(realpath "$f")"
  tmp="$(mktemp -d "$DIR/.restaurar-XXXXXX")"
  if ! tar -xzf "$f" -C "$tmp" --no-same-owner --no-same-permissions || [ ! -f "$tmp/datos/marketa.db" ] || [ -n "$(find "$tmp" -type l -print -quit)" ]; then
    rm -rf "$tmp"; echo 'Ese archivo no es un respaldo de Marketa. No se cambió nada.' >&2; exit 1
  fi
  if [ "${2:-}" != --yes ] && [ "$(ask_tty "Esto reemplaza TODOS los datos actuales con $(basename "$f"). Escriba RESTAURAR para continuar: ")" != RESTAURAR ]; then
    rm -rf "$tmp"; echo 'Cancelado'; exit 1
  fi
  if ! en_app src/respaldo.js; then rm -rf "$tmp"; echo 'No se pudo respaldar lo actual. No se cambió nada.' >&2; exit 1; fi
  # Con PostgreSQL propio, primero se cargan los datos allí: si falla, no cambia nada más
  if [ -f datos/base.json ]; then
    chmod 755 "$tmp"; chown -R 1000:1000 "$tmp/datos"
    dc stop app
    if ! dc run --rm --no-deps -T -v "$tmp/datos:/nuevo" app node --no-warnings src/importar.js /nuevo/marketa.db; then
      rm -rf "$tmp"; dc up -d; echo 'No se pudieron cargar los datos en PostgreSQL. No se cambió nada.' >&2; exit 1
    fi
    cp -p datos/base.json "$tmp/datos/base.json"
  fi
  dc stop app
  for d in datos marca publicaciones; do
    [ -d "$tmp/$d" ] || continue
    rm -rf "${DIR:?}/$d"; mv "$tmp/$d" "$DIR/$d"; chown -R 1000:1000 "$DIR/$d"
  done
  chmod 700 datos; rm -rf "$tmp"
  # Un respaldo de una PC puede no tener clave de acceso, y sin ella la web no se abre a la red
  if ! grep -q '"CLAVE_HASH"' datos/credenciales.json 2>/dev/null; then echo 'El respaldo no traía clave de acceso. Se creó una:'; dc run --rm --no-deps -T app node --no-warnings src/clave.js; fi
  dc up -d && wait_healthy
  echo 'Datos restaurados. Entre con la clave de acceso que tenía ese respaldo.'
}

uninstall() {
  local purge=no yes=no a keep=s final=''
  for a in "$@"; do case "$a" in --purge) purge=yes ;; --yes|-y) yes=yes ;; *) echo "Opción desconocida: $a" >&2; exit 1 ;; esac; done

  if [ $purge = no ]; then
    dc down --remove-orphans
    cat <<MSG

Marketa detenida y sus contenedores eliminados.
Se conservan los datos, la configuración y los respaldos en $DIR.

  Volver a iniciarla:   sudo marketa start
  Borrarlo todo:        sudo marketa uninstall --purge
MSG
    return
  fi

  echo 'Se eliminará Marketa por completo:'
  echo '  · contenedores, imagen y certificados HTTPS'
  echo "  · publicaciones, claves, configuración y respaldos en $DIR"
  echo "  · el comando $BIN_LINK"
  if [ -f datos/base.json ]; then echo '  Los datos guardados en su PostgreSQL NO se borran.'; fi
  echo
  [ $yes = yes ] || keep="$(ask_tty '¿Guardar un respaldo final en /root? (S/n): ')"
  case "${keep:-s}" in n|N|no) keep=n ;; *) keep=s ;; esac
  if [ $yes = no ]; then
    [ "$(ask_tty 'Escriba DESINSTALAR para continuar: ')" = DESINSTALAR ] || { echo 'Cancelado'; exit 1; }
  fi
  if [ $keep = s ]; then
    en_app src/respaldo.js || { echo 'No se pudo hacer el respaldo final. No se borró nada.' >&2; exit 1; }
    final="/root/marketa-respaldo-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$final"; chmod 700 "$final"; cp -a respaldos/. "$final/"
  fi
  ui_update_off
  dc down -v --rmi all --remove-orphans || true
  rm -f "$BIN_LINK"
  cd /
  rm -rf "$DIR"
  echo; echo 'Marketa se desinstaló.'
  if [ -n "$final" ]; then echo "Respaldos en: $final (contienen las claves: guárdelos en un lugar seguro o bórrelos)"; fi
}

cmd="${1:-help}"; shift || true
case "$cmd" in
  start)    dc up -d && wait_healthy && echo "Abierta en $PUBLIC_URL" ;;
  stop)     dc stop ;;
  restart)  dc restart && wait_healthy ;;
  status)   dc ps; echo; echo "Dirección:  $PUBLIC_URL"; echo "Versión:    $(app_version)"
            if [ -f datos/base.json ]; then echo 'Datos en:   PostgreSQL propio (Ajustes > Base de datos)'; else echo 'Datos en:   base incluida'; fi ;;
  logs)     dc logs -f --tail=200 "${@:-app}" ;;
  url)      echo "$PUBLIC_URL" ;;
  backup)   en_app src/respaldo.js; echo "Carpeta: $DIR/respaldos. Contiene sus claves: guárdelo en un lugar seguro." ;;
  restore)  restore "$@" ;;
  upgrade)  do_upgrade ;;
  ui-update) ui_update "$@" ;;
  self-update) self_update ;;
  clave)    en_app src/clave.js; dc up -d; dc restart app && wait_healthy; echo 'La clave anterior ya no sirve.' ;;
  uninstall) uninstall "$@" ;;
  *)
    cat <<'HELP'
Marketa · comandos (con sudo)

  marketa start | stop | restart | status
  marketa logs [app|caddy]
  marketa url                                  Dirección pública
  marketa clave                                Crear una clave de acceso nueva
  marketa backup                               Respaldo de todo en respaldos/
  marketa restore <archivo.tar.gz>             Restaurar un respaldo, también uno hecho en su PC
  marketa upgrade                              Respaldo + versión nueva + este comando
  marketa self-update                          Actualizar solo este comando
  marketa ui-update enable | disable | status  Actualizar desde la web, con un botón
  marketa uninstall                            Quitar los contenedores y conservar los datos
  marketa uninstall --purge [--yes]            Borrar todo (antes guarda un respaldo final)
HELP
    ;;
esac
CLI
chmod 755 marketa
ln -sf "$MARKETA_DIR/marketa" "$BIN_LINK"
export MARKETA_DIR

# ── 4. Imagen ────────────────────────────────────────────────
if [ "$MARKETA_IMAGE" = 'marketa:local' ]; then
  step 'Construyendo la imagen desde el código (unos minutos la primera vez)'
  docker build -t marketa:local "$SRC_DIR"
else
  step "Descargando $MARKETA_IMAGE"
  docker compose --project-directory "$MARKETA_DIR" pull || die "No se pudo descargar la imagen. Borre $MARKETA_DIR/.env y vuelva a intentarlo."
fi

# ── 5. Arranque ──────────────────────────────────────────────
step 'Creando la clave de acceso'
KEY="$(docker compose --project-directory "$MARKETA_DIR" run --rm --no-deps -T app node --no-warnings src/clave.js | sed -n 's/^Clave: //p' | tr -d '\r')"
[ -n "$KEY" ] || die 'No se pudo crear la clave de acceso.'
step 'Iniciando Marketa'
"$BIN_LINK" start || die 'Marketa no arrancó. Revise: sudo marketa logs'
if [ "$UI_UPDATES" = s ]; then
  step 'Activando el botón de actualizar'
  "$BIN_LINK" ui-update enable || warn 'No se pudo activar; puede hacerlo después con: sudo marketa ui-update enable'
fi

cat <<EOF

${G}${B}Marketa está instalada${N}

  Dirección   ${B}$PUBLIC_URL${N}
  Clave       ${B}$KEY${N}   (puede cambiarla en Ajustes > Acceso a esta web)

  Siguiente paso: en Ajustes > Conexiones escriba la clave de la IA y conecte sus redes.
  Para guardar los datos en su PostgreSQL: Ajustes > Base de datos.
  Para traer los datos de su PC: ${B}sudo marketa restore archivo.tar.gz${N}

  Comandos: ${B}sudo marketa status${N} · ${B}logs${N} · ${B}backup${N} · ${B}upgrade${N} · ${B}uninstall${N}
EOF
}

main "$@"
