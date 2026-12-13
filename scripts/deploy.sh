#!/usr/bin/env bash
# Copia el proyecto al servidor y levanta el panel con Docker.
# Uso: SERVIDOR=at1@<ip> scripts/deploy.sh   (opcional: DESTINO=/home/at1/qa-hisense)
set -euo pipefail

SERVIDOR="${SERVIDOR:?Define SERVIDOR=usuario@ip}"
DESTINO="${DESTINO:-~/qa-hisense}"
cd "$(dirname "$0")/.."

echo "Copiando a $SERVIDOR:$DESTINO"
ssh "$SERVIDOR" "mkdir -p $DESTINO/artifacts $DESTINO/agent/reportes"
rsync -az --delete \
  --exclude node_modules --exclude .playwright --exclude artifacts --exclude 'agent/reportes' \
  --exclude 'qa/evidencia' --exclude '*.png' --exclude '.env' --exclude '.git' \
  ./ "$SERVIDOR:$DESTINO/"

ssh "$SERVIDOR" bash -s <<EOF
set -e
cd $DESTINO
if [ ! -f .env ]; then
  cp .env.example .env
  echo "Creé .env desde .env.example: completa TV_PASSWORD y UI_TOKEN en $DESTINO/.env"
fi
docker compose up -d --build
docker compose ps
EOF

echo "Panel: http://${SERVIDOR#*@}:8080 (o el UI_PORT de $DESTINO/.env)"
