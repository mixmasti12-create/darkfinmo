#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

MODEL_PATH="${1:-${DARKFINMO_GGUF_MODEL:-}}"
if [ -z "$MODEL_PATH" ] || [ ! -s "$MODEL_PATH" ]; then
  echo "Usage: bash scripts/termux-phone-start.sh <path-to-model.gguf>" >&2
  echo "Run scripts/termux-download-small-model.sh for the optional small starter model." >&2
  exit 2
fi
if ! command -v llama-server >/dev/null 2>&1; then
  echo "llama-server is missing. Run bash scripts/termux-install.sh first." >&2
  exit 2
fi
if ! node --input-type=module -e 'import { DatabaseSync } from "node:sqlite"; new DatabaseSync(":memory:").close()' >/dev/null 2>&1; then
  echo "Node.js with node:sqlite is required. Run bash scripts/termux-install.sh." >&2
  exit 2
fi

DARKFINMO_HOME="$HOME/.darkfinmo"
mkdir -p "$DARKFINMO_HOME"
chmod 700 "$DARKFINMO_HOME"
LOCAL_AGENT_TOKEN_FILE="$DARKFINMO_HOME/agent-os-token"
if [ ! -s "$LOCAL_AGENT_TOKEN_FILE" ]; then
  umask 077
  od -An -N32 -tx1 /dev/urandom | tr -d ' \n' > "$LOCAL_AGENT_TOKEN_FILE"
  chmod 600 "$LOCAL_AGENT_TOKEN_FILE"
fi
chmod 600 "$LOCAL_AGENT_TOKEN_FILE"
DARKFINMO_AGENT_OS_TOKEN="$(tr -d '\r\n' < "$LOCAL_AGENT_TOKEN_FILE")"
if ! [[ "$DARKFINMO_AGENT_OS_TOKEN" =~ ^[0-9a-f]{64}$ ]]; then
  echo "The stored local Agent OS token is invalid. Remove $LOCAL_AGENT_TOKEN_FILE and restart to generate a new one." >&2
  exit 1
fi
export DARKFINMO_AGENT_OS_TOKEN
LLAMA_LOG="$DARKFINMO_HOME/llama-server.log"
LLAMA_PID_FILE="$DARKFINMO_HOME/llama-server.pid"
LLAMA_PID=""

cleanup() {
  if [ -n "$LLAMA_PID" ] && kill -0 "$LLAMA_PID" 2>/dev/null; then
    kill "$LLAMA_PID" 2>/dev/null || true
    wait "$LLAMA_PID" 2>/dev/null || true
  fi
  if command -v termux-wake-unlock >/dev/null 2>&1; then termux-wake-unlock >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT INT TERM

if command -v termux-wake-lock >/dev/null 2>&1; then termux-wake-lock >/dev/null 2>&1 || true; fi

if ! curl --fail --silent http://127.0.0.1:8080/health | grep -q '"status"[[:space:]]*:[[:space:]]*"ok"'; then
  echo "Starting phone-local llama.cpp server..."
  nohup llama-server \
    --model "$MODEL_PATH" \
    --host 127.0.0.1 \
    --port 8080 \
    --ctx-size "${DARKFINMO_CONTEXT_SIZE:-4096}" \
    --parallel 1 \
    --jinja \
    >"$LLAMA_LOG" 2>&1 &
  LLAMA_PID=$!
  echo "$LLAMA_PID" > "$LLAMA_PID_FILE"

  READY=0
  for attempt in $(seq 1 120); do
    if curl --fail --silent http://127.0.0.1:8080/health | grep -q '"status"[[:space:]]*:[[:space:]]*"ok"'; then
      READY=1
      break
    fi
    if ! kill -0 "$LLAMA_PID" 2>/dev/null; then
      echo "llama-server stopped during startup. Recent log:" >&2
      tail -n 60 "$LLAMA_LOG" >&2 || true
      exit 1
    fi
    sleep 2
  done
  if [ "$READY" -ne 1 ]; then
    echo "llama-server did not become ready within four minutes. Recent log:" >&2
    tail -n 60 "$LLAMA_LOG" >&2 || true
    exit 1
  fi
else
  echo "A healthy llama.cpp server is already listening on 127.0.0.1:8080."
fi

export DARKFINMO_MODEL_PROVIDER="llama.cpp"
export DARKFINMO_LLAMA_CPP_ORIGIN="http://127.0.0.1:8080"
export DARKFINMO_AGENT_OS_PORT="${DARKFINMO_AGENT_OS_PORT:-4317}"
export DARKFINMO_AGENT_OS_DB_PATH="${DARKFINMO_AGENT_OS_DB_PATH:-$DARKFINMO_HOME/agent-os.sqlite}"
export DARKFINMO_AGENT_OS_ALLOWED_ORIGINS="https://darkfinmo-entity-core-release-candidate.onrender.com"

echo
echo "Phone-local inference is ready."
echo "Keep this Termux session open while using DarkFinMo in Chrome on this same phone."
echo "Model server: http://127.0.0.1:8080"
echo "Agent OS:     http://127.0.0.1:$DARKFINMO_AGENT_OS_PORT"
printf "Termux pairing token (paste into the Android companion): %s\\n" "$DARKFINMO_AGENT_OS_TOKEN"
echo "The token is stored in $LOCAL_AGENT_TOKEN_FILE with owner-only file permissions."
echo "This token is shown only in this local Termux session; do not share screenshots or logs containing it."
echo "Automatic worker remains disabled by default."
echo "No cloud inference or paid API fallback is configured."
echo

node agent-os/server.mjs
