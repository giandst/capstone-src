#!/usr/bin/env bash
# Arranca la demostración desde un punto conocido.
#
#   ./demo.sh           reinicia la base y levanta la aplicación
#   ./demo.sh --cargado reinicia, carga el CSV y levanta (si falla la carga en vivo)
#
# Funciona en cualquier red, incluso sin red: todo apunta a localhost.
set -euo pipefail
cd "$(dirname "$0")"

CARGADO=false
[[ "${1:-}" == "--cargado" ]] && CARGADO=true

echo "Deteniendo instancias previas..."
for p in $(ss -tlnp 2>/dev/null | grep -oP ':300[01].*pid=\K[0-9]+' || true); do
  kill "$p" 2>/dev/null || true
done
sleep 2

if $CARGADO; then
  echo "Usando la base de respaldo ya cargada..."
  cp packages/db/demo-fallback.db packages/db/demo.db
else
  echo "Reiniciando la base al punto de partida..."
  bun run db:reset-demo >/dev/null 2>&1
fi

echo "Levantando la aplicación..."
nohup bun run dev > /tmp/demo-mpd.log 2>&1 &

for _ in $(seq 1 30); do
  if curl -sf -o /dev/null http://localhost:3000/trpc/healthCheck \
     && curl -sf -o /dev/null http://localhost:3001/; then
    break
  fi
  sleep 1
done

if ! curl -sf -o /dev/null http://localhost:3001/; then
  echo "LA APLICACIÓN NO RESPONDIÓ. Revisa /tmp/demo-mpd.log"
  exit 1
fi

# Alta del usuario de demostración. Si ya existe, el endpoint falla y se ignora:
# así una base recreada desde cero queda igualmente usable.
curl -s -o /dev/null -X POST http://localhost:3000/api/auth/sign-up/email \
  -H 'Content-Type: application/json' -H 'Origin: http://localhost:3001' \
  -d '{"name":"Encargada de Cumplimiento","email":"a@a.cl","password":"demo1234"}' || true

cat <<'GUION'

════════════════════════════════════════════════════════════════════
  LISTO          http://localhost:3001
  Credenciales   a@a.cl   /   demo1234
════════════════════════════════════════════════════════════════════

  1. Alertas            la cola parte vacía
  2. Ingesta            subir datasets/demo/compras-demo-v1.csv
                        -> 34 compras, 5 alertas
  3. Abrir la de 1,00   desglose por señal + ficha del control
                        (este es el momento que importa: no que
                         detectó, sino POR QUÉ)
  4. Decidir            tomar en revisión -> abrir caso ->
                        cerrar con justificación
                        probar cerrar sin justificación: lo rechaza
  5. Controles          "Nuevo control":
                           código   frac-compras-01
                           nombre   Fraccionamiento para eludir aprobación
                           señal    sólo Fraccionamiento, peso 1
                           umbrales alerta 0,5  media 0,5  alta 0,8
                        Crear -> Reevaluar
                        -> aparece PLT-D-0003, una compra que el
                           control sembrado puntuaba 0,15 y dejaba
                           en silencio

  Para volver a empezar:  ./demo.sh
  Si la carga en vivo falla:  ./demo.sh --cargado  (arranca en el paso 3)
  Registro de la app:  /tmp/demo-mpd.log

GUION
