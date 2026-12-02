import json
from pathlib import Path

import pytest

from app.comfyui import comfy_config
from app.llm import llm_config
from app.tts import tts_config


def write_settings(tmp_path: Path, data: dict) -> Path:
    path = tmp_path / "generation.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def clear_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in (
        "AIGM_LLM_URL",
        "AIGM_LLM_MODEL",
        "AIGM_LLM_API_KEY",
        "AIGM_COMFYUI_URL",
        "AIGM_COMFYUI_WORKFLOW",
        "AIGM_TTS_URL",
        "AIGM_TTS_MODEL",
        "AIGM_TTS_VOICE",
        "AIGM_TTS_API_KEY",
    ):
        monkeypatch.delenv(key, raising=False)


def test_missing_config_uses_env_defaults(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    clear_env(monkeypatch)
    monkeypatch.setenv("AIGM_CONFIG_PATH", str(tmp_path / "missing.json"))
    assert llm_config() is None
    assert comfy_config() is None
    assert tts_config() is None


def test_config_selects_real_providers(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    clear_env(monkeypatch)
    workflow = tmp_path / "workflow.json"
    workflow.write_text("{}", encoding="utf-8")
    path = write_settings(
        tmp_path,
        {
            "llm": {
                "provider": "llm",
                "url": "http://llm.local/v1",
                "model": "my-model",
                "apiKey": "llm-key",
            },
            "image": {
                "provider": "comfyui",
                "url": "http://comfy.local",
                "workflow": str(workflow),
            },
            "tts": {
                "provider": "openai",
                "url": "http://tts.local/v1",
                "model": "tts-model",
                "voice": "lina",
                "apiKey": "tts-key",
            },
        },
    )
    monkeypatch.setenv("AIGM_CONFIG_PATH", str(path))

    llm = llm_config()
    assert llm is not None and llm.model == "my-model" and llm.api_key == "llm-key"
    comfy = comfy_config()
    assert comfy is not None and comfy.url == "http://comfy.local"
    tts = tts_config()
    assert tts is not None and tts.voice == "lina" and tts.model == "tts-model"


def test_mock_provider_overrides_environment(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    clear_env(monkeypatch)
    monkeypatch.setenv("AIGM_LLM_URL", "http://env-llm/v1")
    monkeypatch.setenv("AIGM_LLM_MODEL", "env-model")
    path = write_settings(tmp_path, {"llm": {"provider": "mock"}})
    monkeypatch.setenv("AIGM_CONFIG_PATH", str(path))
    assert llm_config() is None


def test_invalid_config_falls_back_to_environment(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    clear_env(monkeypatch)
    path = tmp_path / "broken.json"
    path.write_text("{ not json", encoding="utf-8")
    monkeypatch.setenv("AIGM_CONFIG_PATH", str(path))
    monkeypatch.setenv("AIGM_LLM_URL", "http://env-llm/v1")
    monkeypatch.setenv("AIGM_LLM_MODEL", "env-model")

    llm = llm_config()
    assert llm is not None and llm.url == "http://env-llm/v1"
