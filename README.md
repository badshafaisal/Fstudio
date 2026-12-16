# Fstudio

A self-contained, ComfyUI-style portable local video production studio for **Linux** and **Windows**.

Everything—source code, portable runtimes, model caches, project media, and SQLite database—lives inside a single `Fstudio/` folder. **Zero Docker, zero global tool installs, zero cache pollution outside this folder.**

---

## Quick Start (Fresh Linux or Windows PC)

### 1. Clone from GitHub
```bash
git clone https://github.com/badshafaisal/Fstudio.git Fstudio
cd Fstudio
```

### 2. 1-Click Run (Auto-Installs Everything on First Launch)

**Linux:**
```bash
# NVIDIA GPU mode (CUDA 12 acceleration)
./run_gpu.sh

# CPU-only mode (no NVIDIA GPU required)
./run_cpu.sh
```

**Windows:**
- Double-click **`run_gpu.bat`** (NVIDIA GPU) or **`run_cpu.bat`** (CPU-only).

On first run, the launcher automatically runs `install.sh` / `install.bat`, which downloads and sets up all required tools **strictly inside `./runtime/` and `./cache/`**:
- Portable `uv` (`runtime/bin/`)
- Portable Python 3.12 + relocatable virtual environment (`runtime/python/`, `runtime/venv/`)
- Core backend packages (`backend/requirements.txt`) + optional NVIDIA CUDA 12 packages (`backend/requirements-gpu.txt`)
- Portable Node.js v22.14.0 (`runtime/node/`) + frontend packages (`frontend/node_modules/`)
- Portable FFmpeg & FFprobe (`runtime/ffmpeg/`)
- Local `.env` from `.env.example`, `projects/`, and WAL-mode SQLite database (`data/studio.db`) with versioned migrations and default subtitle presets

Once started:
- **Frontend UI:** `http://127.0.0.1:5173`
- **Backend API:** `http://127.0.0.1:8000` (Swagger docs at `/docs`)

---

## Environment Self-Check

Verify portable runtimes and compute mode without starting the servers:

```bash
# Linux
./run_gpu.sh --check
./run_cpu.sh --check
```

```bat
:: Windows
run_gpu.bat --check
run_cpu.bat --check
```

---

## Safe 1-Click In-App Updates

User data and local runtimes (`projects/`, `data/`, `runtime/`, `cache/`, `.env`) are excluded via `.gitignore`.

Clicking **Update** in the Fstudio header:
1. Runs `git pull --ff-only` to fetch new code from GitHub.
2. Automatically syncs Python dependencies via portable `uv` if `backend/requirements*.txt` changed.
3. Automatically syncs frontend dependencies via portable `npm` if `frontend/package*.json` changed.
4. Automatically applies any new SQLite schema migrations on backend startup without losing existing data.

---

## Directory Layout

```text
Fstudio/
├── backend/
│   ├── core/            # Dynamic config (ROOT_DIR), SQLite WAL + migrations
│   ├── features/        # Auto-discovered FastAPI plugin routers
│   ├── main.py          # FastAPI entrypoint
│   ├── requirements.txt
│   └── requirements-gpu.txt
├── frontend/            # React + Vite + Tailwind CSS v4 studio UI
├── scripts/launch.py    # Cross-platform backend + frontend launcher
├── install.sh/.bat      # Portable runtime & dependency bootstrapper
├── run_gpu.sh/.bat      # 1-click GPU launcher
├── run_cpu.sh/.bat      # 1-click CPU launcher
├── projects/            # [gitignored] User project folders & media
├── data/                # [gitignored] Local SQLite database (studio.db)
├── runtime/             # [gitignored] Portable uv, Python, Node, FFmpeg
└── cache/               # [gitignored] Confined HF, uv, npm, tmp caches
```

---

## Author & License

- **Created by:** [Badsha Faisal](https://github.com/badshafaisal) (`@badshafaisal`)
- **Core Repository:** https://github.com/badshafaisal/Fstudio
- **Official Modules Repository:** https://github.com/badshafaisal/Fstudio-modules
- **License:** [MIT License](./LICENSE) — see also [NOTICE](./NOTICE)

Copyright © 2026 **Badsha Faisal**. The original copyright and attribution notice must be retained in all copies, forks, or substantial portions of the software.
