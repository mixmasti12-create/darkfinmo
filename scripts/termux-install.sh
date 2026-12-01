#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

if ! command -v pkg >/dev/null 2>&1; then
  echo "This installer must run inside Termux on Android." >&2
  exit 1
fi

echo "Updating Termux packages..."
pkg update -y
pkg upgrade -y
echo "Installing Node.js LTS, llama.cpp server and Git..."
pkg install -y nodejs-lts llama-cpp git curl

echo
echo "Checking the phone runtime..."
node --version
node --input-type=module -e 'import { DatabaseSync } from "node:sqlite"; const db = new DatabaseSync(":memory:"); db.close(); process.stdout.write("Node SQLite: ready\n");'
llama-server --version
echo
echo "Termux prerequisites installed."
echo "Next: download a GGUF model, then run:"
echo "  bash scripts/termux-phone-start.sh \$HOME/.darkfinmo/models/Qwen3.5-0.8B-Q4_K_M.gguf"
