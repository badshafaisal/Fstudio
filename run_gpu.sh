#!/usr/bin/env bash
set -e
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

NEED_INSTALL=0
if [ ! -x "$ROOT_DIR/runtime/venv/bin/python" ]; then NEED_INSTALL=1; fi
if [ ! -x "$ROOT_DIR/runtime/node/bin/node" ]; then NEED_INSTALL=1; fi
if [ ! -x "$ROOT_DIR/runtime/ffmpeg/ffmpeg" ] || [ ! -x "$ROOT_DIR/runtime/ffmpeg/ffprobe" ]; then NEED_INSTALL=1; fi
if [ -f "$ROOT_DIR/frontend/package.json" ] && [ ! -d "$ROOT_DIR/frontend/node_modules" ]; then NEED_INSTALL=1; fi

if [ "$NEED_INSTALL" = "1" ]; then
    echo "Runtime components missing. Running install.sh --gpu first..."
    "$ROOT_DIR/install.sh" --gpu
fi
exec "$ROOT_DIR/runtime/venv/bin/python" "$ROOT_DIR/scripts/launch.py" --device cuda "$@"
