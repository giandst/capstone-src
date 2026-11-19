#!/usr/bin/env bash
# Prepara la base de demostración con alertas en estados variados, usando la API
# real del ejecutable ya compilado. Nada se escribe a mano en la base: todo pasa
# por los mismos caminos que usa una persona.
#
# Uso:  ./preparar-datos-demo.sh dist-portable
#
# Deja la cola así:
#   1,00 alta   ABIERTA        <- la del recorrido en vivo
#   0,85 alta   ESCALADA       con caso abierto
#   0,85 alta   CERRADA        con justificación
#   0,65 media  EN REVISIÓN
#   0,55 media  DESCARTADA     con justificación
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

# Los tres usuarios de la demostración, uno por rol.
alta() {
  curl -s -o /dev/null -X POST "$BASE/api/auth/sign-up/email" -H 'Content-Type: application/json' \
    -d "{\"name\":\"$2\",\"email\":\"$1\",\"password\":\"demo1234\"}" || true
}
alta "a@a.cl" "Encargada de Cumplimiento"
alta "b@b.cl" "Comité de Ética"
alta "c@c.cl" "Auditor Externo"

# El rol se asigna directamente en la base: no hay pantalla de administración de
# usuarios en esta iteración y crearla no aporta al argumento del prototipo.
DB_DEMO="$(pwd)/datos/mpd.db"
cd "$RAIZ"
DATABASE_URL="file:$DB_DEMO" bun run packages/db/src/seed/roles.ts
cd "$RAIZ/$PAQUETE"

curl -s -c "$COOKIES" -o /dev/null -X POST "$BASE/api/auth/sign-in/email" \
  -H 'Content-Type: application/json' \
  -d '{"email":"a@a.cl","password":"demo1234"}'

# Ingesta del archivo de compras
python3 - <<'PY' > /tmp/carga-demo.json
import json
csv = open("datos/compras-demo-v1.csv", encoding="utf-8").read()
json.dump({"nombreArchivo": "compras-demo-v1.csv", "contenido": csv}, open("/tmp/carga-demo.json", "w"))
PY
api -X POST "$BASE/trpc/mpd.ingesta.subir" --data @/tmp/carga-demo.json \
  | python3 -c "import json,sys;r=json.load(sys.stdin)['result']['data'];print(f\"  ingesta: {r['filasAceptadas']} compras, {r['alertasCreadas']} alertas\")"

# Las alertas, de mayor a menor score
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

# [0] la de mayor score queda ABIERTA: es la del recorrido en vivo.

# [1] escalada, con caso abierto
api -X POST "$BASE/trpc/mpd.casos.crear" -d "{\"alertaId\":\"${IDS[1]}\",\"resumen\":\"Tres adjudicaciones consecutivas sin competencia a un proveedor constituido dias antes y vinculado por apellido al solicitante. Se deriva al comite de etica.\"}" >/dev/null
revisar "${IDS[1]}" "escalar" ",\"justificacion\":\"Los indicios concurrentes ameritan investigacion formal. Se abre caso y se deriva al comite de etica.\""

# [2] cerrada con justificacion
revisar "${IDS[2]}" "revisar" ""
revisar "${IDS[2]}" "cerrar" ",\"justificacion\":\"Revisada con el area de abastecimiento. La adjudicacion directa estaba autorizada por convenio marco vigente y el vinculo de apellido es homonimia sin relacion. Se cierra sin merito.\""

# [3] en revision
revisar "${IDS[3]}" "revisar" ""

# [4] descartada con justificacion
revisar "${IDS[4]}" "descartar" ",\"justificacion\":\"Proveedor unico certificado en el pais para el servicio. La ausencia de competencia es estructural del mercado y no una preferencia del solicitante.\""

echo "  estados aplicados"
api "$BASE/trpc/mpd.alertas.listar" | python3 -c "
import json,sys
for r in json.load(sys.stdin)['result']['data']:
    print(f\"    {r['score']:.2f} {r['banda']:5} {r['estado']}\")"

kill $SERVIDOR 2>/dev/null || true
rm -f /tmp/carga-demo.json /tmp/ids-demo.txt
echo "  base de demostracion lista"
