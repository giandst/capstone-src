#!/usr/bin/env bash
# Empaqueta la aplicación en una carpeta portable que corre en cualquier máquina
# Linux x64, sin Bun, sin Node, sin el repositorio y sin Docker.
#
#   ./empaquetar.sh
#
# Produce dist-portable/ con el ejecutable, la web construida, la base sembrada y
# el CSV de demostración. Esa carpeta se copia a un pendrive y funciona.
set -euo pipefail
cd "$(dirname "$0")"

SALIDA="dist-portable"
# El puerto queda horneado en la interfaz, porque la URL de la API se resuelve en
# tiempo de construccion. Para otro puerto: PUERTO=4000 ./empaquetar.sh
PUERTO_APP="${PUERTO:-3000}"
echo "══ Empaquetando la Plataforma MPD (puerto ${PUERTO_APP}) ══"

rm -rf "$SALIDA"
mkdir -p "$SALIDA/web" "$SALIDA/datos"

# 1. La web, apuntando al mismo origen: el ejecutable sirve API y web en un puerto.
echo "[1/5] Construyendo la interfaz..."
( cd apps/web && VITE_SERVER_URL="http://localhost:${PUERTO_APP}" \
    bunx vite build --outDir "../../$SALIDA/web" --emptyOutDir )

# 2. El servidor como ejecutable único.
echo "[2/5] Compilando el servidor a un ejecutable..."
# libsql queda externo: su binario nativo no puede embeberse, y la carga diferida
# en packages/db hace que nunca se resuelva con una base en archivo local.
bun build --compile --minify \
  --external @libsql/client \
  ./apps/server/src/index.ts \
  --outfile "$SALIDA/plataforma-mpd"

# 3. La base de datos sembrada: catálogo de señales y el control inicial.
echo "[3/5] Preparando la base de datos..."
DB_ABS="$(pwd)/$SALIDA/datos/mpd.db"
rm -f "$DB_ABS"
# drizzle-kit se ejecuta desde packages/db porque ahi resuelve drizzle-orm.
( cd packages/db && bunx drizzle-kit push --dialect sqlite \
    --schema ./src/schema --url "file:$DB_ABS" --force >/dev/null 2>&1 )
set -a; . apps/server/.env; set +a
DATABASE_URL="file:$DB_ABS" bun run packages/db/src/seed/mpd.ts >/dev/null

# 4. El CSV de demostración y el lanzador.
echo "[4/5] Copiando datos de demostración y lanzador..."
cp datasets/demo/compras-demo-v1.csv "$SALIDA/datos/"

cat > "$SALIDA/INICIAR.sh" <<'LANZADOR'
#!/usr/bin/env bash
# Inicia la Plataforma MPD. No requiere instalar nada.
set -euo pipefail
cd "$(dirname "$0")"

PUERTO="${PUERTO:-PUERTO_HORNEADO}"

if [[ "$PUERTO" != "PUERTO_HORNEADO" ]]; then
  echo "AVISO: la interfaz fue construida para el puerto PUERTO_HORNEADO."
  echo "       En otro puerto la pagina carga pero no alcanza la API."
  echo "       Para cambiarlo:  PUERTO=$PUERTO ./empaquetar.sh"
  echo
fi

# Si el puerto esta ocupado, el ejecutable no puede tomarlo y lo que se ve en
# pantalla es lo que sirve el otro proceso: datos que no son los de este paquete.
# Se comprueba el PUERTO y no el nombre del proceso, porque cualquier cosa puede
# tenerlo (un servidor de desarrollo, otra copia del paquete).
if ss -tln 2>/dev/null | grep -q ":${PUERTO} "; then
  echo "El puerto ${PUERTO} esta ocupado por otro proceso."
  echo
  echo "  Para ver quien lo tiene:   ss -tlnp | grep :${PUERTO}"
  echo "  Para usar otro puerto:     PUERTO=4000 ./INICIAR.sh"
  echo
  exit 1
fi

# Por defecto arranca con alertas ya cargadas en estados variados.
# --limpia arranca con la cola vacia, para mostrar la ingesta desde cero.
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

# Alta del usuario de demostración. Si ya existe, el endpoint falla y se ignora.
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

  Archivo para la demostración:
    datos/compras-demo-v1.csv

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
  plataforma-mpd   ejecutable único: API e interfaz en un proceso
  web/             interfaz ya construida
  datos/mpd.db     base de datos con el catálogo de señales sembrado
  datos/compras-demo-v1.csv   archivo de compras para la demostración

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

# 5. Datos de demostracion con estados variados, por la API real del ejecutable.
echo "[5/5] Generando alertas de demostración en estados variados..."
./preparar-datos-demo.sh "$SALIDA"

# mpd.db queda CON alertas: es lo que se quiere ver al entrar.
# Se guarda tambien una copia con la cola vacia, para mostrar la ingesta desde cero.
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
