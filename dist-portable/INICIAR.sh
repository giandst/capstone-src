#!/usr/bin/env bash
# Starts the Plataforma MPD. Nothing to install.
set -euo pipefail
cd "$(dirname "$0")"

PUERTO="${PUERTO:-3000}"

if [[ "$PUERTO" != "3000" ]]; then
  echo "AVISO: la interfaz fue construida para el puerto 3000."
  echo "       En otro puerto la pagina carga pero no alcanza la API."
  echo "       Para cambiarlo:  PUERTO=$PUERTO ./empaquetar.sh"
  echo
fi

# If the port is taken, the executable cannot bind it and what shows on screen
# is whatever the other process serves: data that is not this package's. The
# check is on the PORT and not the process name, because anything may hold it
# (a dev server, another copy of the package).
if ss -tln 2>/dev/null | grep -q ":${PUERTO} "; then
  echo "El puerto ${PUERTO} esta ocupado por otro proceso."
  echo
  echo "  Para ver quien lo tiene:   ss -tlnp | grep :${PUERTO}"
  echo "  Para usar otro puerto:     PUERTO=4000 ./INICIAR.sh"
  echo
  exit 1
fi

# Starts with alertas already loaded in varied estados by default.
# --limpia starts with an empty queue, to demo ingesta from scratch.
if [[ "${1:-}" == "--limpia" ]]; then
  cp datos/mpd-limpia.db datos/mpd.db
  echo "Cola vacia: la carga del CSV es parte de la demostracion."
else
  cp datos/mpd-con-alertas.db datos/mpd.db
fi

export WEB_DIR="./web"
export DATABASE_URL="file:./datos/mpd.db"
export BETTER_AUTH_URL="http://localhost:${PUERTO}"
export CORS_ORIGIN="http://localhost:${PUERTO}"
export BETTER_AUTH_SECRET="demo-mpd-apt122-grupo7-secreto-local-32c"
export NODE_ENV="production"
export PORT="$PUERTO"

./plataforma-mpd &
SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null || true' EXIT

for _ in $(seq 1 30); do
  curl -sf -o /dev/null "http://localhost:${PUERTO}/salud" && break
  sleep 1
done

if ! curl -sf -o /dev/null "http://localhost:${PUERTO}/salud"; then
  echo "El servidor no respondió en el puerto ${PUERTO}."
  echo "Si el puerto está ocupado, probar:  PUERTO=4000 ./INICIAR.sh"
  exit 1
fi

# Sign the demo user up. If they exist, the endpoint fails and it is ignored.
curl -s -o /dev/null -X POST "http://localhost:${PUERTO}/api/auth/sign-up/email" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Encargada de Cumplimiento","email":"a@a.cl","password":"demo1234"}' || true

cat <<GUION

════════════════════════════════════════════════════════════════
  Plataforma de apoyo al Modelo de Prevención del Delito
  APT122 — Grupo 7

  Abrir en el navegador:  http://localhost:${PUERTO}

  Tres roles, misma contraseña (demo1234):
    a@a.cl   Encargado de cumplimiento  — revisa, cierra, ingiere, autora controles
    b@b.cl   Comité de ética            — resuelve sólo lo escalado
    c@c.cl   Auditor externo            — sólo lectura, incluida la traza

  Archivos para la demostración:
    datos/compras-demo-v1.csv   corrupción entre particulares
    datos/pagos-demo-v1.csv     lavado de activos

  Ctrl+C para detener.
════════════════════════════════════════════════════════════════

GUION

wait $SERVIDOR
