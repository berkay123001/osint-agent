#!/usr/bin/env bash
#
# OSINT Agent — backend (webServer :3000) + React UI (Vite :5173) tek komutla.
#
#   ./start-ui.sh          # ikisini başlat, logları ekrana bas
#   ./start-ui.sh --open   # başlat ve tarayıcıyı aç
#
# Ctrl+C her iki süreci de kapatır.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

BACKEND_PORT="${WEB_PORT:-3000}"
UI_PORT=5173
LOG_DIR="$ROOT/.logs"
OPEN_BROWSER=0

for arg in "$@"; do
  case "$arg" in
    --open) OPEN_BROWSER=1 ;;
    -h|--help)
      sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \?//'
      exit 0
      ;;
    *) echo "Bilinmeyen argüman: $arg" >&2; exit 1 ;;
  esac
done

mkdir -p "$LOG_DIR"

port_busy() {
  # 0 döner => port dolu
  (command -v ss >/dev/null && ss -tln 2>/dev/null | grep -q ":$1 ") \
    || (command -v lsof >/dev/null && lsof -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1)
}

PIDS=()

cleanup() {
  echo ""
  echo "▸ Kapatılıyor…"
  for pid in "${PIDS[@]:-}"; do
    [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
  done
  # Alt süreçler (tsx/vite child'ları) için process grubunu da temizle
  wait 2>/dev/null || true
  exit 0
}
trap cleanup INT TERM

# ── Ön kontroller ─────────────────────────────────────
if [ ! -f .env ]; then
  echo "⚠  .env bulunamadı — OPENROUTER_API_KEY ve NEO4J_* değişkenleri gerekli."
fi

if [ ! -d node_modules ]; then
  echo "▸ Kök bağımlılıklar kuruluyor…"
  npm install
fi

if [ ! -d react-ui/node_modules ]; then
  echo "▸ UI bağımlılıkları kuruluyor…"
  npm --prefix react-ui install
fi

# ── Backend ───────────────────────────────────────────
if port_busy "$BACKEND_PORT"; then
  echo "▸ Backend zaten :$BACKEND_PORT üzerinde çalışıyor, yeniden başlatılmıyor."
else
  echo "▸ Backend başlatılıyor → http://localhost:$BACKEND_PORT"
  npm run web >"$LOG_DIR/backend.log" 2>&1 &
  PIDS+=($!)

  for i in $(seq 1 40); do
    port_busy "$BACKEND_PORT" && break
    if [ "$i" -eq 40 ]; then
      echo "✗ Backend 20sn içinde açılmadı. Log:"
      tail -30 "$LOG_DIR/backend.log"
      cleanup
    fi
    sleep 0.5
  done
fi

# ── Frontend ──────────────────────────────────────────
if port_busy "$UI_PORT"; then
  echo "▸ UI zaten :$UI_PORT üzerinde çalışıyor, yeniden başlatılmıyor."
else
  echo "▸ UI başlatılıyor → http://localhost:$UI_PORT"
  npm --prefix react-ui run dev >"$LOG_DIR/ui.log" 2>&1 &
  PIDS+=($!)

  for i in $(seq 1 40); do
    port_busy "$UI_PORT" && break
    if [ "$i" -eq 40 ]; then
      echo "✗ UI 20sn içinde açılmadı. Log:"
      tail -30 "$LOG_DIR/ui.log"
      cleanup
    fi
    sleep 0.5
  done
fi

echo ""
echo "  ✓ Arayüz    http://localhost:$UI_PORT"
echo "  ✓ Backend   http://localhost:$BACKEND_PORT"
echo "  · Loglar    $LOG_DIR/{backend,ui}.log"
echo "  · Çıkmak için Ctrl+C"
echo ""

if [ "$OPEN_BROWSER" -eq 1 ]; then
  (command -v xdg-open >/dev/null && xdg-open "http://localhost:$UI_PORT" >/dev/null 2>&1) \
    || (command -v open >/dev/null && open "http://localhost:$UI_PORT") \
    || true
fi

# Her iki servisin logunu canlı akıt
tail -f "$LOG_DIR/backend.log" "$LOG_DIR/ui.log" &
PIDS+=($!)

wait
