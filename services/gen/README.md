# aigm-gen

AI Game Maker 생성 서비스. 시나리오 패치, 이미지, TTS, 음악 생성을 담당하는 Python
워커입니다. **비즈니스 로직은 두지 않고**, Rust/Tauri가 잡 큐로 호출하는 순수 추론
계층으로 유지합니다.

## Run (dev)

```bash
uv run --directory services/gen uvicorn app.main:app --reload --host 127.0.0.1 --port 8787
```

## Endpoints

| Method | Path | Body |
| --- | --- | --- |
| GET | `/health` | — |
| GET | `/api/v1/capabilities` | — |
| POST | `/api/v1/generate/image` | `{prompt, width?, height?, seed?}` |
| POST | `/api/v1/generate/voice` | `{text, voice?, speed?}` |
| POST | `/api/v1/generate/music` | `{prompt, seconds?, seed?}` |
| POST | `/api/v1/generate/script` | `{prompt, locale?, existing?: {entities, flows}}` |

이미지/보이스/음악 응답 계약:

```json
{
  "kind": "image", "mime": "image/png", "data": "<base64>",
  "provider": "mock", "model": "placeholder-image-v1",
  "prompt": "...", "seed": 123, "bytes": 2823
}
```

시나리오 응답 계약:

```json
{
  "provider": "mock", "model": "placeholder-script-v1",
  "patch": {
    "summary": "...", "locale": "ko",
    "entities": [{"id": "...", "kind": "character", "name": "...", "tags": [], "components": {}}],
    "flow": {"idHint": "flow-ai", "name": "...", "entryNodeId": "n1",
             "nodes": [{"id": "n1", "type": "line", "data": {"speaker": "...", "text": "..."}}],
             "edges": [{"id": "e1", "from": "n1", "to": "n2"}]}
  }
}
```

## Providers

기본값은 **결정론적 mock**입니다. 아래 환경변수를 설정하면 실제 백엔드가 우선 사용됩니다.

| 대상 | 환경변수 |
| --- | --- |
| ComfyUI 이미지 | `AIGM_COMFYUI_URL`, `AIGM_COMFYUI_WORKFLOW` |
| OpenAI-compatible TTS | `AIGM_TTS_URL`, `AIGM_TTS_MODEL`, `AIGM_TTS_VOICE`, `AIGM_TTS_API_KEY?` |
| OpenAI-compatible LLM | `AIGM_LLM_URL`, `AIGM_LLM_MODEL`, `AIGM_LLM_API_KEY?` |

ComfyUI 워크플로우는 **API 포맷**으로 내보내고 다음 플레이스홀더를 넣습니다.

- `__PROMPT__` (문자열)
- `__SEED__`, `__WIDTH__`, `__HEIGHT__` (정수)

`/api/v1/capabilities`가 현재 어떤 provider가 활성화됐는지 알려줍니다.
실제 백엔드 어댑터는 `httpx.MockTransport` 기반 테스트로 검증되어 있습니다.

## Sidecar (packaged app)

```bash
pnpm build:sidecar
# apps/desktop/src-tauri/binaries/aigm-gen-<target-triple> (about 21 MB)

# run it manually next to the packaged app:
./apps/desktop/src-tauri/binaries/aigm-gen-aarch64-apple-darwin
```

The bundled Tauri app starts this sidecar automatically unless something is
already listening on `127.0.0.1:8787` (for example `pnpm gen:dev`).

## Runtime configuration

The desktop app stores generation settings in `generation.json` and starts the
sidecar with `AIGM_CONFIG_PATH` (and `AIGM_GEN_PORT`). The service reads the file
on every provider lookup, so provider changes apply without a restart.

```json
{
  "baseUrl": "http://127.0.0.1:8787",
  "autoStartSidecar": true,
  "llm": {"provider": "auto", "url": "", "model": "", "apiKey": ""},
  "image": {"provider": "auto", "url": "", "workflow": ""},
  "tts": {"provider": "auto", "url": "", "model": "", "voice": "alloy", "apiKey": ""}
}
```

`provider: "auto"` keeps the environment-variable behavior, `mock` forces the
placeholder provider, and `llm` / `comfyui` / `openai` require their URL fields.
