#!/usr/bin/env bash
# Scarica i quattro campioni di pianoforte usati da suona.html e ne verifica l'impronta.
# Fonte fissata a un commit di Tonejs/audio; licenza CC BY 3.0 (vedi README.md in questa cartella).
set -euo pipefail
cd "$(dirname "$0")"
COMMIT=efd8296360f9526e379bfbe5c1698ff54d6a1d34
BASE="https://raw.githubusercontent.com/Tonejs/audio/$COMMIT/salamander"
for n in Fs3 C4 Ds4 Fs4; do
  [ -s "$n.mp3" ] || curl -sfL -o "$n.mp3" "$BASE/$n.mp3"
done
sha256sum -c <<'SUMS'
960fefd90f56608b7edf958dadfeca893cff5744ab9034d61e419401fe45ce9c  Fs3.mp3
689eaa4c2fd7f29a2cc0e386eec462156d523a87d701269e5e2458e66056f4f6  C4.mp3
663e8bb3e2d0fa23a30526dcd7ab0e42609c193c07025647ef46badcf81ec211  Ds4.mp3
613652f5c96e35736ce6a46bc4ddb6ba1076d1fb16a35a4c22c14e67efdde57c  Fs4.mp3
SUMS
