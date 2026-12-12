"""Tiny JSON store for VN save slots.

The studio can sync local `localStorage` slots to this service. It is a plain
directory store (default `~/.aigm/vn-saves`) so a shared deployment can point
`AIGM_VN_SAVE_DIR` at a mounted volume.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/v1/vn/saves", tags=["vn-saves"])

SAFE_ID = re.compile(r"^[A-Za-z0-9._-]{1,80}$")


class VnSavePayload(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    savedAt: int
    save: dict[str, Any]


def save_root() -> Path:
    raw = os.getenv("AIGM_VN_SAVE_DIR", "").strip()
    root = Path(raw) if raw else Path.home() / ".aigm" / "vn-saves"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _validate(value: str, label: str) -> str:
    if not SAFE_ID.match(value):
        raise HTTPException(status_code=400, detail=f"invalid {label}: {value}")
    return value


def _project_dir(project_id: str) -> Path:
    directory = save_root() / _validate(project_id, "project id")
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _slot_path(project_id: str, slot_id: str) -> Path:
    return _project_dir(project_id) / f"{_validate(slot_id, 'slot id')}.json"


@router.get("/{project_id}")
def list_saves(project_id: str) -> list[dict[str, Any]]:
    directory = _project_dir(project_id)
    slots: list[dict[str, Any]] = []
    for path in sorted(directory.glob("*.json")):
        try:
            value = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if not isinstance(value, dict):
            continue
        slots.append(
            {
                "id": path.stem,
                "name": str(value.get("name") or path.stem)[:60],
                "savedAt": int(value.get("savedAt") or 0),
                "save": value.get("save"),
            }
        )
    slots.sort(key=lambda slot: slot["savedAt"], reverse=True)
    return slots


@router.put("/{project_id}/{slot_id}")
def put_save(project_id: str, slot_id: str, payload: VnSavePayload) -> dict[str, Any]:
    target = _slot_path(project_id, slot_id)
    document = {
        "name": payload.name.strip()[:60],
        "savedAt": payload.savedAt,
        "save": payload.save,
    }
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps(document, ensure_ascii=False), encoding="utf-8")
    temp.replace(target)
    return {"id": slot_id, "name": document["name"], "savedAt": document["savedAt"]}


@router.delete("/{project_id}/{slot_id}")
def delete_save(project_id: str, slot_id: str) -> dict[str, bool]:
    target = _slot_path(project_id, slot_id)
    if target.is_file():
        target.unlink()
    return {"ok": True}
