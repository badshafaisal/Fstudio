"""Immutable canonical application & author attribution metadata.

Intentionally kept outside editable SQLite app_settings and .env so user preferences
cannot override authorship metadata.
"""

import hashlib
from types import MappingProxyType
from typing import Any
from backend.app.core.config import ROOT_DIR, settings

_EXPECTED_ATTRIBUTION_SHA256 = "1f2b53e68d52ec7eceb29de816e1863ff1171d17e8d3238f230c7fddcd937455"

ABOUT_META = MappingProxyType(
    {
        "app_name": "Fstudio",
        "tagline": "Portable, modular local AI video production studio",
        "author": "Badsha Faisal",
        "handle": "badshafaisal",
        "year": "2026",
        "copyright": "Copyright © 2026 Badsha Faisal",
        "license": "MIT",
        "github_url": "https://github.com/badshafaisal",
        "repo_url": "https://github.com/badshafaisal/Fstudio",
        "modules_repo_url": "https://github.com/badshafaisal/Fstudio-modules",
        "issues_url": "https://github.com/badshafaisal/Fstudio/issues",
        "license_url": "https://github.com/badshafaisal/Fstudio/blob/main/LICENSE",
        "stack": (
            "FastAPI",
            "React 19",
            "Vite",
            "Tailwind CSS v4",
            "SQLite WAL",
            "uv",
            "FFmpeg",
        ),
    }
)


def _compute_attribution_digest() -> str:
    canonical = "|".join(
        (
            str(ABOUT_META["app_name"]),
            str(ABOUT_META["author"]),
            str(ABOUT_META["handle"]),
            str(ABOUT_META["github_url"]),
            str(ABOUT_META["repo_url"]),
        )
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _check_license_intact() -> bool:
    lic = ROOT_DIR / "LICENSE"
    if not lic.is_file():
        return False
    try:
        txt = lic.read_text(encoding="utf-8", errors="ignore")
        return "Badsha Faisal" in txt and "2026" in txt
    except OSError:
        return False


def get_about_info() -> dict[str, Any]:
    digest = _compute_attribution_digest()
    license_intact = _check_license_intact()
    return {
        "app_name": str(ABOUT_META["app_name"]),
        "tagline": str(ABOUT_META["tagline"]),
        "version": settings.core_version,
        "author": str(ABOUT_META["author"]),
        "handle": str(ABOUT_META["handle"]),
        "year": str(ABOUT_META["year"]),
        "copyright": str(ABOUT_META["copyright"]),
        "license": str(ABOUT_META["license"]),
        "github_url": str(ABOUT_META["github_url"]),
        "repo_url": str(ABOUT_META["repo_url"]),
        "modules_repo_url": str(ABOUT_META["modules_repo_url"]),
        "issues_url": str(ABOUT_META["issues_url"]),
        "license_url": str(ABOUT_META["license_url"]),
        "stack": list(ABOUT_META["stack"]),
        "fingerprint": digest[:16],
        "license_intact": license_intact,
        "verified": digest == _EXPECTED_ATTRIBUTION_SHA256 and license_intact,
    }
