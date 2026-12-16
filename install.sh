#!/usr/bin/env bash
set -e

# Detect Fstudio root folder dynamically (no hardcoded paths)
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_VERSION="v22.14.0"

# Optional flag: ./install.sh --cpu or ./install.sh --gpu (default: auto)
MODE="auto"
if [ "${1:-}" = "--cpu" ]; then MODE="cpu"; fi
if [ "${1:-}" = "--gpu" ]; then MODE="gpu"; fi

# Ensure all local folders exist after a fresh git clone
mkdir -p "$ROOT_DIR"/{projects,data,models,modules,runtime/bin,runtime/python,runtime/ffmpeg,cache/{uv,hf,npm,previews,tmp}}

# Create local .env from template if missing
if [ ! -f "$ROOT_DIR/.env" ]; then
    cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
fi

# Download standalone portable uv inside runtime/bin
UV_BIN="$ROOT_DIR/runtime/bin/uv"
if [ ! -x "$UV_BIN" ]; then
    echo "Downloading portable uv..."
    curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR="$ROOT_DIR/runtime/bin" UV_NO_MODIFY_PATH=1 sh
fi

# Keep all downloaded Python binaries and caches inside Fstudio/
export UV_CACHE_DIR="$ROOT_DIR/cache/uv"
export UV_PYTHON_INSTALL_DIR="$ROOT_DIR/runtime/python"
export TMPDIR="$ROOT_DIR/cache/tmp"

# Auto-download portable Python 3.12 and create relocatable venv if missing
if [ ! -x "$ROOT_DIR/runtime/venv/bin/python" ]; then
    echo "Setting up portable Python 3.12 and virtual environment..."
    "$UV_BIN" venv "$ROOT_DIR/runtime/venv" --python 3.12 --python-preference only-managed --relocatable
fi

# Install core backend packages (works on all CPU and GPU machines)
echo "Installing core backend packages..."
"$UV_BIN" pip install --python "$ROOT_DIR/runtime/venv/bin/python" -r "$ROOT_DIR/backend/requirements.txt"

# Install NVIDIA CUDA libraries only if requested or an NVIDIA GPU is detected
INSTALL_GPU=0
if [ "$MODE" = "gpu" ]; then
    INSTALL_GPU=1
elif [ "$MODE" = "auto" ] && command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi >/dev/null 2>&1; then
    INSTALL_GPU=1
fi

if [ "$INSTALL_GPU" = "1" ]; then
    echo "NVIDIA GPU detected. Installing GPU acceleration packages..."
    "$UV_BIN" pip install --python "$ROOT_DIR/runtime/venv/bin/python" -r "$ROOT_DIR/backend/requirements-gpu.txt"
else
    echo "CPU mode selected or no NVIDIA GPU found. Skipping CUDA packages."
fi

# Auto-download portable Node.js inside runtime/node
NODE_DIR="$ROOT_DIR/runtime/node"
NODE_BIN="$NODE_DIR/bin/node"
NPM_BIN="$NODE_DIR/bin/npm"

if [ ! -x "$NODE_BIN" ]; then
    ARCH="$(uname -m)"
    case "$ARCH" in
        x86_64) NODE_ARCH="x64" ;;
        aarch64|arm64) NODE_ARCH="arm64" ;;
        *) echo "Unsupported CPU architecture for Node.js: $ARCH"; exit 1 ;;
    esac

    echo "Downloading portable Node.js ($NODE_VERSION, $NODE_ARCH)..."
    NODE_ARCHIVE="node-${NODE_VERSION}-linux-${NODE_ARCH}.tar.gz"
    NODE_URL="https://nodejs.org/dist/${NODE_VERSION}/${NODE_ARCHIVE}"
    curl -fsSL "$NODE_URL" -o "$ROOT_DIR/cache/tmp/$NODE_ARCHIVE"
    rm -rf "$NODE_DIR" "$ROOT_DIR/cache/tmp/node-${NODE_VERSION}-linux-${NODE_ARCH}"
    tar -xzf "$ROOT_DIR/cache/tmp/$NODE_ARCHIVE" -C "$ROOT_DIR/cache/tmp"
    mv "$ROOT_DIR/cache/tmp/node-${NODE_VERSION}-linux-${NODE_ARCH}" "$NODE_DIR"
    rm -f "$ROOT_DIR/cache/tmp/$NODE_ARCHIVE"
fi

# Auto-download portable FFmpeg & FFprobe inside runtime/ffmpeg
FFMPEG_DIR="$ROOT_DIR/runtime/ffmpeg"
if [ ! -x "$FFMPEG_DIR/ffmpeg" ] || [ ! -x "$FFMPEG_DIR/ffprobe" ]; then
    ARCH="$(uname -m)"
    case "$ARCH" in
        x86_64) FFMPEG_ARCH="linux64" ;;
        aarch64|arm64) FFMPEG_ARCH="linuxarm64" ;;
        *) echo "Unsupported CPU architecture for FFmpeg: $ARCH"; exit 1 ;;
    esac

    echo "Downloading portable FFmpeg & FFprobe ($FFMPEG_ARCH)..."
    FFMPEG_ARCHIVE="$ROOT_DIR/cache/tmp/ffmpeg.tar.xz"
    FFMPEG_EXTRACT="$ROOT_DIR/cache/tmp/ffmpeg_extract"
    FFMPEG_URL="https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-${FFMPEG_ARCH}-gpl.tar.xz"

    rm -rf "$FFMPEG_ARCHIVE" "$FFMPEG_EXTRACT"
    mkdir -p "$FFMPEG_DIR" "$FFMPEG_EXTRACT"
    curl -fsSL "$FFMPEG_URL" -o "$FFMPEG_ARCHIVE"
    tar -xJf "$FFMPEG_ARCHIVE" -C "$FFMPEG_EXTRACT"
    find "$FFMPEG_EXTRACT" -type f \( -name "ffmpeg" -o -name "ffprobe" \) -exec cp {} "$FFMPEG_DIR/" \;
    chmod +x "$FFMPEG_DIR/ffmpeg" "$FFMPEG_DIR/ffprobe"
    rm -rf "$FFMPEG_ARCHIVE" "$FFMPEG_EXTRACT"
fi

# Put portable Node.js and FFmpeg first in PATH
export PATH="$NODE_DIR/bin:$FFMPEG_DIR:$PATH"

# Sync frontend dependencies if React app exists
if [ -f "$ROOT_DIR/frontend/package.json" ]; then
    echo "Installing frontend packages..."
    npm_config_cache="$ROOT_DIR/cache/npm" "$NPM_BIN" --prefix "$ROOT_DIR/frontend" install
fi

echo "Fstudio setup complete!"
