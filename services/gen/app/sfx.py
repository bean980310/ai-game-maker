"""Generic HTTP SFX provider.

Enable with:

    AIGM_SFX_URL=http://127.0.0.1:9000
    AIGM_SFX_MODEL=sfx-model
    AIGM_SFX_API_KEY=...        # optional

The adapter POSTs to `{url}/audio/sfx` with `{model, prompt, seconds, seed}`
and expects WAV bytes. Without the env vars (or a `sfx` section in
`generation.json`) the deterministic mock SFX provider stays active.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

import httpx

from .runtime_config import section


@dataclass(frozen=True)
class SfxConfig:
    url: str
    model: str
    api_key: str | None = None


def sfx_config() -> SfxConfig | None:
    settings = section("sfx")
    if settings is not None:
        provider = str(settings.get("provider", "auto")).strip().lower()
        if provider == "mock":
            return None
        url = str(settings.get("url") or "").strip()
        model = str(settings.get("model") or "").strip()
        if url and model:
            return SfxConfig(
                url=url,
                model=model,
                api_key=(
                    str(settings.get("apiKey") or "").strip()
                    or os.getenv("AIGM_SFX_API_KEY", "").strip()
                    or None
                ),
            )
        if provider in {"http", "cloud"}:
            return None

    url = os.getenv("AIGM_SFX_URL", "").strip()
    model = os.getenv("AIGM_SFX_MODEL", "").strip()
    if not url or not model:
        return None
    return SfxConfig(
        url=url,
        model=model,
        api_key=os.getenv("AIGM_SFX_API_KEY", "").strip() or None,
    )


async def synthesize_sfx(
    config: SfxConfig,
    prompt: str,
    seconds: float,
    seed: int,
    client: httpx.AsyncClient | None = None,
) -> bytes:
    owns_client = client is None
    http = client or httpx.AsyncClient(timeout=120.0)
    headers = {"content-type": "application/json"}
    if config.api_key:
        headers["authorization"] = f"Bearer {config.api_key}"

    try:
        response = await http.post(
            f"{config.url.rstrip('/')}/audio/sfx",
            headers=headers,
            json={
                "model": config.model,
                "prompt": prompt,
                "seconds": seconds,
                "seed": seed,
            },
        )
    except httpx.HTTPError as error:
        raise RuntimeError(f"SFX request failed: {error}") from error
    finally:
        if owns_client:
            await http.aclose()

    if response.status_code >= 400:
        raise RuntimeError(f"SFX returned {response.status_code}: {response.text[:500]}")
    if not response.content:
        raise RuntimeError("SFX returned an empty body")
    return response.content
