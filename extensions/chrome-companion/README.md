# Fstudio Companion (Chrome Extension · Manifest V3)

Use **real Gemini, ChatGPT, Claude, and the web** right beside **Fstudio** inside Chrome's native resizable Side Panel — no API keys, no token limits, and no security-header workarounds.

## What it does
- **AI & Links:** Quick-launch Gemini, ChatGPT, Claude, AI Studio, Perplexity, or YouTube beside the panel, and pin per-project chat/reference URLs.
- **Save / Drop:** Paste Gemini/ChatGPT responses (preserving newlines & Bangla text), **drag-and-drop or `Ctrl+V` paste images/files** straight into your project (with a mini gallery to 1-click Copy PNGs back into Gemini/ChatGPT), or import **Subtitle Studio v3 JSON** presets.
- **Scripts:** Browse, view, edit, and 1-click copy your project's scripts (raw or wrapped with quick prompt templates) straight into Gemini/ChatGPT.
- **Download:** Send any URL or the current tab to Fstudio's **URL Downloader** queue using all 5 video formats (`DNxHR LB/SQ/HQ`, `H.264 + PCM`, `Original .mp4`), audio (`WAV`/`MP3`), or image — with a live mini queue.
- **Right-click Menu:** Right-click selected text, pages, links, or images on any site to save, pin, or queue downloads directly into your active Fstudio project.

## Install in Chrome / Brave / Edge
1. Make sure **Fstudio** is running (`./run_gpu.sh` or `run_gpu.bat`).
2. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
3. Turn ON **Developer mode** (top right).
4. Click **Load unpacked** and select this folder:
   `extensions/chrome-companion`
5. Click the **Fstudio Companion** toolbar icon (or press `Alt+Shift+F`) to open the Side Panel.

## Default URLs
- Backend API: `http://127.0.0.1:8000`
- Frontend UI: `http://127.0.0.1:5173`

Change either via the gear icon inside the Side Panel (restricted to `localhost` / `127.0.0.1`).
