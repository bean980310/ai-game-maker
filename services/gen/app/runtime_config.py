"""Runtime generation settings shared with the Tauri app.

The app writes `generation.json` and passes its path via AIGM_CONFIG_PATH when
starting the sidecar. Missing/invalid files fall back to environment variables
so `pnpm gen:dev` keeps working without any configuration.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any


def load_settings() -> dict[str, Any]:
    raw_path = os.getenv("AIGM_CONFIG_PATH", "").strip()
    if not raw_path:
        return {}
    path = Path(raw_path)
    if not path.is_file():
        return {}
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return value if isinstance(value, dict) else {}


def section(name: str) -> dict[str, Any] | None:
    value = load_settings().get(name)
    return value if isinstance(value, dict) else None


def provider_of(section_name: str) -> str | None:
    """Returns the configured provider, or None when the file is absent."""
    value = section(section_name)
    if value is None:
        return None
    return str(value.get("provider", "auto")).strip().lower()
