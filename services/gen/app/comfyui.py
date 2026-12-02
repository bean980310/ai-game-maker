"""ComfyUI image provider.

Enable with:

    AIGM_COMFYUI_URL=http://127.0.0.1:8188
    AIGM_COMFYUI_WORKFLOW=/path/to/workflow_api.json

The workflow must be exported in ComfyUI's **API format** and use these
placeholders so the service can inject the request:

    __PROMPT__   positive prompt (string)
    __SEED__     KSampler seed (int)
    __WIDTH__    latent width (int)
    __HEIGHT__   latent height (int)

Without the env vars the mock provider stays active.
"""

from __future__ import annotations

import asyncio
import json
import os
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from .runtime_config import section


@dataclass(frozen=True)
class ComfyConfig:
    url: str
    workflow_path: str

    @property
    def model(self) -> str:
        return f"comfyui:{Path(self.workflow_path).stem}"


def comfy_config() -> ComfyConfig | None:
    settings = section("image")
    if settings is not None:
        provider = str(settings.get("provider", "auto")).strip().lower()
        if provider == "mock":
            return None
        url = str(settings.get("url") or "").strip()
        workflow = str(settings.get("workflow") or "").strip()
        if url and workflow and Path(workflow).is_file():
            return ComfyConfig(url=url, workflow_path=workflow)
        if provider == "comfyui":
            return None

    url = os.getenv("AIGM_COMFYUI_URL", "").strip()
    workflow = os.getenv("AIGM_COMFYUI_WORKFLOW", "").strip()
    if not url or not workflow:
        return None
    if not Path(workflow).is_file():
        return None
    return ComfyConfig(url=url, workflow_path=workflow)


def apply_workflow_placeholders(
    workflow: Any,
    *,
    prompt: str,
    seed: int,
    width: int,
    height: int,
) -> Any:
    if isinstance(workflow, str):
        if workflow == "__WIDTH__":
            return width
        if workflow == "__HEIGHT__":
            return height
        if workflow == "__SEED__":
            return seed
        return workflow.replace("__PROMPT__", prompt)
    if isinstance(workflow, dict):
        return {
            key: apply_workflow_placeholders(
                value, prompt=prompt, seed=seed, width=width, height=height
            )
            for key, value in workflow.items()
        }
    if isinstance(workflow, list):
        return [
            apply_workflow_placeholders(item, prompt=prompt, seed=seed, width=width, height=height)
            for item in workflow
        ]
    return workflow


async def generate_image(
    config: ComfyConfig,
    prompt: str,
    width: int,
    height: int,
    seed: int,
    client: httpx.AsyncClient | None = None,
    poll_interval: float = 0.5,
    max_polls: int = 120,
) -> bytes:
    owns_client = client is None
    http = client or httpx.AsyncClient(timeout=180.0)
    base = config.url.rstrip("/")

    try:
        workflow = json.loads(Path(config.workflow_path).read_text(encoding="utf-8"))
        prepared = apply_workflow_placeholders(
            workflow, prompt=prompt, seed=seed, width=width, height=height
        )
        response = await http.post(
            f"{base}/prompt",
            json={"prompt": prepared, "client_id": str(uuid.uuid4())},
        )
    except (OSError, json.JSONDecodeError, httpx.HTTPError) as error:
        if owns_client:
            await http.aclose()
        raise RuntimeError(f"ComfyUI request failed: {error}") from error

    if response.status_code >= 400:
        if owns_client:
            await http.aclose()
        raise RuntimeError(f"ComfyUI returned {response.status_code}: {response.text[:500]}")
    prompt_id = response.json().get("prompt_id")
    if not prompt_id:
        if owns_client:
            await http.aclose()
        raise RuntimeError("ComfyUI did not return a prompt_id")

    try:
        image = await _wait_for_image(http, base, prompt_id, poll_interval, max_polls)
        view = await http.get(
            f"{base}/view",
            params={
                "filename": image.get("filename", ""),
                "subfolder": image.get("subfolder", ""),
                "type": image.get("type", "output"),
            },
        )
        if view.status_code >= 400:
            raise RuntimeError(f"ComfyUI view returned {view.status_code}")
        return view.content
    finally:
        if owns_client:
            await http.aclose()


async def _wait_for_image(
    http: httpx.AsyncClient,
    base: str,
    prompt_id: str,
    poll_interval: float,
    max_polls: int,
) -> dict[str, Any]:
    for _ in range(max_polls):
        history = await http.get(f"{base}/history/{prompt_id}")
        if history.status_code < 400:
            entry = history.json().get(prompt_id)
            if entry:
                for output in entry.get("outputs", {}).values():
                    images = output.get("images") if isinstance(output, dict) else None
                    if images:
                        return images[0]
        await asyncio.sleep(poll_interval)
    raise RuntimeError("ComfyUI did not finish within the polling window")
