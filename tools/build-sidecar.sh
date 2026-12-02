#!/usr/bin/env bash
# Build the PyInstaller sidecar that ships with the Tauri app.
# Requires uv + network on the first run (downloads managed Python 3.12).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
GEN="$ROOT/services/gen"
BIN_DIR="$ROOT/apps/desktop/src-tauri/binaries"
TRIPLE="$(rustc -vV | sed -n 's/host: //p')"

cd "$GEN"

if [ ! -x ".build-venv/bin/python" ]; then
  echo "==> creating sidecar build venv (Python 3.12)"
  uv venv .build-venv --python 3.12
fi

echo "==> installing build dependencies"
uv pip install --python .build-venv/bin/python \
  "fastapi>=0.165" "uvicorn>=0.30" "pydantic>=2.7" "pillow>=11" "httpx>=0.27" "pyinstaller>=6.10"

echo "==> running PyInstaller"
.build-venv/bin/pyinstaller \
  --noconfirm --clean --onefile \
  --name aigm-gen \
  --paths . \
  --collect-all uvicorn \
  --collect-all fastapi \
  --collect-all starlette \
  --collect-all pydantic \
  --collect-all pydantic_core \
  --collect-all PIL \
  --collect-submodules app \
  --exclude-module pytest \
  sidecar.py

mkdir -p "$BIN_DIR"
cp dist/aigm-gen "$BIN_DIR/aigm-gen-$TRIPLE"
chmod +x "$BIN_DIR/aigm-gen-$TRIPLE"
echo "==> sidecar: $BIN_DIR/aigm-gen-$TRIPLE"
ls -lh "$BIN_DIR/aigm-gen-$TRIPLE"
