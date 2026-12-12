import asyncio
import json
from pathlib import Path

import httpx

from app.comfyui import (
    ComfyConfig,
    apply_workflow_placeholders,
    comfy_config,
    generate_image,
)
from app.sfx import SfxConfig, sfx_config, synthesize_sfx
from app.tts import TtsConfig, synthesize, tts_config

PNG = b"\x89PNG\r\n\x1a\nfake"


def test_placeholder_types_are_preserved() -> None:
    workflow = {
        "nodes": {
            "text": "__PROMPT__",
            "seed": "__SEED__",
            "width": "__WIDTH__",
            "height": "__HEIGHT__",
            "note": "prefix __PROMPT__ suffix",
        }
    }
    prepared = apply_workflow_placeholders(workflow, prompt="a cat", seed=7, width=64, height=32)
    nodes = prepared["nodes"]
    assert nodes["text"] == "a cat"
    assert nodes["seed"] == 7
    assert nodes["width"] == 64
    assert nodes["height"] == 32
    assert nodes["note"] == "prefix a cat suffix"


def test_comfyui_round_trip_with_mock_transport(tmp_path: Path) -> None:
    workflow = tmp_path / "workflow.json"
    workflow.write_text(
        json.dumps(
            {
                "3": {
                    "inputs": {
                        "text": "__PROMPT__",
                        "seed": "__SEED__",
                        "width": "__WIDTH__",
                        "height": "__HEIGHT__",
                    }
                }
            }
        ),
        encoding="utf-8",
    )
    config = ComfyConfig(url="http://fake", workflow_path=str(workflow))
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/prompt":
            seen["payload"] = json.loads(request.content)
            return httpx.Response(200, json={"prompt_id": "p1"})
        if request.url.path == "/history/p1":
            return httpx.Response(
                200,
                json={
                    "p1": {
                        "outputs": {
                            "9": {
                                "images": [{"filename": "x.png", "subfolder": "", "type": "output"}]
                            }
                        }
                    }
                },
            )
        if request.url.path == "/view":
            return httpx.Response(200, content=PNG)
        return httpx.Response(404)

    async def run() -> bytes:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await generate_image(config, "a cat", 64, 32, 7, client=client, poll_interval=0)

    data = asyncio.run(run())
    assert data == PNG
    payload = seen["payload"]
    inputs = payload["prompt"]["3"]["inputs"]
    assert inputs["text"] == "a cat"
    assert inputs["seed"] == 7
    assert inputs["width"] == 64
    assert inputs["height"] == 32


def test_tts_round_trip_with_mock_transport() -> None:
    config = TtsConfig(url="http://fake/v1", model="tts-test", voice="alloy")
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/v1/audio/speech"
        seen["payload"] = json.loads(request.content)
        return httpx.Response(200, content=b"RIFF....WAVE")

    async def run() -> bytes:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await synthesize(config, "hello", None, 1.0, client=client)

    data = asyncio.run(run())
    assert data.startswith(b"RIFF")
    assert seen["payload"]["input"] == "hello"
    assert seen["payload"]["voice"] == "alloy"


def test_sfx_round_trip_with_mock_transport() -> None:
    config = SfxConfig(url="http://fake", model="sfx-test")
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/audio/sfx"
        seen["payload"] = json.loads(request.content)
        return httpx.Response(200, content=b"RIFF....WAVE")

    async def run() -> bytes:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await synthesize_sfx(config, "click", 0.4, 9, client=client)

    data = asyncio.run(run())
    assert data.startswith(b"RIFF")
    assert seen["payload"]["prompt"] == "click"
    assert seen["payload"]["seed"] == 9


def test_sfx_config_detection(monkeypatch) -> None:
    for key in ("AIGM_SFX_URL", "AIGM_SFX_MODEL", "AIGM_SFX_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    assert sfx_config() is None
    monkeypatch.setenv("AIGM_SFX_URL", "http://sfx")
    monkeypatch.setenv("AIGM_SFX_MODEL", "sfx-test")
    config = sfx_config()
    assert config is not None and config.model == "sfx-test"


def test_config_detection(monkeypatch, tmp_path: Path) -> None:
    for key in (
        "AIGM_COMFYUI_URL",
        "AIGM_COMFYUI_WORKFLOW",
        "AIGM_TTS_URL",
        "AIGM_TTS_MODEL",
    ):
        monkeypatch.delenv(key, raising=False)
    assert comfy_config() is None
    assert tts_config() is None

    workflow = tmp_path / "wf.json"
    workflow.write_text("{}", encoding="utf-8")
    monkeypatch.setenv("AIGM_COMFYUI_URL", "http://comfy")
    monkeypatch.setenv("AIGM_COMFYUI_WORKFLOW", str(workflow))
    monkeypatch.setenv("AIGM_TTS_URL", "http://tts/v1")
    monkeypatch.setenv("AIGM_TTS_MODEL", "tts-test")

    comfy = comfy_config()
    tts = tts_config()
    assert comfy is not None and comfy.model.startswith("comfyui:")
    assert tts is not None and tts.model == "tts-test"
