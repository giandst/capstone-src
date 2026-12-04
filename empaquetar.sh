#!/usr/bin/env bash
# Packages the app into a portable folder that runs on any Linux x64 machine,
# with no Bun, no Node, no repository and no Docker.
#
#   ./empaquetar.sh
#
# Produces dist-portable/ with the executable, the built web app, the seeded
# database and the demo CSV. Copy that folder to a USB stick and it works.
set -euo pipefail
cd "$(dirname "$0")"

SALIDA="dist-portable"
# The port is baked into the web app, because the API URL is resolved at build
# time. For a different port: PUERTO=4000 ./empaquetar.sh
PUERTO_APP="${PUERTO:-3000}"
echo "══ Empaquetando Praxi (puerto ${PUERTO_APP}) ══"

rm -rf "$SALIDA"
mkdir -p "$SALIDA/web" "$SALIDA/datos"

# 1. The web app. The executable serves both API and web on a single port.
echo "[1/5] Construyendo la interfaz..."
( cd apps/web && VITE_SERVER_URL="http://localhost:${PUERTO_APP}" \
    bunx vite build --outDir "../../$SALIDA/web" --emptyOutDir )

# 2. The server as a single executable.
echo "[2/5] Compilando el servidor a un ejecutable..."
# libsql stays external: its native binary cannot be embedded, and the lazy load
# in packages/db means it is never resolved for a local file database.
bun build --compile --minify \
  --external @libsql/client \
  ./apps/server/src/index.ts \
  --outfile "$SALIDA/praxi"

# 3. The seeded database: the señal catalog and the initial control.
echo "[3/5] Preparando la base de datos..."
DB_ABS="$(pwd)/$SALIDA/datos/mpd.db"
rm -f "$DB_ABS"
# drizzle-kit runs from packages/db, which is where drizzle-orm resolves.
( cd packages/db && bunx drizzle-kit push --dialect sqlite \
    --schema ./src/schema --url "file:$DB_ABS" --force >/dev/null 2>&1 )
# The seed imports the server env, which validates. apps/server/.env is
# gitignored, so on a fresh clone it does not exist and this step used to abort:
# the packaging has to work for someone who only cloned the repository. The
# values below are the same ones the launcher bakes in, and they are for the
# local demo only.
set -a
if [ -f apps/server/.env ]; then
  . apps/server/.env
else
  echo "  sin apps/server/.env: se usan los valores de demostración"
  DATABASE_URL="file:$DB_ABS"
  BETTER_AUTH_URL="http://localhost:${PUERTO_APP}"
  CORS_ORIGIN="http://localhost:${PUERTO_APP}"
  BETTER_AUTH_SECRET="demo-mpd-apt122-grupo7-secreto-local-32c"
fi
set +a
DATABASE_URL="file:$DB_ABS" bun run packages/db/src/seed/mpd.ts >/dev/null

# 4. The demo CSV and the launcher.
echo "[4/5] Copiando datos de demostración y lanzador..."
cp datasets/demo/compras-demo-v1.csv datasets/demo/pagos-demo-v1.csv "$SALIDA/datos/"

cat > "$SALIDA/INICIAR.sh" <<'LANZADOR'
#!/usr/bin/env bash
# Starts Praxi. Nothing to install.
set -euo pipefail
cd "$(dirname "$0")"

PUERTO="${PUERTO:-PUERTO_HORNEADO}"

if [[ "$PUERTO" != "PUERTO_HORNEADO" ]]; then
  echo "AVISO: la interfaz fue construida para el puerto PUERTO_HORNEADO."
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

./praxi &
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
  -d '{"name":"Daniela Fuentes Carrasco","email":"a@a.cl","password":"demo1234"}' || true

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
LANZADOR
sed -i "s/PUERTO_HORNEADO/${PUERTO_APP}/g" "$SALIDA/INICIAR.sh"
chmod +x "$SALIDA/INICIAR.sh"

cat > "$SALIDA/LEEME.txt" <<'LEEME'
PLATAFORMA DE APOYO AL MODELO DE PREVENCIÓN DEL DELITO
APT122 — Grupo 7 · Ingeniería en Informática

CÓMO EJECUTARLA
  ./INICIAR.sh
  Luego abrir http://localhost:3000 en el navegador.

LOS TRES ROLES (contraseña demo1234 en los tres)
  a@a.cl  Encargado de cumplimiento
          Revisa la cola, descarta, escala, cierra con justificación,
          ingiere archivos y autora controles.
  b@b.cl  Comité de ética
          Resuelve únicamente las alertas escaladas. No ingiere ni autora
          controles. Existe por el problema de independencia: el encargado
          no puede cerrar una alerta sobre la persona de la que depende.
  c@c.cl  Auditor externo
          Sólo lectura de todo, incluida la traza de evidencia. No puede
          alterar nada: un evaluador que modifica lo que evalúa no es
          independiente. La Ley 20.393 art. 4, reformado por la Ley 21.595,
          exige evaluaciones periódicas por terceros independientes.

  Si el puerto 3000 está ocupado:  PUERTO=4000 ./INICIAR.sh

QUÉ CONTIENE
  praxi            ejecutable único: API e interfaz en un proceso
  web/             interfaz ya construida
  datos/mpd.db     base de datos con el catálogo de señales sembrado
  datos/compras-demo-v1.csv   compras, para el control de corrupción
  datos/pagos-demo-v1.csv     pagos, para el control de lavado de activos

NO REQUIERE
  Instalar Bun, Node, Docker ni el repositorio de código.
  Tampoco requiere conexión a internet: funciona sin red.

RECORRIDO SUGERIDO
  1. Alertas: la cola parte vacía.
  2. Ingesta: cargar datos/compras-demo-v1.csv
     Resultado: 34 compras, 5 alertas.
  3. Abrir la alerta de puntaje 1,00: muestra qué señal disparó, cuánto
     aportó cada una, y la ficha del control que la produjo.
  4. Tomar en revisión, abrir caso y cerrar con justificación.
     Cerrar sin justificación es rechazado por el sistema.
  5. Controles > Nuevo control: crear un control sin escribir código
     (código frac-compras-01, sólo la señal Fraccionamiento con peso 1,
     umbrales 0,5 / 0,5 / 0,8), guardar y pulsar Reevaluar.
     Aparece una alerta sobre una compra que el control sembrado
     puntuaba 0,15 y dejaba en silencio.

PARA EMPEZAR DE NUEVO
  Borrar datos/mpd.db y volver a generar el paquete, o pedir una copia
  limpia de la base al equipo.
LEEME

# 5. Demo data in varied estados, produced through the executable's real API.
echo "[5/5] Generando alertas de demostración en estados variados..."
./preparar-datos-demo.sh "$SALIDA"

# mpd.db ships WITH alertas: that is what should be on screen on arrival.
# A copy with an empty queue is kept as well, to demo ingesta from scratch.
cp "$SALIDA/datos/mpd.db" "$SALIDA/datos/mpd-con-alertas.db"
LIMPIA="$(pwd)/$SALIDA/datos/mpd-limpia.db"
rm -f "$LIMPIA"
( cd packages/db && bunx drizzle-kit push --dialect sqlite \
    --schema ./src/schema --url "file:$LIMPIA" --force >/dev/null 2>&1 )
DATABASE_URL="file:$LIMPIA" bun run packages/db/src/seed/mpd.ts >/dev/null

echo
echo "══ Listo ══"
du -sh "$SALIDA"
echo
echo "  Para probarlo:   cd $SALIDA && ./INICIAR.sh"
echo "  Para llevarlo:   copiar la carpeta $SALIDA/ completa"
