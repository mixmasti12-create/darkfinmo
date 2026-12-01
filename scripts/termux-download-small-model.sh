#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

if ! command -v curl >/dev/null 2>&1; then
  echo "Run scripts/termux-install.sh first." >&2
  exit 1
fi

MODEL_DIR="${DARKFINMO_MODEL_DIR:-$HOME/.darkfinmo/models}"
MODEL_NAME="Qwen3.5-0.8B-Q4_K_M.gguf"
MODEL_URL="https://huggingface.co/axteam/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_K_M.gguf?download=true"
mkdir -p "$MODEL_DIR"
MODEL_PATH="$MODEL_DIR/$MODEL_NAME"

if [ -s "$MODEL_PATH" ]; then
  echo "Model already exists: $MODEL_PATH"
  exit 0
fi

echo "Downloading the small Qwen3.5 0.8B Q4_K_M GGUF model (about half a gigabyte)."
echo "This is an initial functionality model, not a validated financial forecaster."
curl --fail --location --retry 3 --retry-delay 2 "$MODEL_URL" --output "$MODEL_PATH"
if [ ! -s "$MODEL_PATH" ]; then
  rm -f "$MODEL_PATH"
  echo "Model download failed or returned an empty file." >&2
  exit 1
fi
echo "Model saved: $MODEL_PATH"
