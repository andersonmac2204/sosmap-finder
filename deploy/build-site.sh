#!/usr/bin/env bash
# Monta a pasta publicável do SoSMap Finder (para Cloudflare Pages / GitHub Pages).
# Uso: bash deploy/build-site.sh <pasta-sosmap> <saida>
set -euo pipefail
SRC="${1:?pasta sosmap}"; OUT="${2:?pasta de saida}"
rm -rf "$OUT"; mkdir -p "$OUT/enel" "$OUT/ambiental" "$OUT/dados"
cp -r "$SRC/app" "$OUT/app"
cp -r "$SRC/enel/src" "$OUT/enel/src"
cp "$SRC/ambiental/ambiental.js" "$OUT/ambiental/"
cp -r "$SRC/ambiental/dados" "$OUT/ambiental/dados"
cp -r "$SRC/dados/enel" "$OUT/dados/enel"
cp -r "$SRC/mapa" "$OUT/mapa"                 # mapa offline do CE (partes do PMTiles)
mkdir -p "$OUT/apk" && cp "$SRC/apk/sosmap-finder.apk" "$OUT/apk/"
cp -r "$SRC/.well-known" "$OUT/.well-known"   # assetlinks: APK abre em tela cheia
cat > "$OUT/index.html" <<'HTML'
<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=app/"><title>SoSMap Finder</title><a href="app/">Abrir SoSMap Finder</a>
HTML
cat > "$OUT/_headers" <<'H'
/app/sw.js
  Cache-Control: no-cache
/dados/enel/tiles/*
  Cache-Control: public, max-age=86400
/ambiental/dados/car/*
  Cache-Control: public, max-age=86400
/apk/*
  Content-Type: application/vnd.android.package-archive
H
echo "Arquivos: $(find "$OUT" -type f | wc -l)  Tamanho: $(du -sh "$OUT" | cut -f1)"
find "$OUT" -type f -size +25M -print | sed 's/^/ACIMA DE 25 MB: /'
