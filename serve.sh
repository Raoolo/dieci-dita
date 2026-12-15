#!/usr/bin/env bash
# Avvia il gioco su http://localhost:8800 (raggiungibile anche dagli altri dispositivi della rete).
# Non serve nessuna dipendenza: è solo un server di file statici.
set -euo pipefail
cd "$(dirname "$0")"
PORT="${PORT:-8800}"
echo "Dieci Dita → http://localhost:$PORT/suona.html  (dagli altri dispositivi: http://<indirizzo-di-questa-macchina>:$PORT/suona.html)"
exec python3 -m http.server "$PORT" --bind 0.0.0.0
