"""OpenAI-compatible LLM backend for scenario patches.

Configure with:

    AIGM_LLM_URL=http://127.0.0.1:11434/v1   # Ollama / vLLM / OpenAI-compatible
    AIGM_LLM_MODEL=qwen2.5:14b
    AIGM_LLM_API_KEY=...                      # optional

Without both URL and model, the service reports the mock script provider and
never makes a network call.
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from typing import Any

import httpx
from pydantic import ValidationError

from .runtime_config import section
from .script import ScriptGenerationError, ScriptPatch, strip_code_fence


@dataclass(frozen=True)
class LlmConfig:
    url: str
    model: str
    api_key: str | None = None


def llm_config() -> LlmConfig | None:
    settings = section("llm")
    if settings is not None:
        provider = str(settings.get("provider", "auto")).strip().lower()
        if provider == "mock":
            return None
        url = str(settings.get("url") or "").strip()
        model = str(settings.get("model") or "").strip()
        if url and model:
            api_key = (
                str(settings.get("apiKey") or "").strip()
                or os.getenv("AIGM_LLM_API_KEY", "").strip()
                or None
            )
            return LlmConfig(url=url, model=model, api_key=api_key)
        if provider in {"llm", "openai", "cloud"}:
            return None

    url = os.getenv("AIGM_LLM_URL", "").strip()
    model = os.getenv("AIGM_LLM_MODEL", "").strip()
    if not url or not model:
        return None
    api_key = os.getenv("AIGM_LLM_API_KEY", "").strip() or None
    return LlmConfig(url=url, model=model, api_key=api_key)


def parse_patch_content(content: str) -> ScriptPatch:
    if not content or not content.strip():
        raise ScriptGenerationError("LLM returned an empty response")

    text = strip_code_fence(content)
    try:
        payload: Any = json.loads(text)
    except json.JSONDecodeError as error:
        raise ScriptGenerationError(f"LLM returned invalid JSON: {error}") from error

    if isinstance(payload, dict) and "patch" in payload:
        payload = payload["patch"]

    try:
        return ScriptPatch.model_validate(payload)
    except ValidationError as error:
        raise ScriptGenerationError(f"LLM returned an invalid patch: {error}") from error


def _message_text(message: dict[str, Any]) -> str:
    content = message.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = [
            part.get("text", "")
            for part in content
            if isinstance(part, dict) and isinstance(part.get("text"), str)
        ]
        return "".join(parts)
    return ""


async def request_patch(
    config: LlmConfig,
    messages: list[dict[str, str]],
    client: httpx.AsyncClient | None = None,
) -> ScriptPatch:
    owns_client = client is None
    http = client or httpx.AsyncClient(timeout=120.0)
    headers = {"content-type": "application/json"}
    if config.api_key:
        headers["authorization"] = f"Bearer {config.api_key}"

    try:
        response = await http.post(
            f"{config.url.rstrip('/')}/chat/completions",
            headers=headers,
            json={
                "model": config.model,
                "messages": messages,
                "temperature": 0.8,
                "response_format": {"type": "json_object"},
            },
        )
    except httpx.HTTPError as error:
        raise ScriptGenerationError(f"LLM request failed: {error}") from error
    finally:
        if owns_client:
            await http.aclose()

    if response.status_code >= 400:
        raise ScriptGenerationError(f"LLM returned {response.status_code}: {response.text[:500]}")

    try:
        payload = response.json()
        message = payload["choices"][0]["message"]
    except (ValueError, KeyError, IndexError, TypeError) as error:
        raise ScriptGenerationError(f"unexpected LLM response shape: {error}") from error

    return parse_patch_content(_message_text(message))
