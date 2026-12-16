#!/usr/bin/env python3
"""Developer CLI: validate and package Fstudio/modules/<id>/ into dist_modules/<id>.zip
and update SHA-256 checksums + code sizes in catalog/modules_catalog.json.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile

ROOT_DIR = Path(__file__).resolve().parents[1]
MODULES_DIR = ROOT_DIR / "modules"
DIST_DIR = ROOT_DIR / "dist_modules"
CATALOG_FILE = ROOT_DIR / "catalog" / "modules_catalog.json"

SKIP_PARTS = {"__pycache__", "node_modules", ".git", ".pytest_cache", ".DS_Store", "Thumbs.db"}
SKIP_SUFFIXES = {".pyc", ".pyo"}
ID_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")


def should_skip(rel_path: Path) -> bool:
    if any(part in SKIP_PARTS for part in rel_path.parts):
        return True
    if rel_path.suffix.lower() in SKIP_SUFFIXES:
        return True
    return False


def pack_one(mod_dir: Path) -> tuple[dict, Path, str, float]:
    manifest_file = mod_dir / "module.json"
    if not manifest_file.is_file():
        raise FileNotFoundError(f"Missing module.json in {mod_dir}")
    manifest = json.loads(manifest_file.read_text(encoding="utf-8"))
    mod_id = str(manifest.get("id") or "").strip()
    if not ID_RE.match(mod_id) or mod_dir.name != mod_id:
        raise ValueError(f"Invalid or mismatched module id '{mod_id}' in {mod_dir.name}")

    DIST_DIR.mkdir(parents=True, exist_ok=True)
    out_zip = DIST_DIR / f"{mod_id}.zip"
    if out_zip.exists():
        out_zip.unlink()

    file_count = 0
    with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(mod_dir.rglob("*"), key=lambda p: p.as_posix()):
            if not file_path.is_file():
                continue
            rel = file_path.relative_to(mod_dir)
            if should_skip(rel):
                continue
            zi = zipfile.ZipInfo(filename=f"{mod_id}/{rel.as_posix()}", date_time=(2026, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_DEFLATED
            zi.external_attr = 0o644 << 16
            zf.writestr(zi, file_path.read_bytes(), compresslevel=9)
            file_count += 1

    sha = hashlib.sha256(out_zip.read_bytes()).hexdigest()
    size_mb = round(max(0.01, out_zip.stat().st_size / (1024 * 1024)), 2)
    print(f"PACKED {mod_id} v{manifest.get('version', '1.0.0')} | {file_count} files | {size_mb:.2f} MB | sha256={sha[:12]}...")
    return manifest, out_zip, sha, size_mb


def update_catalog(results: list[tuple[dict, Path, str, float]]) -> None:
    if CATALOG_FILE.is_file():
        data = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    else:
        CATALOG_FILE.parent.mkdir(parents=True, exist_ok=True)
        data = {
            "schema_version": "fstudio.modules_catalog.v1",
            "release_base_url": "https://github.com/badshafaisal/Fstudio-modules/releases/download/modules-latest",
            "modules": [],
        }

    base_url = str(data.get("release_base_url") or "https://github.com/badshafaisal/Fstudio-modules/releases/download/modules-latest").rstrip("/")
    by_id = {str(m["id"]): m for m in data.get("modules") or [] if isinstance(m, dict) and m.get("id")}

    for manifest, _zip, sha, size_mb in results:
        mod_id = str(manifest["id"])
        existing = by_id.get(mod_id, {})
        merged = {**existing, **manifest}
        merged["download_url"] = f"{base_url}/{mod_id}.zip"
        merged["sha256"] = sha
        sizes = dict(merged.get("size_estimates_mb") or {})
        sizes["code"] = size_mb
        merged["size_estimates_mb"] = sizes
        merged.pop("legacy_feature", None)
        by_id[mod_id] = merged

    modules = sorted(by_id.values(), key=lambda m: (int(m.get("order", 100)), str(m["id"])))
    data["modules"] = modules
    CATALOG_FILE.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    print(f"UPDATED {CATALOG_FILE.relative_to(ROOT_DIR)} ({len(modules)} modules)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Package Fstudio modular tool bundles.")
    parser.add_argument("modules", nargs="*", help="Module IDs under ./modules/ to pack")
    parser.add_argument("--all", action="store_true", help="Pack all modules under ./modules/")
    parser.add_argument("--no-catalog", action="store_true", help="Skip updating catalog/modules_catalog.json")
    args = parser.parse_args()

    if not MODULES_DIR.is_dir():
        print(f"No modules directory found at {MODULES_DIR}", file=sys.stderr)
        return 1

    if args.all:
        targets = [d for d in sorted(MODULES_DIR.iterdir()) if d.is_dir() and not d.name.startswith((".", "_")) and (d / "module.json").is_file()]
    elif args.modules:
        targets = [MODULES_DIR / mid for mid in args.modules]
    else:
        parser.print_help()
        return 1

    if not targets:
        print("No modules found to pack.")
        return 0

    results = [pack_one(d) for d in targets]
    if not args.no_catalog:
        update_catalog(results)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
