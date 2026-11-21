#!/usr/bin/env bash
# Prepares the demo database with alertas in varied estados, through the compiled
# executable's real API. Nothing is written to the database by hand: everything
# goes through the same paths a person uses.
#
# Usage:  ./preparar-datos-demo.sh dist-portable
#
# Leaves the queue like this:
#   1,00 alta   ABIERTA        <- the one walked through live
#   0,85 alta   ESCALADA       with a caso opened
#   0,85 alta   CERRADA        with justificación
#   0,65 media  EN REVISIÓN
#   0,55 media  DESCARTADA     with justificación
set -euo pipefail
cd "$(dirname "$0")"
RAIZ="$(pwd)"

PAQUETE="${1:-dist-portable}"
PUERTO=3999
BASE="http://localhost:${PUERTO}"
COOKIES="$(mktemp)"
trap 'rm -f "$COOKIES"' EXIT

cd "$PAQUETE"
WEB_DIR=./web DATABASE_URL="file:./datos/mpd.db" \
  BETTER_AUTH_URL="$BASE" CORS_ORIGIN="$BASE" \
  BETTER_AUTH_SECRET="demo-mpd-apt122-grupo7-secreto-local-32c" \
  PORT="$PUERTO" ./plataforma-mpd >/dev/null 2>&1 &
SERVIDOR=$!
trap 'kill $SERVIDOR 2>/dev/null || true; rm -f "$COOKIES"' EXIT

for _ in $(seq 1 30); do
  curl -sf -o /dev/null "$BASE/salud" && break
  sleep 1
done
curl -sf -o /dev/null "$BASE/salud" || { echo "el ejecutable no arrancó"; exit 1; }

api() { curl -s -b "$COOKIES" -H 'Content-Type: application/json' "$@"; }

# The three demo users, one per rol.
alta() {
  curl -s -o /dev/null -X POST "$BASE/api/auth/sign-up/email" -H 'Content-Type: application/json' \
    -d "{\"name\":\"$2\",\"email\":\"$1\",\"password\":\"demo1234\"}" || true
}
alta "a@a.cl" "Daniela Fuentes Carrasco"
alta "b@b.cl" "Rodrigo Aravena Soto"
alta "c@c.cl" "Claudia Mellado Rivas"

# The rol is written straight to the database: this iteration has no user
# administration screen and building one adds nothing to the prototype.
DB_DEMO="$(pwd)/datos/mpd.db"
cd "$RAIZ"
DATABASE_URL="file:$DB_DEMO" bun run packages/db/src/seed/roles.ts
cd "$RAIZ/$PAQUETE"

curl -s -c "$COOKIES" -o /dev/null -X POST "$BASE/api/auth/sign-in/email" \
  -H 'Content-Type: application/json' \
  -d '{"email":"a@a.cl","password":"demo1234"}'

# Ingesta of the compras file
python3 - <<'PY' > /tmp/carga-demo.json
import json
csv = open("datos/compras-demo-v1.csv", encoding="utf-8").read()
json.dump({"nombreArchivo": "compras-demo-v1.csv", "contenido": csv}, open("/tmp/carga-demo.json", "w"))
PY
api -X POST "$BASE/trpc/mpd.ingesta.subir" --data @/tmp/carga-demo.json \
  | python3 -c "import json,sys;r=json.load(sys.stdin)['result']['data'];print(f\"  ingesta compras: {r['filasAceptadas']} filas, {r['alertasCreadas']} alertas\")"

# Pagos: el segundo delito sobre otro tipo de evento, con el mismo motor.
python3 - <<'PY2' > /tmp/carga-pagos.json
import json
csv = open("datos/pagos-demo-v1.csv", encoding="utf-8").read()
json.dump({"nombreArchivo": "pagos-demo-v1.csv", "contenido": csv, "tipo": "pago"}, open("/tmp/carga-pagos.json", "w"))
PY2
api -X POST "$BASE/trpc/mpd.ingesta.subir" --data @/tmp/carga-pagos.json \
  | python3 -c "import json,sys;r=json.load(sys.stdin)['result']['data'];print(f\"  ingesta pagos:   {r['filasAceptadas']} filas, {r['alertasCreadas']} alertas\")"

# The alertas, highest score first
api "$BASE/trpc/mpd.alertas.listar" | python3 -c "
import json,sys
rows = json.load(sys.stdin)['result']['data']
open('/tmp/ids-demo.txt','w').write('\n'.join(r['id'] for r in rows))
print(f'  {len(rows)} alertas en la cola')
"
mapfile -t IDS < /tmp/ids-demo.txt

revisar() {
  api -X POST "$BASE/trpc/mpd.alertas.revisar" \
    -d "{\"alertaId\":\"$1\",\"accion\":\"$2\"$3}" >/dev/null
}

# [0] the highest score stays ABIERTA: that is the one walked through live.

# [1] escalada, with a caso opened
api -X POST "$BASE/trpc/mpd.casos.crear" -d "{\"alertaId\":\"${IDS[1]}\",\"resumen\":\"Tres adjudicaciones consecutivas sin competencia a un proveedor constituido dias antes y vinculado por apellido al solicitante. Se deriva al comite de etica.\"}" >/dev/null
revisar "${IDS[1]}" "escalar" ",\"justificacion\":\"Los indicios concurrentes ameritan investigacion formal. Se abre caso y se deriva al comite de etica.\""

# [2] cerrada with justificación
revisar "${IDS[2]}" "revisar" ""
revisar "${IDS[2]}" "cerrar" ",\"justificacion\":\"Revisada con el area de abastecimiento. La adjudicacion directa estaba autorizada por convenio marco vigente y el vinculo de apellido es homonimia sin relacion. Se cierra sin merito.\""

# [3] en revisión
revisar "${IDS[3]}" "revisar" ""

# [4] descartada with justificación
revisar "${IDS[4]}" "descartar" ",\"justificacion\":\"Proveedor unico certificado en el pais para el servicio. La ausencia de competencia es estructural del mercado y no una preferencia del solicitante.\""

# Un cierre con la MISMA justificacion que otro, para que el meta-control sobre
# los cierres tenga algo que mostrar: una frase repetida es la firma de un
# tramite y no de una revision. Es narrativa plantada, igual que el
# fraccionamiento del CSV, y se declara como tal.
BOILERPLATE="Revisado sin merito. Operacion habitual del giro."
PAGOS=$(api "$BASE/trpc/mpd.alertas.listar" | python3 -c "
import json,sys
rows = json.load(sys.stdin)['result']['data']
abiertas = [r['id'] for r in rows if r['controlCodigo']=='lav-pagos-01' and r['estado']=='abierta']
print('\n'.join(abiertas[1:]))
")
for AID in $PAGOS; do
  revisar "$AID" "descartar" ",\"justificacion\":\"$BOILERPLATE\""
done
revisar "${IDS[4]}" "descartar" ",\"justificacion\":\"$BOILERPLATE\"" 2>/dev/null || true

echo "  estados aplicados"
api "$BASE/trpc/mpd.alertas.listar" | python3 -c "
import json,sys
for r in json.load(sys.stdin)['result']['data']:
    print(f\"    {r['score']:.2f} {r['banda']:5} {r['estado']}\")"

kill $SERVIDOR 2>/dev/null || true
rm -f /tmp/carga-demo.json /tmp/carga-pagos.json /tmp/ids-demo.txt
echo "  base de demostracion lista"
