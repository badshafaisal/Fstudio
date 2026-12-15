"""Portable terminal benchmark & verification tool for Chatterbox Main (500M) on NVIDIA GPU.

Run via:
  Linux/macOS: ./run_gpu.sh --test-voice
  Windows    : run_gpu.bat --test-voice
  Or directly: ./runtime/venv-tts/bin/python scripts/test_voice_gpu.py
"""

import os
from pathlib import Path
import subprocess
import sys
import time

ROOT_DIR = Path(__file__).resolve().parents[1]
HF_DIR = ROOT_DIR / "cache" / "hf"
TMP_DIR = ROOT_DIR / "cache" / "tmp"
TEST_WAV = TMP_DIR / "voice_gpu_test.wav"
MAIN_REPO_ID = "ResembleAI/chatterbox"
REQUIRED_FILES = [
    "ve.safetensors",
    "t3_cfg.safetensors",
    "s3gen.safetensors",
    "tokenizer.json",
    "conds.pt",
]


def query_nvidia_smi() -> str:
    try:
        res = subprocess.run(
            [
                "nvidia-smi",
                "--query-gpu=name,utilization.gpu,memory.used,memory.total",
                "--format=csv,noheader",
            ],
            capture_output=True,
            text=True,
            timeout=5,
        )
        if res.returncode == 0 and res.stdout.strip():
            return res.stdout.strip().splitlines()[0]
    except Exception:
        pass
    return "unavailable"


def main() -> int:
    os.environ["HF_HOME"] = str(HF_DIR)
    os.environ["TMPDIR"] = str(TMP_DIR)
    os.environ["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"
    TMP_DIR.mkdir(parents=True, exist_ok=True)

    print("=" * 64)
    print("StudioOS — Chatterbox Main (500M) NVIDIA GPU Verification")
    print("=" * 64)
    print(f"Python       : {sys.executable}")
    print(f"HF Cache     : {HF_DIR}")
    print(f"nvidia-smi   : {query_nvidia_smi()}")

    import numpy as np
    import soundfile as sf
    import torch
    from huggingface_hub import snapshot_download
    from chatterbox.tts import ChatterboxTTS

    print(f"PyTorch      : {torch.__version__}")
    print(f"CUDA Ready   : {torch.cuda.is_available()}")
    if not torch.cuda.is_available():
        print("FAILED: CUDA is not available inside runtime/venv-tts!")
        return 1

    gpu_name = torch.cuda.get_device_name(0)
    total_gb = torch.cuda.get_device_properties(0).total_memory / (1024**3)
    print(f"GPU Device   : {gpu_name} ({total_gb:.2f} GiB usable)")

    t0 = time.time()
    try:
        local_dir = snapshot_download(
            repo_id=MAIN_REPO_ID,
            local_files_only=True,
            allow_patterns=REQUIRED_FILES,
        )
        print(f"Model Cache  : READY offline ({time.time() - t0:.2f}s) -> {local_dir}")
    except Exception as exc:
        print(f"NOT CACHED YET: Open Voice Studio in StudioOS and click 'Download Main Model' ({exc})")
        return 1

    print("\n[1/2] Loading Chatterbox Main (500M) onto NVIDIA GPU...")
    t_load = time.time()
    model = ChatterboxTTS.from_local(local_dir, device="cuda")
    load_s = time.time() - t_load
    alloc_mb = torch.cuda.memory_allocated() / (1024**2)
    print(f"      Loaded in {load_s:.2f}s | GPU VRAM allocated: {alloc_mb:.0f} MB")
    print(f"      nvidia-smi now: {query_nvidia_smi()}")

    sample_text = (
        "Hello! StudioOS Chatterbox Main is running directly on your NVIDIA GPU with natural studio pacing."
    )
    print("\n[2/2] Synthesizing test sentence on GPU...")
    print(f'      Text: "{sample_text}"')
    t_gen = time.time()
    with torch.inference_mode():
        wav = model.generate(
            sample_text,
            exaggeration=0.50,
            cfg_weight=0.45,
            temperature=0.80,
            repetition_penalty=1.20,
        )
    gen_s = time.time() - t_gen
    arr = np.squeeze(wav.detach().float().cpu().numpy()).astype(np.float32)
    sr = int(getattr(model, "sr", 24000))
    audio_dur = arr.size / sr
    rtf = gen_s / max(audio_dur, 0.01)
    peak_mb = torch.cuda.max_memory_allocated() / (1024**2)

    sf.write(str(TEST_WAV), arr, sr, subtype="PCM_16")

    del wav, model
    torch.cuda.empty_cache()

    print("\n" + "=" * 64)
    print("GPU VOICE TEST PASSED!")
    print(f"Audio Length : {audio_dur:.2f}s @ {sr} Hz")
    print(f"GPU Gen Time : {gen_s:.2f}s (Speed: {1/rtf:.2f}x realtime, RTF={rtf:.2f})")
    print(f"Peak VRAM    : {peak_mb:.0f} MB / {total_gb * 1024:.0f} MB")
    print(f"Test Output  : {TEST_WAV}")
    print("=" * 64)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
