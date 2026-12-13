#!/bin/bash
# Copia un ticket al portapapeles como texto plano para pegarlo en Jira.
# Uso:
#   qa/copiar.sh PE 01 titulo   -> copia la primera línea (campo Resumen)
#   qa/copiar.sh PE 01          -> copia el resto (campo Descripción)
#   qa/copiar.sh PE             -> lista los tickets disponibles

cd "$(dirname "$0")/tickets_txt" || exit 1

region="$1"
num="$2"
parte="$3"

if [ -z "$region" ] || [ ! -d "$region" ]; then
  echo "Regiones: $(ls -d */ | tr -d '/' | tr '\n' ' ')"
  exit 1
fi

if [ -z "$num" ]; then
  ls "$region"
  exit 0
fi

file=$(ls "$region"/"$num"-*.txt 2>/dev/null | head -1)
if [ -z "$file" ]; then
  echo "No existe el ticket $num en $region"
  exit 1
fi

if [ "$parte" = "titulo" ]; then
  head -1 "$file" | tr -d '\n' | LC_ALL=en_US.UTF-8 pbcopy
  echo "Título copiado: $(head -1 "$file")"
else
  tail -n +3 "$file" | LC_ALL=en_US.UTF-8 pbcopy
  echo "Descripción copiada de $(basename "$file") ($(tail -n +3 "$file" | wc -l | tr -d ' ') renglones)"
fi
