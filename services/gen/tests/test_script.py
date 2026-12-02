import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.llm import LlmConfig, parse_patch_content, request_patch
from app.main import app
from app.script import (
    EntityBrief,
    ScriptContext,
    ScriptGenerationError,
    ScriptPatch,
    build_mock_patch,
)

client = TestClient(app)


def test_mock_patch_is_valid_and_deterministic() -> None:
    first = build_mock_patch("별빛 우체국", "ko", ScriptContext())
    second = build_mock_patch("별빛 우체국", "ko", ScriptContext())
    assert first.model_dump() == second.model_dump()

    types = [node.type for node in first.flow.nodes]
    assert "line" in types
    assert "choice" in types
    assert "end" in types
    assert first.flow.entryNodeId == "n1"

    node_ids = {node.id for node in first.flow.nodes}
    for edge in first.flow.edges:
        assert edge.from_ in node_ids
        assert edge.to in node_ids


def test_mock_reuses_existing_entities() -> None:
    context = ScriptContext(
        entities=[
            EntityBrief(id="char-lina", name="리나", kind="character"),
            EntityBrief(id="char-noah", name="노아", kind="character"),
            EntityBrief(id="scene-rooftop", name="옥상", kind="scene"),
        ]
    )
    patch = build_mock_patch("별빛", "ko", context)
    assert patch.entities == []
    speakers = {node.data.get("speaker") for node in patch.flow.nodes if node.type == "line"}
    assert speakers <= {"char-lina", "char-noah"}


def test_script_endpoint_returns_patch() -> None:
    response = client.post(
        "/api/v1/generate/script",
        json={
            "prompt": "별빛 우체국",
            "locale": "ko",
            "existing": {"entities": [], "flows": []},
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["provider"] == "mock"
    patch = body["patch"]
    assert patch["flow"]["entryNodeId"] == "n1"
    assert patch["flow"]["edges"][0]["from"] == "n1"
    assert len(patch["flow"]["nodes"]) >= 4
    # response_model_exclude_none keeps optional labels out of the JSON
    assert "label" not in patch["flow"]["nodes"][0]
    assert "label" not in patch["flow"]["edges"][0]


def test_script_validation() -> None:
    assert client.post("/api/v1/generate/script", json={"prompt": ""}).status_code == 422


def test_parse_patch_content_handles_fences() -> None:
    patch = build_mock_patch("fence test", "ko")
    content = "```json\n" + json.dumps(patch.model_dump(by_alias=True)) + "\n```"
    assert parse_patch_content(content) == patch

    with pytest.raises(ScriptGenerationError):
        parse_patch_content("not json")


def test_request_patch_with_mock_transport() -> None:
    patch = build_mock_patch("transport", "ko")
    payload = patch.model_dump(by_alias=True)

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith("/chat/completions")
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": json.dumps(payload)}}]},
        )

    async def run() -> ScriptPatch:
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as http:
            return await request_patch(
                LlmConfig(url="http://fake/v1", model="test-model"),
                [],
                client=http,
            )

    result = asyncio.run(run())
    assert result.flow.name == patch.flow.name
    assert [node.id for node in result.flow.nodes] == [node.id for node in patch.flow.nodes]
