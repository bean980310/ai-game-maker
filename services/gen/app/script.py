"""Structured visual-novel script patches.

The AI returns a *patch*, never a whole project. The Rust queue stores it as
job result JSON and the editor previews it before applying. Keeping this schema
small is what makes AI output safe to merge into an existing project.
"""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

MOCK_SCRIPT_MODEL = "placeholder-script-v1"
ID_PATTERN = r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$"

NodeType = Literal["line", "choice", "end", "bg", "set", "jump"]


class ScriptEntity(BaseModel):
    id: str = Field(pattern=ID_PATTERN)
    kind: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    tags: list[str] = []
    components: dict[str, Any] = {}


class ScriptNode(BaseModel):
    id: str = Field(pattern=ID_PATTERN)
    type: NodeType
    label: str | None = None
    data: dict[str, Any] = {}


class ScriptEdge(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str = Field(pattern=ID_PATTERN)
    from_: str = Field(alias="from", pattern=ID_PATTERN)
    to: str = Field(pattern=ID_PATTERN)
    label: str | None = None


class ScriptFlow(BaseModel):
    idHint: str = Field(default="flow-ai", pattern=ID_PATTERN)
    name: str = Field(min_length=1, max_length=200)
    entryNodeId: str = Field(pattern=ID_PATTERN)
    nodes: list[ScriptNode] = Field(min_length=1)
    edges: list[ScriptEdge] = []

    @model_validator(mode="after")
    def validate_graph(self) -> ScriptFlow:
        node_ids = [node.id for node in self.nodes]
        if len(node_ids) != len(set(node_ids)):
            raise ValueError("flow contains duplicate node ids")
        if self.entryNodeId not in node_ids:
            raise ValueError("entryNodeId does not reference a node")
        for edge in self.edges:
            if edge.from_ not in node_ids:
                raise ValueError(f"edge {edge.id} has an unknown source {edge.from_}")
            if edge.to not in node_ids:
                raise ValueError(f"edge {edge.id} has an unknown target {edge.to}")
        return self


class ScriptPatch(BaseModel):
    summary: str = Field(min_length=1, max_length=500)
    locale: str = Field(default="ko", min_length=2, max_length=16)
    entities: list[ScriptEntity] = []
    flow: ScriptFlow


class ScriptResponse(BaseModel):
    provider: str
    model: str
    patch: ScriptPatch


class EntityBrief(BaseModel):
    id: str
    name: str
    kind: str


class FlowBrief(BaseModel):
    id: str
    name: str


class ScriptContext(BaseModel):
    entities: list[EntityBrief] = []
    flows: list[FlowBrief] = []


class ScriptRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    locale: str = Field(default="ko", min_length=2, max_length=16)
    existing: ScriptContext = ScriptContext()


class ScriptGenerationError(Exception):
    pass


def _new_character(index: int) -> ScriptEntity:
    defaults = (
        ("char-ai-arin", "아린", "#8fb8ff"),
        ("char-ai-doyun", "도윤", "#ffb38f"),
    )
    entity_id, name, color = defaults[index % len(defaults)]
    return ScriptEntity(
        id=entity_id,
        kind="character",
        name=name,
        tags=["ai"],
        components={"vn.sprite": {"color": color, "expression": "neutral"}},
    )


def build_mock_patch(
    prompt: str,
    locale: str = "ko",
    context: ScriptContext | None = None,
) -> ScriptPatch:
    """Deterministic template patch so S5 works without an LLM backend."""
    context = context or ScriptContext()
    existing_characters = [entity for entity in context.entities if entity.kind == "character"][:2]
    characters: list[EntityBrief | ScriptEntity] = list(existing_characters)
    new_entities: list[ScriptEntity] = []

    index = 0
    while len(characters) < 2:
        candidate = _new_character(index)
        if all(entity.id != candidate.id for entity in characters) and all(
            entity.id != candidate.id for entity in new_entities
        ):
            new_entities.append(candidate)
            characters.append(candidate)
        index += 1

    has_scene = any(entity.kind == "scene" for entity in context.entities)
    if not has_scene:
        new_entities.append(
            ScriptEntity(
                id="scene-ai",
                kind="scene",
                name="AI 장면",
                tags=["ai"],
                components={"vn.background": {"color": "#1a2430", "description": prompt[:120]}},
            )
        )

    first, second = characters[0], characters[1]
    title = (prompt.strip() or "새 장면")[:40]
    nodes = [
        ScriptNode(
            id="n1",
            type="line",
            data={"speaker": first.id, "text": f"{title}. 첫 장면의 막이 오른다."},
        ),
        ScriptNode(
            id="n2",
            type="line",
            data={"speaker": second.id, "text": "여기서부터 이야기가 달라질 거야."},
        ),
        ScriptNode(id="n3", type="choice", data={"prompt": "어떻게 할까?"}),
        ScriptNode(
            id="n4",
            type="line",
            label="나아간다",
            data={"speaker": first.id, "text": "좋아, 가보자."},
        ),
        ScriptNode(
            id="n5",
            type="line",
            label="돌아간다",
            data={"speaker": second.id, "text": "아직은 때가 아니야."},
        ),
        ScriptNode(id="n6", type="end", data={}),
    ]
    edges = [
        ScriptEdge(id="e1", from_="n1", to="n2"),
        ScriptEdge(id="e2", from_="n2", to="n3"),
        ScriptEdge(id="e3", from_="n3", to="n4", label="나아간다"),
        ScriptEdge(id="e4", from_="n3", to="n5", label="돌아간다"),
        ScriptEdge(id="e5", from_="n4", to="n6"),
        ScriptEdge(id="e6", from_="n5", to="n6"),
    ]

    return ScriptPatch(
        summary=f"{title} — 자동 생성된 선택지 장면",
        locale=locale,
        entities=new_entities,
        flow=ScriptFlow(
            idHint="flow-ai",
            name=f"{title} (AI)",
            entryNodeId="n1",
            nodes=nodes,
            edges=edges,
        ),
    )


SCHEMA_HINT = """{
  "summary": "one sentence",
  "locale": "ko",
  "entities": [
    {"id": "file-safe-id", "kind": "character|scene|prop", "name": "...", "tags": [],
     "components": {"vn.sprite": {"color": "#8fb8ff", "expression": "neutral"}}}
  ],
  "flow": {
    "idHint": "flow-ai",
    "name": "...",
    "entryNodeId": "n1",
    "nodes": [
      {"id": "n1", "type": "line", "data": {"speaker": "existing-or-new-entity-id", "text": "..."}},
      {"id": "n2", "type": "choice", "data": {"prompt": "..."}},
      {"id": "n3", "type": "end", "data": {}}
    ],
    "edges": [{"id": "e1", "from": "n1", "to": "n2", "label": "optional"}]
  }
}"""


def build_messages(
    prompt: str,
    locale: str,
    context: ScriptContext,
) -> list[dict[str, str]]:
    system = (
        "You are a visual novel scenario writer. Write a short, playable scene "
        "and return ONLY a JSON object matching this schema. Do not wrap it in "
        "markdown. Use existing entity ids for speakers when they fit; only add "
        "entities that are necessary. Node ids must be unique, entryNodeId and "
        "every edge endpoint must reference an existing node.\n\n" + SCHEMA_HINT
    )
    user = json_dumps(
        {
            "prompt": prompt,
            "locale": locale,
            "existing": context.model_dump(),
        }
    )
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ]


def json_dumps(value: Any) -> str:
    import json

    return json.dumps(value, ensure_ascii=False)


def strip_code_fence(content: str) -> str:
    text = content.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()
