"""OpenAI-compatible speech provider.

Enable with:

    AIGM_TTS_URL=http://127.0.0.1:8880/v1
    AIGM_TTS_MODEL=tts-1
    AIGM_TTS_VOICE=alloy
    AIGM_TTS_API_KEY=...        # optional

The adapter POSTs to `{url}/audio/speech` and expects WAV bytes. Without the
env vars the deterministic mock voice provider stays active.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

import httpx

from .runtime_config import section


@dataclass(frozen=True)
class TtsConfig:
    url: str
    model: str
    voice: str
    api_key: str | None = None


def tts_config() -> TtsConfig | None:
    settings = section("tts")
    if settings is not None:
        provider = str(settings.get("provider", "auto")).strip().lower()
        if provider == "mock":
            return None
        url = str(settings.get("url") or "").strip()
        model = str(settings.get("model") or "").strip()
        if url and model:
            return TtsConfig(
                url=url,
                model=model,
                voice=str(settings.get("voice") or "alloy").strip() or "alloy",
                api_key=(
                    str(settings.get("apiKey") or "").strip()
                    or os.getenv("AIGM_TTS_API_KEY", "").strip()
                    or None
                ),
            )
        if provider in {"openai", "cloud"}:
            return None

    url = os.getenv("AIGM_TTS_URL", "").strip()
    model = os.getenv("AIGM_TTS_MODEL", "").strip()
    if not url or not model:
        return None
    return TtsConfig(
        url=url,
        model=model,
        voice=os.getenv("AIGM_TTS_VOICE", "alloy").strip() or "alloy",
        api_key=os.getenv("AIGM_TTS_API_KEY", "").strip() or None,
    )


async def synthesize(
    config: TtsConfig,
    text: str,
    voice: str | None,
    speed: float,
    client: httpx.AsyncClient | None = None,
) -> bytes:
    owns_client = client is None
    http = client or httpx.AsyncClient(timeout=120.0)
    headers = {"content-type": "application/json"}
    if config.api_key:
        headers["authorization"] = f"Bearer {config.api_key}"

    try:
        response = await http.post(
            f"{config.url.rstrip('/')}/audio/speech",
            headers=headers,
            json={
                "model": config.model,
                "input": text,
                "voice": voice or config.voice,
                "speed": speed,
                "response_format": "wav",
            },
        )
    except httpx.HTTPError as error:
        raise RuntimeError(f"TTS request failed: {error}") from error
    finally:
        if owns_client:
            await http.aclose()

    if response.status_code >= 400:
        raise RuntimeError(f"TTS returned {response.status_code}: {response.text[:500]}")
    if not response.content:
        raise RuntimeError("TTS returned an empty body")
    return response.content
