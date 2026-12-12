"""AI Game Maker generation service.

S4 exposes deterministic mock providers behind the real HTTP contract:

    POST /api/v1/generate/image   -> base64 PNG
    POST /api/v1/generate/voice   -> base64 WAV
    POST /api/v1/generate/music   -> base64 WAV

S5/S6 replace the mock providers with ComfyUI / TTS / LLM backends without
changing the Rust job queue or the response shape.
"""

from __future__ import annotations

import base64
import os
import sys
import time
from datetime import UTC, datetime
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from .comfyui import comfy_config
from .comfyui import generate_image as generate_comfy_image
from .generators import (
    AUDIO_MIME,
    IMAGE_MIME,
    MOCK_IMAGE_MODEL,
    MOCK_MUSIC_MODEL,
    MOCK_PROVIDER,
    MOCK_SFX_MODEL,
    MOCK_VOICE_MODEL,
    generate_image,
    generate_music,
    generate_sfx,
    generate_voice,
    prompt_seed,
)
from .llm import llm_config, request_patch
from .script import (
    MOCK_SCRIPT_MODEL,
    ScriptGenerationError,
    ScriptRequest,
    ScriptResponse,
    build_messages,
    build_mock_patch,
)
from .sfx import sfx_config, synthesize_sfx
from .tcg_online import router as tcg_online_router
from .tts import synthesize, tts_config
from .vn_saves import router as vn_saves_router

SERVICE_NAME = "aigm-gen"
SERVICE_VERSION = "0.3.0"

_started_at = time.monotonic()
_started_wall = datetime.now(UTC)


app = FastAPI(
    title="AI Game Maker Generation Service",
    version=SERVICE_VERSION,
)
app.include_router(vn_saves_router)
app.include_router(tcg_online_router)

# The desktop app passes a random token to the bundled sidecar. When the token
# is absent (pnpm gen:dev) the service stays open for local development.
SIDECAR_TOKEN = os.getenv("AIGM_GEN_TOKEN", "").strip()


@app.middleware("http")
async def require_sidecar_token(request: Request, call_next):
    if SIDECAR_TOKEN and request.method != "OPTIONS":
        expected = f"Bearer {SIDECAR_TOKEN}"
        if request.headers.get("authorization") != expected:
            return JSONResponse(status_code=401, content={"detail": "invalid sidecar token"})
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "tauri://localhost",
        "http://tauri.localhost",
    ],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class HealthResponse(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    status: str
    service: str
    version: str
    python: str
    started_at: datetime = Field(alias="startedAt", serialization_alias="startedAt")
    uptime_s: float = Field(alias="uptimeS", serialization_alias="uptimeS")


class Capability(BaseModel):
    id: str
    kind: Literal["llm", "image", "tts", "audio", "sfx", "script"]
    available: bool
    detail: str


class CapabilitiesResponse(BaseModel):
    service: str
    version: str
    capabilities: list[Capability]


class ImageRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    width: int = Field(default=960, ge=64, le=2048)
    height: int = Field(default=540, ge=64, le=2048)
    seed: int | None = None


class VoiceRequest(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    voice: str = Field(default="default", max_length=100)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)


class MusicRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    seconds: float = Field(default=4.0, ge=1.0, le=12.0)
    seed: int | None = None


class SfxRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    seconds: float = Field(default=0.6, ge=0.1, le=2.0)
    seed: int | None = None


class GeneratedAssetResponse(BaseModel):
    kind: Literal["image", "voice", "music", "sfx"]
    mime: str
    data: str
    provider: str
    model: str
    prompt: str
    seed: int
    bytes: int


def _encode(
    kind: Literal["image", "voice", "music", "sfx"],
    mime: str,
    payload: bytes,
    model: str,
    prompt: str,
    seed: int,
    provider: str = MOCK_PROVIDER,
) -> GeneratedAssetResponse:
    return GeneratedAssetResponse(
        kind=kind,
        mime=mime,
        data=base64.b64encode(payload).decode("ascii"),
        provider=provider,
        model=model,
        prompt=prompt,
        seed=seed,
        bytes=len(payload),
    )


@app.get("/", include_in_schema=False)
def root() -> dict[str, str]:
    return {
        "service": SERVICE_NAME,
        "version": SERVICE_VERSION,
        "docs": "/docs",
        "health": "/health",
    }


@app.get("/health", response_model=HealthResponse, response_model_by_alias=True)
def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        service=SERVICE_NAME,
        version=SERVICE_VERSION,
        python=f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}",
        started_at=_started_wall,
        uptime_s=round(time.monotonic() - _started_at, 3),
    )


@app.get(
    "/api/v1/capabilities",
    response_model=CapabilitiesResponse,
    response_model_by_alias=True,
)
def capabilities() -> CapabilitiesResponse:
    return CapabilitiesResponse(
        service=SERVICE_NAME,
        version=SERVICE_VERSION,
        capabilities=[
            Capability(
                id="llm.local",
                kind="llm",
                available=False,
                detail="llama.cpp / Ollama (S5)",
            ),
            Capability(
                id="image.comfyui",
                kind="image",
                available=comfy_config() is not None,
                detail="ComfyUI workflow (AIGM_COMFYUI_URL / AIGM_COMFYUI_WORKFLOW)",
            ),
            Capability(
                id="image.mock",
                kind="image",
                available=True,
                detail="deterministic placeholder PNG (S4)",
            ),
            Capability(
                id="tts.openai",
                kind="tts",
                available=tts_config() is not None,
                detail="OpenAI-compatible /audio/speech (AIGM_TTS_URL / AIGM_TTS_MODEL)",
            ),
            Capability(
                id="tts.mock",
                kind="tts",
                available=True,
                detail="deterministic placeholder WAV (S4)",
            ),
            Capability(
                id="audio.mock",
                kind="audio",
                available=True,
                detail="deterministic placeholder music loop (S4)",
            ),
            Capability(
                id="sfx.mock",
                kind="sfx",
                available=True,
                detail="deterministic placeholder SFX burst (S20)",
            ),
            Capability(
                id="sfx.http",
                kind="sfx",
                available=sfx_config() is not None,
                detail="HTTP /audio/sfx provider (AIGM_SFX_URL / AIGM_SFX_MODEL)",
            ),
            Capability(
                id="script.mock",
                kind="script",
                available=True,
                detail="deterministic template patch (S5)",
            ),
            Capability(
                id="script.llm",
                kind="script",
                available=llm_config() is not None,
                detail="OpenAI-compatible chat completions (AIGM_LLM_URL / AIGM_LLM_MODEL)",
            ),
        ],
    )


@app.post("/api/v1/generate/image", response_model=GeneratedAssetResponse)
async def generate_image_endpoint(payload: ImageRequest) -> GeneratedAssetResponse:
    seed = payload.seed if payload.seed is not None else prompt_seed(payload.prompt)
    config = comfy_config()
    if config is not None:
        try:
            data = await generate_comfy_image(
                config, payload.prompt, payload.width, payload.height, seed
            )
        except RuntimeError as error:
            raise HTTPException(status_code=502, detail=str(error)) from error
        return _encode(
            "image",
            IMAGE_MIME,
            data,
            config.model,
            payload.prompt,
            seed,
            provider="comfyui",
        )

    data, seed = generate_image(
        payload.prompt,
        width=payload.width,
        height=payload.height,
        seed=payload.seed,
    )
    return _encode("image", IMAGE_MIME, data, MOCK_IMAGE_MODEL, payload.prompt, seed)


@app.post("/api/v1/generate/voice", response_model=GeneratedAssetResponse)
async def generate_voice_endpoint(payload: VoiceRequest) -> GeneratedAssetResponse:
    config = tts_config()
    if config is not None:
        try:
            data = await synthesize(config, payload.text, payload.voice, payload.speed)
        except RuntimeError as error:
            raise HTTPException(status_code=502, detail=str(error)) from error
        return _encode(
            "voice",
            AUDIO_MIME,
            data,
            config.model,
            payload.text,
            prompt_seed(payload.text),
            provider="openai-compatible",
        )

    data, seed = generate_voice(payload.text, payload.voice, payload.speed)
    return _encode("voice", AUDIO_MIME, data, MOCK_VOICE_MODEL, payload.text, seed)


@app.post("/api/v1/generate/music", response_model=GeneratedAssetResponse)
def generate_music_endpoint(payload: MusicRequest) -> GeneratedAssetResponse:
    data, seed = generate_music(payload.prompt, seconds=payload.seconds, seed=payload.seed)
    return _encode("music", AUDIO_MIME, data, MOCK_MUSIC_MODEL, payload.prompt, seed)


@app.post("/api/v1/generate/sfx", response_model=GeneratedAssetResponse)
async def generate_sfx_endpoint(payload: SfxRequest) -> GeneratedAssetResponse:
    seed = payload.seed if payload.seed is not None else prompt_seed(payload.prompt)
    config = sfx_config()
    if config is not None:
        try:
            data = await synthesize_sfx(config, payload.prompt, payload.seconds, seed)
        except RuntimeError as error:
            raise HTTPException(status_code=502, detail=str(error)) from error
        return _encode(
            "sfx",
            AUDIO_MIME,
            data,
            config.model,
            payload.prompt,
            seed,
            provider="http",
        )

    data, seed = generate_sfx(payload.prompt, seconds=payload.seconds, seed=payload.seed)
    return _encode("sfx", AUDIO_MIME, data, MOCK_SFX_MODEL, payload.prompt, seed)


@app.post(
    "/api/v1/generate/script",
    response_model=ScriptResponse,
    response_model_exclude_none=True,
)
async def generate_script_endpoint(payload: ScriptRequest) -> ScriptResponse:
    config = llm_config()
    if config is None:
        return ScriptResponse(
            provider="mock",
            model=MOCK_SCRIPT_MODEL,
            patch=build_mock_patch(payload.prompt, payload.locale, payload.existing),
        )

    try:
        patch = await request_patch(
            config,
            build_messages(payload.prompt, payload.locale, payload.existing),
        )
    except ScriptGenerationError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error
    return ScriptResponse(provider="llm", model=config.model, patch=patch)
