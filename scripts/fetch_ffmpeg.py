#!/usr/bin/env python3
"""
Cross-platform, SHA-256-verified portable FFmpeg & FFprobe installer/updater for Fstudio.
Reads catalog/runtime_manifest.json (single source of truth) and installs into runtime/ffmpeg/.

Behavior:
  1. Checks runtime/ffmpeg/.fstudio_ffmpeg_version against manifest tag (e.g. runtime-ffmpeg-v1).
     If both binaries exist and match the pinned tag (and --force is not passed), exits immediately.
  2. Attempts to download the immutable pinned archive from Fstudio's GitHub Release and verifies
     its SHA-256 checksum (from manifest.sha256 or SHA256SUMS.txt on the same release).
  3. If the pinned release has not been published yet (HTTP 404):
     - If working ffmpeg + ffprobe are already present, leaves them untouched and prints a clear hint.
     - On a fresh install, falls back gracefully to BtbN's stable branch build (then master-latest)
       so fresh clones never break before the first runtime release is built.
  4. Extracts strictly ffmpeg, ffprobe, and optional license/build-info files (blocking path
     traversal and symlinks) and swaps binaries atomically via os.replace with rollback on error.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import stat
import sys
import tarfile
import urllib.error
import urllib.request
import zipfile

ROOT_DIR = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT_DIR / "catalog" / "runtime_manifest.json"
MARKER_NAME = ".fstudio_ffmpeg_version"
ALLOWED_EXTRA_FILES = {"LICENSE.GPLv3.txt", "FFMPEG_BUILD_INFO.txt"}


def detect_target() -> str:
    sys_name = platform.system().lower()
    mach = platform.machine().lower()
    if sys_name == "windows":
        if mach in {"amd64", "x86_64"}:
            return "win64"
        raise RuntimeError(f"Unsupported Windows CPU architecture for FFmpeg: {mach}")
    if sys_name == "linux":
        if mach in {"x86_64", "amd64"}:
            return "linux64"
        if mach in {"aarch64", "arm64"}:
            return "linuxarm64"
        raise RuntimeError(f"Unsupported Linux CPU architecture for FFmpeg: {mach}")
    raise RuntimeError(f"Unsupported OS for portable FFmpeg installer: {sys_name}")


def load_manifest(path: Path = MANIFEST_PATH) -> dict:
    data = json.loads(path.read_text(encoding="utf-8"))
    ff = data.get("ffmpeg") or {}
    if not ff.get("tag") or not isinstance(ff.get("assets"), dict):
        raise RuntimeError(f"Invalid runtime manifest: {path}")
    return ff


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest().lower()


def parse_checksums_text(text: str, filename: str) -> str:
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split(None, 1)
        if len(parts) != 2:
            continue
        digest, name = parts[0].strip().lower(), parts[1].strip().lstrip("*")
        if Path(name).name == filename and len(digest) == 64:
            return digest
    return ""


def download_url(url: str, dest: Path, label: str = "") -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "Fstudio-Installer/1.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        total = int(resp.headers.get("Content-Length") or 0)
        done = 0
        last_pct = -10
        with dest.open("wb") as out:
            while True:
                chunk = resp.read(256 * 1024)
                if not chunk:
                    break
                out.write(chunk)
                done += len(chunk)
                if total > 0:
                    pct = int((done * 100) / total)
                    if pct >= last_pct + 20 or pct == 100:
                        last_pct = pct
                        print(f"  {label or dest.name}: {pct}% ({done / 1_000_000:.1f} / {total / 1_000_000:.1f} MB)", flush=True)


def fetch_text_optional(url: str) -> str | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Fstudio-Installer/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.read().decode("utf-8", errors="replace")
    except Exception:
        return None


def _is_safe_member_name(name: str) -> bool:
    norm = name.replace("\\", "/")
    if norm.startswith("/") or ".." in Path(norm).parts:
        return False
    return True


def extract_binaries(archive: Path, stage_dir: Path, is_windows: bool) -> dict[str, Path]:
    stage_dir.mkdir(parents=True, exist_ok=True)
    bin_ext = ".exe" if is_windows else ""
    wanted_bins = {f"ffmpeg{bin_ext}", f"ffprobe{bin_ext}"}
    extracted: dict[str, Path] = {}

    if archive.name.endswith(".zip"):
        with zipfile.ZipFile(archive, "r") as zf:
            for info in zf.infolist():
                if info.is_dir() or not _is_safe_member_name(info.filename):
                    continue
                # Skip symlinks inside zip (POSIX mode 0120000)
                if (info.external_attr >> 16) & 0o170000 == 0o120000:
                    continue
                base = Path(info.filename.replace("\\", "/")).name
                if base in wanted_bins or base in ALLOWED_EXTRA_FILES:
                    dest = stage_dir / base
                    with zf.open(info, "r") as src, dest.open("wb") as dst:
                        shutil.copyfileobj(src, dst)
                    extracted[base] = dest
    else:
        with tarfile.open(archive, "r:*") as tf:
            for member in tf.getmembers():
                if not member.isfile() or not _is_safe_member_name(member.name):
                    continue
                base = Path(member.name.replace("\\", "/")).name
                if base in wanted_bins or base in ALLOWED_EXTRA_FILES:
                    fobj = tf.extractfile(member)
                    if fobj is None:
                        continue
                    dest = stage_dir / base
                    with fobj, dest.open("wb") as dst:
                        shutil.copyfileobj(fobj, dst)
                    extracted[base] = dest

    missing = [b for b in sorted(wanted_bins) if b not in extracted]
    if missing:
        raise RuntimeError(f"Archive did not contain required binary: {', '.join(missing)}")
    if not is_windows:
        for b in wanted_bins:
            extracted[b].chmod(extracted[b].stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return extracted


def atomic_install(extracted: dict[str, Path], ffmpeg_dir: Path) -> None:
    ffmpeg_dir.mkdir(parents=True, exist_ok=True)
    backups: list[tuple[Path, Path]] = []
    installed: list[Path] = []
    try:
        for name, staged in extracted.items():
            dest = ffmpeg_dir / name
            if dest.exists():
                bak = ffmpeg_dir / f".{name}.bak"
                bak.unlink(missing_ok=True)
                os.replace(str(dest), str(bak))
                backups.append((dest, bak))
            shutil.move(str(staged), str(dest))
            installed.append(dest)
    except Exception:
        for dest in installed:
            dest.unlink(missing_ok=True)
        for dest, bak in backups:
            if bak.exists():
                os.replace(str(bak), str(dest))
        raise
    else:
        for _, bak in backups:
            bak.unlink(missing_ok=True)


def ensure_ffmpeg(
    root_dir: Path = ROOT_DIR,
    manifest_path: Path = MANIFEST_PATH,
    force: bool = False,
) -> dict:
    ff = load_manifest(manifest_path)
    tag = os.environ.get("FSTUDIO_FFMPEG_TAG", "").strip() or str(ff["tag"])
    custom_url = os.environ.get("FSTUDIO_FFMPEG_URL", "").strip()
    target = detect_target()
    is_win = target == "win64"
    bin_ext = ".exe" if is_win else ""

    ffmpeg_dir = root_dir / "runtime" / "ffmpeg"
    tmp_dir = root_dir / "cache" / "tmp" / "ffmpeg_fetch"
    marker_file = ffmpeg_dir / MARKER_NAME
    ffmpeg_bin = ffmpeg_dir / f"ffmpeg{bin_ext}"
    ffprobe_bin = ffmpeg_dir / f"ffprobe{bin_ext}"

    has_existing = ffmpeg_bin.is_file() and ffprobe_bin.is_file()
    existing_tag = ""
    if marker_file.is_file():
        try:
            existing_tag = str(json.loads(marker_file.read_text(encoding="utf-8")).get("tag") or "")
        except Exception:
            existing_tag = ""

    if has_existing and not force and not custom_url and existing_tag == tag:
        print(f"Portable FFmpeg is already up to date ({tag}, {target}).", flush=True)
        return {"status": "up_to_date", "tag": tag, "target": target}

    asset = (ff.get("assets") or {}).get(target)
    if not asset and not custom_url:
        raise RuntimeError(f"No FFmpeg asset entry for target '{target}' in {manifest_path}")

    repo = str(ff.get("release_repo") or "badshafaisal/Fstudio")
    filename = Path(custom_url).name if custom_url else str(asset["filename"])
    pinned_url = custom_url or f"https://github.com/{repo}/releases/download/{tag}/{filename}"
    checksums_file = str(ff.get("checksums_file") or "SHA256SUMS.txt")
    checksums_url = f"https://github.com/{repo}/releases/download/{tag}/{checksums_file}"
    expected_sha = str(asset.get("sha256") or "").strip().lower() if asset else ""

    shutil.rmtree(tmp_dir, ignore_errors=True)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    archive_path = tmp_dir / filename
    source_kind = "pinned"
    chosen_url = pinned_url

    try:
        print(f"Fetching pinned portable FFmpeg ({tag}, {target})...", flush=True)
        try:
            download_url(pinned_url, archive_path, label=filename)
        except urllib.error.HTTPError as exc:
            if exc.code != 404 or custom_url:
                raise
            if has_existing and not force:
                print(
                    f"Pinned release '{tag}' is not published on GitHub yet (404). "
                    f"Keeping existing runtime/ffmpeg/ intact.",
                    flush=True,
                )
                return {"status": "kept_existing", "tag": existing_tag or "legacy", "target": target}

            branch = str(ff.get("ffmpeg_branch") or "7.1")
            ext = "zip" if is_win else "tar.xz"
            fallbacks = [
                f"https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-n{branch}-latest-{target}-gpl-{branch}.{ext}",
                f"https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-{target}-gpl.{ext}",
            ]
            downloaded = False
            for fb_url in fallbacks:
                try:
                    fb_name = Path(fb_url).name
                    archive_path = tmp_dir / fb_name
                    print(f"Pinned release '{tag}' not published yet; falling back to {fb_name}...", flush=True)
                    download_url(fb_url, archive_path, label=fb_name)
                    chosen_url = fb_url
                    source_kind = "btbn_fallback"
                    expected_sha = ""
                    downloaded = True
                    break
                except urllib.error.HTTPError as fb_exc:
                    if fb_exc.code != 404:
                        raise
            if not downloaded:
                raise RuntimeError("Could not download portable FFmpeg from pinned release or BtbN fallback.") from exc

        actual_sha = sha256_file(archive_path)
        if source_kind == "pinned" and not expected_sha and not custom_url:
            sums_text = fetch_text_optional(checksums_url)
            if sums_text:
                expected_sha = parse_checksums_text(sums_text, filename)

        if expected_sha and actual_sha != expected_sha:
            raise RuntimeError(
                f"SHA-256 mismatch for {archive_path.name}! Expected {expected_sha[:16]}..., got {actual_sha[:16]}..."
            )

        extracted = extract_binaries(archive_path, tmp_dir / "stage", is_win)
        atomic_install(extracted, ffmpeg_dir)

        marker = {
            "tag": tag if source_kind == "pinned" else f"fallback-{source_kind}",
            "target": target,
            "source": source_kind,
            "url": chosen_url,
            "sha256": actual_sha,
            "verified": bool(expected_sha),
            "ffmpeg_branch": str(ff.get("ffmpeg_branch") or ""),
            "nv_codec_headers": str(ff.get("nv_codec_headers") or ""),
            "installed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        marker_file.write_text(json.dumps(marker, indent=2) + "\n", encoding="utf-8")
        print(
            f"Installed portable FFmpeg ({marker['tag']}, {target}, sha256={'verified' if expected_sha else actual_sha[:12]}).",
            flush=True,
        )
        return {"status": "installed", **marker}
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Download and verify pinned portable FFmpeg for Fstudio.")
    parser.add_argument("--force", action="store_true", help="Re-download even if pinned version marker matches.")
    args = parser.parse_args()
    try:
        ensure_ffmpeg(force=args.force)
        return 0
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
