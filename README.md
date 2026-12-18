# AI Game Maker

AI로 시나리오·일러스트·보이스·오디오를 생성해 비주얼 노벨, TRPG/TCG, RPG를 만드는
데스크탑 게임 제작 도구. **장르 중립 커널 + 장르 킷 + 에셋 파운드리** 구조를 목표로
합니다.

현재 단계: **Production Beta · Sprint 33 + TCG/VN 완성 — 제작 도구 마무리**

## 구성

| 레이어 | 기술 | 역할 |
| --- | --- | --- |
| `apps/studio` | React 19 + Vite 8 + TS | 에디터 UI (트리·대사 테이블·인스펙터·에셋 빈) + 프리뷰 |
| `apps/desktop` | Rust + Tauri 2 | 원자적 파일 IO, SQLite 잡 큐, blake3 에셋 저장/캐시 |
| `packages/schema` | Zod | 프로젝트 문서 스키마 + 마이그레이션 레지스트리 |
| `packages/engine` | 순수 TS | 결정론적 커널 (시드 RNG, 커맨드/이벤트 로그, 스냅샷, 리플레이) |
| `packages/project` | 순수 TS | 디렉터리 직렬화, 스토리지 포트, 편집 연산(엔티티/플로우/노드/에셋) |
| `packages/kit-vn` | 순수 TS | VN 장르 킷: 플로우 실행 리듀서, 커맨드, 뷰 모델 |
| `packages/kit-tcg` | 순수 TS | TCG 장르 킷: 존/턴/유닛 전투, 뷰 모델 |
| `packages/kit-trpg` | 순수 TS | TRPG 킷: d20 판정, 시트, 인벤토리, 장면 |
| `packages/kit-rpg` | 순수 TS | RPG 킷: 턴 전투, 스킬/아이템, XP/레벨 |
| `packages/runtime-web` | PixiJS 8 | VN StageView 렌더러 (placeholder + 생성 이미지) |
| `apps/player` | Vite + TS | 익스포트용 독립 플레이어 (단일 HTML) |
| `services/gen` | Python + uv + FastAPI | mock + ComfyUI/TTS/LLM 어댑터, 시나리오 패치 |
| `tools` | Python / Node | 아이콘 생성, 코드젠, 익스포트 |

설계 원칙:

- **Rust는 게임 스키마를 모른다.** 상대 경로 → UTF-8 JSON 맵만 원자적으로 읽고 쓴다.
  문서 조립/검증은 `@aigm/project`가 담당한다.
- **Python은 추론만 한다.** 비즈니스 로직/상태는 넣지 않는다.
- **스키마는 Zod 하나.** 여기서 JSON Schema를 뽑아 Python/LLM 쪽에 공급한다.
- **엔진은 headless.** DOM 의존이 없어 Node 테스트, 웹 프리뷰, AI 배치 시뮬레이션에
  같은 코드를 쓴다.

## 프로젝트 레이아웃

개발/저장 포맷은 git 친화적인 디렉터리입니다. 익스포트할 때만 zip으로 묶습니다.

```
project/
├─ project.json          # meta + settings (엔티티 목록 없음)
├─ entities/<id>.json    # Entity 1개 = 파일 1개
├─ flows/<id>.json       # Flow 1개 = 파일 1개
└─ assets/manifest.json  # Asset[] + provenance
```

- 엔티티/플로우/에셋은 **id 순으로 정규화**되어 결정론적으로 직렬화됩니다.
- 저장 중 `project.json`을 **마지막에** 쓰고, 기존 파일은 `.bak`으로 백업합니다.
- 경로 traversal/허용되지 않은 경로는 Rust에서 거부합니다.

## 커널 (S1)

```ts
World   { tick, entities, resources, rng, status }
Command { type, payload }
Event   { type, payload }
Reducer (payload, ctx) => void        // world를 직접 변경, 이벤트 emit
System  (events, ctx) => void         // 커맨드 enqueue, 이벤트 emit
```

한 틱의 순서:

1. 이전에 큐에 들어온 **external** 커맨드 적용
2. 등록 순서대로 시스템 1회 실행
3. 시스템이 큐에 넣은 **system** 커맨드 적용

재현성:

- `Rng`는 mulberry32 + uint32 상태 → 스냅샷/복원이 정확함
- `kernel.hash()`는 월드 상태만 정렬 직렬화 후 FNV-1a 64로 해싱
- `replay({ snapshot, commands, endTick })`는 **external 커맨드만** 재적용하고
  system 커맨드는 시스템이 다시 파생
- 동일 시드 + 동일 로그 → 동일 해시 (테스트로 보장)

## VN 킷 (S2)

`kit-vn`은 커널 위에 올라가는 첫 장르 플러그인입니다. 플로우 그래프와 실행 상태를
`world.resources["kit.vn"]`에 넣기 때문에 리플레이에 외부 입력이 필요 없습니다.

지원 노드:

| 타입 | 동작 |
| --- | --- |
| `line` | 화자/대사 표시. `vn.advance`로 다음 노드로 |
| `choice` | 나가는 엣지를 선택지로 노출. `vn.choose { targetId }` |
| `end` | 엔딩 |
| `bg` | 배경 변경 후 자동 진행 |
| `set` | `vars`에 값 저장 후 자동 진행 |
| `jump` | 다른 플로우/노드로 이동 |

커맨드: `vn.start` · `vn.advance` · `vn.choose` · `vn.restart`

뷰 모델(`selectVnView`)은 월드 상태에서 배경/스프라이트/화자/대사/선택지를 계산합니다.
`@aigm/runtime-web`의 `VnStage`는 이 뷰 모델만 받아 PixiJS로 그리므로, 이후 장르
킷도 같은 방식으로 렌더러를 분리할 수 있습니다.

S2 렌더링은 **placeholder-first**입니다. 캐릭터는 색상 카드, 배경은 단색으로 그려
내러티브/선택지/키보드 조작을 먼저 검증하고, 생성 이미지는 S4에서 같은 뷰 모델에
주입합니다.

## 에디터 (S3)

3-패널 레이아웃:

- **왼쪽 트리**: 장면/캐릭터/소품 엔티티, 플로우, 에셋. 섹션의 `+`로 생성.
- **가운데 스토리 테이블**: 노드별 화자·대사·라벨 인라인 편집. `+ 라인`은 엔드 노드
  앞에 삽입하고 모든 진입 엣지를 재연결합니다. 노드 삭제 시 이웃을 다시 잇습니다.
- **오른쪽 인스펙터**: 엔티티 컴포넌트(`vn.background`/`vn.sprite`/`vn.prop`), 노드
  타입별 필드(선택지 엣지 라벨 포함), 에셋 메타데이터와 provenance.

동작:

- **저장**: Rust 원자적 쓰기 + `.bak`. 툴바 저장 또는 `⌘/Ctrl+S`.
- **Undo/Redo**: 스냅샷 스택(50). 같은 필드를 연속 편집하면 한 단계로 병합.
- **프리뷰**: “프리뷰 반영”을 누르면 현재 프로젝트로 커널을 재시작. 편집 중에는
  실행 상태를 유지합니다.
- **시스템 탭**: S0/S1 진단과 리플레이 하네스. 하네스는 편집 프로젝트와 분리된
  `projects/demo-harness`를 사용합니다.

편집 연산은 `packages/project/src/editing.ts`의 순수 함수로 분리되어 테스트됩니다.

## 생성 파이프라인 (S4)

```
Studio (GENERATE 버튼)
  → Tauri `job_enqueue` (kind, payload)
  → SQLite jobs: queued → running
  → POST 127.0.0.1:8787/api/v1/generate/{image,voice,music}
  → Python mock provider → base64 PNG/WAV
  → blake3 해시 + 프롬프트 캐시 → <project>/assets/generated/<id>.<ext>
  → jobs: succeeded(result metadata)
  → Studio: 에셋 매니페스트 + 엔티티 컴포넌트 연결
```

- **Provider (S4)**: `mock` — 결정론적 그라데이션 PNG, 음절 사인파 WAV, 코드 패드 WAV.
  실제 모델이 없어도 큐·저장·캐시·UI를 끝까지 검증할 수 있습니다.
- **API 계약**: `{kind, mime, data(base64), provider, model, prompt, seed, bytes}`.
  S5의 ComfyUI/TTS도 이 응답만 맞추면 Rust/UI는 그대로 동작합니다.
- **잡 큐**: Rust가 소유. `queued → running → succeeded | failed | cancelled`,
  0~1 진행률, 취소는 best-effort.
- **캐시**: 요청 파라미터의 해시를 키로 `asset-cache/<blake3>.<ext>`에 원본을 저장.
  같은 프롬프트/시드는 HTTP 호출 없이 재사용합니다.
- **에셋**: 파일은 `assets/generated/`, 매니페스트에는 blake3 `hash`, `bytes`,
  `provenance`(provider/model/prompt/seed)가 기록됩니다.
- **UI**: 장면/캐릭터 인스펙터의 `GENERATE`(이미지·보이스), 진행률, 썸네일,
  에셋 인스펙터 썸네일, 시스템 탭의 잡 목록.

E2E 스모크:

```bash
# Python 서비스가 떠 있는 상태에서
VITE_AIGM_SMOKE=1 pnpm app:dev
# → Tauri 웹뷰가 이미지/보이스 잡을 실제로 큐에 넣고
#   assets/generated/asset-smoke-{image.png,voice.wav}를 생성
```

Rust+Python 통합 테스트(서비스 필요):

```bash
pnpm test:integration
```

## AI 시나리오 & provider (S5)

AI는 프로젝트 전체를 쓰지 않고 **ScriptPatch**만 반환합니다. Rust가 결과를 저장하고,
스튜디오는 미리보기 후에만 프로젝트에 적용합니다.

```json
{
  "summary": "...",
  "entities": [{ "id": "char-ai-1", "kind": "character", "name": "...", "tags": [], "components": {} }],
  "flow": {
    "idHint": "flow-ai",
    "name": "...",
    "entryNodeId": "n1",
    "nodes": [{ "id": "n1", "type": "line", "data": { "speaker": "char-ai-1", "text": "..." } }],
    "edges": [{ "id": "e1", "from": "n1", "to": "n2" }]
  }
}
```

- `POST /api/v1/generate/script` — Pydantic과 Zod 양쪽에서 그래프까지 검증
- provider: `mock`(결정론 템플릿) 또는 `llm`(OpenAI-compatible chat completions)
- Rust `script` 잡이 결과를 `jobs.result`에 저장 (에셋 파일 없음)
- 스튜디오 **AI 스토리** 탭: 프롬프트 → 생성 → Diff 미리보기 → 적용
- 적용은 `applyScriptPatch` 순수 함수로 처리되며 **Undo 한 단계**로 되돌릴 수 있습니다.
  - 기존 id 엔티티는 건너뜀, 플로우 id 충돌 시 suffix
  - entry/edge는 스키마 검증을 통과한 패치만 적용

실제 provider 활성화:

```bash
# LLM (Ollama / vLLM / OpenAI-compatible)
AIGM_LLM_URL=http://127.0.0.1:11434/v1 AIGM_LLM_MODEL=qwen2.5:14b pnpm dev

# ComfyUI 이미지 (API 포맷 워크플로우)
AIGM_COMFYUI_URL=http://127.0.0.1:8188 \
AIGM_COMFYUI_WORKFLOW=/path/to/workflow_api.json pnpm dev

# OpenAI-compatible TTS
AIGM_TTS_URL=http://127.0.0.1:8880/v1 AIGM_TTS_MODEL=tts-1 pnpm dev
```

- ComfyUI 워크플로우 플레이스홀더: `__PROMPT__`, `__SEED__`, `__WIDTH__`, `__HEIGHT__`
- TTS는 `POST {url}/audio/speech`로 WAV를 받습니다.
- 설정이 없으면 mock provider가 그대로 사용되며, `/api/v1/capabilities`가 현재
  활성 provider를 보고합니다.
- 실제 어댑터는 `httpx.MockTransport` 테스트로 계약을 검증했습니다. 라이브 서버
  스모크는 각 백엔드가 준비된 환경에서 수행해야 합니다.

## TCG 킷 (S6)

`kit-tcg`는 VN 다음의 두 번째 장르 킷이며, 같은 커널/리플레이 위에서 동작합니다.

- 카드 4종 · 플레이어당 10장 덱 · HP 20 · 마나 1→10
- 커맨드: `tcg.start` · `tcg.playCard` · `tcg.attack` · `tcg.endTurn` · `tcg.restart`
- 규칙: 소환된 유닛은 다음 턴부터 공격, 턴 시작 시 마나 증가·1장 드로우·준비 상태 갱신
- 상태는 `world.resources["kit.tcg"]`, 셔플은 시드 RNG로 결정론적
- UI: **TCG 데모** 탭에서 보드/핸드/공격 대상/로그를 조작
- 테스트 8개: 시작, 소환, 마나 거부, 영웅 공격, 유닛 처치, 턴 전환, 승리, 리플레이

## 웹 익스포트 (S6)

`내보내기` 버튼은 현재 프로젝트를 **단일 HTML 파일**로 패키징합니다.

- `pnpm build:player` → `@aigm/player` 빌드 → `apps/studio/public/player-template.html`
- 스튜디오가 템플릿의 `__AIGM_PROJECT__`에 프로젝트 JSON을 주입
- Tauri: `~/Documents/AI Game Maker/<slug>-<timestamp>.html`에 저장, Finder로 열기
- 브라우저 모드: 파일 다운로드
- 결과 HTML은 오프라인에서 VN을 실행합니다 (PixiJS + kit-vn + 프로젝트 포함)

한계: 익스포트는 프로젝트 JSON을 포함하며, 이미지 임베드는 S7에서 추가되었습니다.
오디오는 아직 HTML에 포함하지 않습니다.

## TRPG / RPG 킷 (S7)

**`kit-trpg`**
- d20 + 속성 수정치 vs DC, 자연 20/1 크리티컬
- HP · XP · 인벤토리 · 장면, 최근 판정 기록
- 커맨드: `trpg.start` · `trpg.rollCheck` · `trpg.adjustHp` · `trpg.addItem` ·
  `trpg.removeItem` · `trpg.setScene` · `trpg.awardXp` · `trpg.restart`
- 테스트 6개

**`kit-rpg`**
- 턴 전투: 공격 · 강타(MP 3) · 회복 아이템 · 적 반격
- XP/레벨업, 승리/패배
- 커맨드: `rpg.start` · `rpg.attack` · `rpg.useSkill` · `rpg.useItem` · `rpg.restart`
- 테스트 7개

스튜디오의 **킷 데모** 탭에서 TCG/TRPG/RPG를 전환합니다. 세 킷 모두 같은 커널,
시드 RNG, 스냅샷/리플레이 위에서 동작합니다.

## 에셋 임베드 (S7)

- 생성된 이미지 에셋을 Pixi 스테이지가 로드합니다: 배경은 전체 화면, 캐릭터는 카드 상단 배너
- 스튜디오 프리뷰와 익스포트 플레이어가 같은 `assetId`를 사용합니다.
- 익스포트 페이로드가 `{project, assets}`로 확장되어 이미지가 data URL로 HTML에 포함됩니다.
- 검증: 이미지 생성 → 매니페스트/엔티티 연결 → 단일 HTML 익스포트 → 오프라인에서 이미지 표시
- 오디오 임베드/재생은 아직 없습니다.

## 보이스 & 오디오 (S8)

- 라인 노드 인스펙터의 **이 줄 보이스 생성**이 현재 대사 텍스트로 voice 잡을 실행합니다.
- 결과는 `data.voiceAssetId`와 에셋 매니페스트(provider/model/prompt/seed)에 기록됩니다.
- 스튜디오 프리뷰와 익스포트 플레이어가 해당 보이스를 자동 재생합니다.
  - `voiceAssetId`가 바뀔 때만 재생하며, 이전 오디오는 중지합니다.
  - 브라우저 autoplay 정책으로 첫 라인은 사용자 상호작용 전까지 재생이 막힐 수 있습니다.
- 익스포트 HTML에는 이미지와 오디오가 **data URL**로 함께 포함됩니다.
- BGM 믹싱과 볼륨 UI는 S9에서, SFX 채널은 S19에서 추가되었습니다.

## TCG AI 상대 (S8)

- `createTcgRuntime({ autoOpponent: true })`가 결정론적 그리디 AI 시스템을 등록합니다.
- AI는 한 틱에 한 행동: 마나가 되는 카드 소환 → 준비된 유닛 공격 → 턴 종료.
- 스튜디오 TCG 데모에 **AI 상대** 토글을 추가했고, 켜면 새 게임부터 적용됩니다.
- 테스트: AI가 실제로 행동하고 턴을 플레이어에게 돌려주는지 검증.

## 프로젝트 연결 & 믹서 (S9)

**TCG 덱**
- `settings.kits.tcg.playerDeck`에 저장됩니다 (Zod 스키마 + 기본 10장).
- TCG 데모의 **덱 편집**에서 카드 수를 조절하면 프로젝트가 dirty/undo 대상이 됩니다.
- 새 게임은 현재 덱을 사용하고, AI 상대도 같은 덱을 사용합니다. 최소 5장이 필요합니다.

**오디오**
- `settings.audio` (master/bgm/voice, 0..1)가 프로젝트에 저장됩니다.
- `VnAudio` 믹서가 BGM 루프와 라인 보이스를 관리하며, 볼륨 변경이 즉시 반영됩니다.
- 프리뷰 사이드 패널에 볼륨 슬라이더가 있습니다.
- 장면 인스펙터에서 BGM 에셋을 선택하고, GENERATE에서 BGM을 생성할 수 있습니다.
- 익스포트 플레이어도 같은 볼륨 설정을 사용합니다.

## Production Beta · Sprint 1 (프로젝트 수명주기)

- **웰컴 화면**: 새 프로젝트 만들기, 기존 프로젝트 폴더 열기, 최근 프로젝트 목록
- 마지막 프로젝트 자동 복원, 최근 목록은 앱 데이터의 `recent-projects.json`에 저장
- **프로젝트 잠금**: `.aigm.lock` + single-instance 플러그인으로 동시 편집 방지
- **자동 저장**: 편집 후 1.5초 디바운스 저장, 창 닫기 전 저장
- **백업**: 기존 `.bak` + `backups/<timestamp>/` 로테이션 (10분 간격, 최대 10개)
- **프로젝트 메뉴**: 목록/새 프로젝트, 열기, 다른 이름으로 저장, 닫기
- Error Boundary와 복구 안내

`다른 이름으로 저장`은 안전을 위해 **비어 있는 폴더만** 허용합니다. 기존 프로젝트가
있는 폴더에 덮어쓰면 이전 엔티티 파일이 남아 데이터가 섞일 수 있기 때문입니다.

개발용 브라우저 모드에서는 기존처럼 데모 프로젝트를 자동으로 엽니다.
웰컴 화면만 확인하려면 `http://localhost:5173/?welcome`을 사용하세요.

## Production Beta · Sprint 2 (보안 & 업데이트)

- **CSP**: 개발/프로덕션 CSP를 분리하고 `script-src 'self'`, `object-src 'none'`,
  `frame-ancestors 'none'`으로 조였습니다. 인라인 스타일만 허용합니다.
- **API 키 키체인**: LLM/TTS API 키는 `generation.json`에 쓰지 않고 macOS 키체인
  (`dev.aigm.studio` 서비스)에 저장합니다. 기존 평문 키는 앱 시작/설정 열기 시 자동으로
  키체인으로 이전되고 파일에서 지워집니다.
- **사이드카 토큰**: 앱 시작마다 랜덤 토큰을 만들어 번들 사이드카에 `AIGM_GEN_TOKEN`으로
  전달합니다. Rust 쪽 HTTP 클라이언트만 `Authorization: Bearer` 헤더를 붙이므로 다른
  로컬 프로세스가 생성 API를 호출할 수 없습니다. `pnpm gen:dev`(토큰 없음)는 그대로 열려 있습니다.
- **프로바이더 키 전달**: 키는 사이드카 환경변수(`AIGM_LLM_API_KEY`, `AIGM_TTS_API_KEY`)로만
  전달되고, 설정 변경 시 사이드카를 자동 재시작합니다.
- **자동 업데이트**: `tauri-plugin-updater` + 공개 GitHub Releases. 앱은 6초 뒤 조용히
  확인하고, 상단의 `업데이트 확인` 버튼으로 수동 확인/설치할 수 있습니다. 설치 후 자동 재시작합니다.
- **업데이트 서명**: `latest.json`과 `.app.tar.gz`는 minisign 키로 서명합니다.
  공개 키는 `tauri.conf.json`의 `plugins.updater.pubkey`에 있습니다.

### 릴리스 & 자동 업데이트 배포

1. 저장소를 public GitHub에 만들고 `tauri.conf.json`의
   `plugins.updater.endpoints`에서 `OWNER`를 실제 owner로 바꿉니다.
2. 업데이트 서명 키를 준비합니다. 기본 경로는 `~/.tauri/aigm-updater.key`입니다.

   ```bash
   pnpm tauri signer generate -w ~/.tauri/aigm-updater.key
   # 생성된 .pub 내용을 tauri.conf.json의 plugins.updater.pubkey에 붙여넣기
   ```

3. GitHub Actions secrets에 `TAURI_SIGNING_PRIVATE_KEY`(키 파일 내용 또는 경로),
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`를 등록합니다.
4. `v0.1.1` 같은 태그를 푸시하면 `.github/workflows/release.yml`이 macOS arm64 앱을
   빌드하고 DMG, `.app.tar.gz`, `.sig`, `latest.json`을 Release에 올립니다.
5. `latest.json`은 `scripts/make-update-manifest.mjs`가 생성하며 `darwin-aarch64-app`과
   `darwin-aarch64` 키를 모두 포함합니다.

로컬에서 릴리스 아티팩트까지 만들려면:

```bash
AIGM_UPDATE_ENDPOINT="https://github.com/OWNER/aigm/releases/latest/download/latest.json" \
TAURI_SIGNING_PRIVATE_KEY="$HOME/.tauri/aigm-updater.key" \
pnpm tauri build --target aarch64-apple-darwin \
  --config '{"bundle":{"createUpdaterArtifacts":true}}'
```

> 업데이트 서명 개인 키와 비밀번호를 잃으면 기존 사용자에게 새 버전을 배포할 수 없습니다.
> 키는 저장소 밖에 백업하세요.

GitHub Actions에서 코드 서명/노타리제이션을 사용하려면 다음 secrets를 등록합니다.

- `APPLE_CERTIFICATE`: `.p12` 인증서의 base64 문자열
- `APPLE_CERTIFICATE_PASSWORD`: `.p12` 암호
- `APPLE_SIGNING_IDENTITY`: 예: `Developer ID Application: Name (TEAMID)` (선택)
- `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`: 노타리제이션 시에만

`APPLE_CERTIFICATE`가 없으면 워크플로는 ad-hoc 서명으로 빌드합니다. Apple Development
인증서만 있는 경우 서명은 되지만 노타리제이션은 지원되지 않으므로, 공개 베타에는
Developer ID Application 인증서를 사용하세요.

## Production Beta · Sprint 3 (진단 & 마이그레이션)

- **스키마 v2**: `meta.appVersion` 추가. v1 프로젝트는 파일을 열 때 자동으로 v2로
  마이그레이션되고(앱 버전은 `legacy`로 기록), 더 새로운 스키마는 열기를 거부합니다.
  마이그레이션은 `project.json`을 엄격 검증하기 **전에** 실행됩니다.
- **로컬 크래시 리포트**: Rust 패닉 훅이 위치·메시지·백트레이스를
  `logs/studio.log`에 기록합니다. 외부로 전송하지 않습니다.
- **UI 오류 수집**: `window.onerror`, `unhandledrejection`, React Error Boundary가
  같은 로컬 로그에 기록됩니다.
- **로그 로테이션**: `studio.log`가 2MB를 넘으면 `.1`~`.3`으로 순환합니다.
  사이드카 로그(`gen-sidecar.log`)도 2MB 단위로 순환합니다.
- **진단 번들**: 시스템 탭/Error Boundary에서 zip을 저장할 수 있습니다. 포함 항목은
  진단 요약, 스튜디오/사이드카 로그, 키가 제거된 `generation.json`뿐입니다.
  **API 키와 프로젝트 내용은 포함하지 않습니다.**
- **UI E2E**: Playwright로 웰컴 화면, 프로젝트 메뉴, 뷰 전환, 자동 저장·Undo를 검증합니다.
  macOS 웹뷰는 `tauri-driver`를 지원하지 않으므로, React UI는 브라우저 모드에서,
  네이티브 IPC/파일 동작은 Rust 단위·통합 테스트에서 검증합니다.

```bash
pnpm exec playwright install chromium   # 최초 1회
pnpm test:e2e
```

## Production Beta · Sprint 4 (공유 & 무결성)

- **프로젝트 아카이브**: 프로젝트 메뉴의 `프로젝트 내보내기 (zip)…`가 `.aigm.zip`을
  만듭니다. `project.json`, `entities/`, `flows/`, `assets/`만 포함하고 `.aigm.lock`,
  `backups/`, `.bak`, 임시 파일은 제외합니다.
- **프로젝트 가져오기**: 웰컴 화면의 `프로젝트 가져오기 (zip)`으로 아카이브를 열면
  앱 데이터 `projects/<slug>`에 안전하게 풀고 바로 엽니다. 실패하면 생성한 폴더를 지웁니다.
- **가져오기 방어**: 절대 경로/`..`/심볼릭 링크/역슬래시 항목을 거부하고, 항목 수
  20,000개·압축 해제 2GiB 상한을 적용합니다. `project.json`이 없으면 거부합니다.
- **에셋 무결성 검사**: 시스템 탭에서 `assets/manifest.json`의 `bytes`/`hash`를 실제
  파일과 대조합니다. 누락/크기 불일치/blake3 불일치를 자산별로 보고합니다.
- **TCG 카드 편집기**: 카드 정의를 프로젝트의 `card` 엔티티(`tcg.card` 컴포넌트)로
  저장합니다. 새 카드 생성, 이름·비용·공격·체력·설명 편집, 덱 추가/제거가 가능하고
  기본 카드를 수정하면 프로젝트 전용 덮어쓰기가 생깁니다. 변경은 새 게임부터 적용됩니다.

## Production Beta · Sprint 5 (템플릿 & 복원)

- **프로젝트 템플릿**: 웰컴 화면에서 `빈 비주얼 노벨`, `별빛 우체국 데모`,
  `TCG 스타터` 중 하나를 골라 새 프로젝트를 만듭니다.
- **프로젝트 복제**: 프로젝트 메뉴의 `프로젝트 복제…`가 현재 프로젝트(에셋 포함)를
  새 이름/새 id로 복사하고 바로 엽니다.
- **TCG 카드 아트**: 카드 정의에 `artAssetId`를 저장하고, 프로젝트 이미지 에셋을
  선택해 편집기·핸드·보드에 썸네일을 표시합니다. 아트가 없으면 기존 카드 UI로
  그대로 동작합니다.
- **TRPG 캠페인 편집**: `trpg.scene`/`trpg.npc` 엔티티로 장면과 NPC를 기록합니다.
  장면/NPC 추가·이름·설명 편집·삭제가 가능하고, `세션에 사용`으로 현재 세션 장면을
  바꿀 수 있습니다.
- **백업 복원**: 프로젝트 메뉴 `백업 복원…`에서 자동 저장이 만든 로컬 백업 목록을
  보고 복원합니다. 복원 전 현재 상태를 안전 백업으로 먼저 저장하고,
  `entities/`/`flows/`를 백업 시점으로 교체한 뒤 `project.json`을 마지막에 씁니다.

## Production Beta · Sprint 6 (시뮬레이션 & 접근성)

- **TCG 밸런스 시뮬레이션**: 그리디 AI끼리 100/200/500판을 결정론적으로 실행해
  플레이어/상대 승률, 무승부, 평균 턴, 시간 초과, 카드별 사용 횟수를 보여줍니다.
  같은 시드는 항상 같은 결과를 냅니다.
- **TRPG 세션 저장/불러오기**: 현재 캐릭터·장면·판정 기록·로그를 `trpg.session`
  엔티티로 저장하고 목록에서 복원합니다. 저장 데이터는 읽을 때 클램프/정규화합니다.
- **프로젝트 검색**: `⌘K`(또는 상단 검색 버튼)로 엔티티·플로우·에셋을 검색하고
  바로 선택합니다. ↑↓/Enter/Esc 키보드 탐색을 지원합니다.
- **테마/접근성**: 강조 색(민트/파랑/앰버), 화면 크기(100/110/125%),
  모션 줄이기를 제공하며 이 기기의 로컬 저장소에 저장됩니다. 시스템의
  `prefers-reduced-motion`을 기본값으로 사용하고, 키보드 포커스 링을 추가했습니다.

## Production Beta · Sprint 7 (가이드 & 확장)

- **TCG 카드 밸런스 가이드**: 공격+체력 합계를 비용 기반 기대값과 비교해
  `과함/적정/부족` 배지를 표시합니다. 텍스트 효과는 점수에 포함하지 않으며,
  공격/수비 치우침도 함께 경고합니다.
- **프로젝트 통계**: 엔티티 종류, 플로우/노드/엣지, 대사/단어/예상 플레이 시간,
  에셋 수/종류/용량, 카드·장면·NPC·세션 수를 시스템 탭에서 보여줍니다.
- **RPG 세션 저장/불러오기**: 전투 턴·플레이어·적·인벤토리·로그를 `rpg.session`
  엔티티로 저장하고 복원합니다. TRPG 세션은 이름 변경과 판정 횟수 표시를 추가했습니다.
- **확장 API**: `@aigm/extensions`에 코드 레벨 킷 레지스트리(엔티티 종류, 컴포넌트 키,
  capability)를 추가했습니다. 시스템 탭에서 등록된 확장을 확인할 수 있습니다.
  서드파티 코드의 런타임 로딩은 보안상 지원하지 않습니다.

## Production Beta · Sprint 8 (검색 & 일괄 작업)

- **노드/대사 검색**: 프로젝트 검색이 플로우 노드의 라벨·타입·대사·선택지·화자까지
  찾습니다. 대사/노드 결과를 선택하면 해당 플로우 노드가 선택됩니다.
- **TCG 카드 일괄 편집**: 카드 여러 장을 선택해 비용/공격/체력 ±1, 아트 일괄 지정,
  삭제/기본값 복원을 한 번에 적용합니다.
- **RPG 전투 밸런스**: HP 40% 이하에서 물약, MP가 충분하면 강타를 쓰는 그리디 AI로
  200판을 결정론적으로 시뮬레이션해 승률·평균 턴·평균 잔여 HP·스킬/아이템 사용을
  보여줍니다. `simulateRpgBattles`는 적/플레이어 스탯을 주입할 수 있습니다.
- **확장 매니페스트 검증**: `@aigm/extensions`에 `validateExtensionManifest`와
  `validateExtensionRegistry`를 추가하고, JSON Schema(`schema/extension.schema.json`)를
  제공합니다. 시스템 탭에 레지스트리 유효성(`4/4 valid`)이 표시됩니다.

## Production Beta · Sprint 9 (검색 & 데이터 작업)

- **검색 범위/최근 항목**: 프로젝트 검색에 `전체/엔티티/플로우/대사/노드/에셋`
  필터 칩과 최근 선택 항목(최대 8개, localStorage)을 추가했습니다.
- **덱 통계**: 덱 편집기에 카드 수/고유 수/평균 비용/평균 공격·체력, 마나 커브,
  정의가 없는 카드 id 경고를 표시합니다.
- **RPG 적 편집기**: `rpg.enemy` 엔티티로 커스텀 적(HP/공격/방어/XP)을 만들고
  바로 전투를 시작할 수 있습니다. 밸런스 시뮬레이션에서도 적을 선택할 수 있습니다.
- **확장 매니페스트 로더(검증 전용)**: 앱 데이터의 `extensions/*.json`을 읽어
  JSON/크기(256KB)/개수(100개)를 검사하고, 스튜디오의 검증기로 필드/패턴을 확인합니다.
  **코드는 실행하지 않습니다.**

## Production Beta · Sprint 10 (작업 흐름 마무리)

- **검색 하이라이트/정렬**: 검색어와 일치하는 부분을 `<mark>`로 강조하고
  `관련도/이름/종류` 정렬을 제공합니다. 관련도는 라벨 완전 일치/접두/포함/상세
  순으로 계산합니다.
- **덱 프리셋**: 현재 덱을 `tcg.deck` 엔티티로 저장하고 목록에서 적용/삭제합니다.
  유효 카드가 5장 미만인 프리셋은 적용을 거부합니다.
- **RPG 적 그룹/난이도**: 적에 `group`과 `tier(easy/normal/hard/boss)`를 지정하고
  배지로 표시합니다. 밸런스 시뮬레이션의 적 선택에도 그룹/난이도가 표시됩니다.
- **확장 매니페스트 가져오기**: `매니페스트 가져오기…`로 JSON 파일을 앱 데이터의
  `extensions/`로 복사합니다. 파일명 충돌 시 `-2`, `-3`을 붙이며, 가져온 뒤 자동
  검사합니다. 여전히 **코드는 실행하지 않습니다.**

## Production Beta · Sprint 11 (비교 & 관리)

- **덱 프리셋 비교**: 현재 덱 또는 저장된 프리셋 두 개를 A/B로 골라 카드별 수량 차이,
  총 장수, 평균 비용을 비교합니다.
- **적 그룹 일괄 시뮬레이션**: 저장된 모든 커스텀 적에 대해 100판씩 전투를 돌려
  그룹/난이도/승률/평균 턴을 표로 보여줍니다.
- **검색 결과 내보내기**: 현재 검색 결과를 Markdown/JSON/Text로 저장합니다.
  파일 확장자에 따라 형식이 결정되며 2MiB로 제한됩니다.
- **확장 매니페스트 관리**: 등록된 외부 매니페스트를 `교체`하거나 `삭제`할 수 있습니다.
  가져오기와 마찬가지로 JSON 검증만 수행하며 코드는 실행하지 않습니다.

## Production Beta · Sprint 12 (공유 & 이력)

- **덱 프리셋 공유**: `.deck.json`(format `aigm-deck-preset`, version 1)으로 내보내고
  가져옵니다. 가져온 프리셋은 유효 카드 5장 이상일 때 프로젝트 엔티티로 저장됩니다.
- **적 난이도 커브**: 적 그룹 일괄 시뮬레이션 결과를 `easy→normal→hard→boss`와
  파워 점수(공격/체력/방어 기반) 순으로 정렬한 막대로 표시합니다. 각 막대에
  승률과 power 점수가 함께 나옵니다.
- **검색 결과 클립보드 복사**: Markdown 표를 macOS 클립보드로 복사합니다.
  Tauri `clipboard-manager` 플러그인을 사용합니다.
- **확장 매니페스트 변경 이력**: 가져오기/교체/삭제 기록을
  `extensions/history.json`에 최대 50개 저장하고 시스템 탭에서 확인합니다.

## Production Beta · Sprint 13 (자동화 & 정리)

- **덱 프리셋 묶음**: `aigm-deck-presets` 형식으로 모든 프리셋을 한 파일에
  내보내고, 단일/묶음 파일을 모두 가져올 수 있습니다. 유효 카드 5장 미만 덱은
  가져오기에서 제외됩니다.
- **적 난이도 자동 제안**: 적별 `제안` 버튼이 40판 그리디 시뮬레이션을 돌려
  승률 80/50/20% 기준으로 `easy/normal/hard/boss`를 추천합니다.
- **클립보드 복사 형식**: 검색 결과를 Markdown/JSON/Text 중 선택해 복사합니다.
- **확장 이력 필터**: 가져오기/교체/삭제 이력을 action별로 필터링합니다.

## Production Beta · Sprint 14 (미리보기 & 내보내기)

- **덱 묶음 병합 미리보기**: 가져온 프리셋을 바로 저장하지 않고 이름/카드 수를
  확인한 뒤, 체크한 프리셋만 프로젝트에 추가합니다.
- **적 난이도 일괄 제안**: 모든 커스텀 적에 20판 시뮬레이션을 돌려 tier를 한 번에
  제안합니다. 실제 반영은 `tier 적용` 또는 `스탯 조정`으로 선택합니다.
- **클립보드 복사 템플릿**: Markdown 복사 시 `기본/간단/리포트` 템플릿을 선택합니다.
- **확장 이력 내보내기**: 매니페스트 변경 이력을 JSON 또는 Markdown 파일로 저장합니다.

## Production Beta · Sprint 15 (충돌 & 복원)

- **덱 묶음 충돌 해소**: 같은 이름의 프리셋을 가져올 때 `이름 바꾸기/덮어쓰기/건너뛰기`를
  프리셋별로 선택합니다. 이름 변경은 기존 이름과 겹치지 않게 `(2)`, `(3)`을 붙입니다.
- **난이도 추천 근거**: 적별 제안이 승률·승/패·평균 턴·평균 잔여 HP와 판단 기준을
  함께 반환하고, 목록에 `승률 · 평균 턴`을 표시합니다.
- **사용자 클립보드 템플릿**: `{{query}}`, `{{scope}}`, `{{count}}`, `{{list}}`,
  `{{table}}`, `{{date}}` 치환자를 지원하는 사용자 템플릿을 localStorage에 저장합니다.
- **확장 이력 복원**: 가져오기/교체/삭제 시 이전 파일 내용을 함께 기록해, 이력에서
  이전 상태로 복원할 수 있습니다. 복원 작업도 새 이력으로 기록됩니다.

## Production Beta · Sprint 16 (비교 & 자동 조정)

- **덱 충돌 일괄 처리**: 가져오기 미리보기에서 `모두 선택/해제`와
  `충돌 모두 이름 변경/덮어쓰기/건너뛰기`를 제공합니다.
- **스탯 조정 제안**: 적 난이도 제안이 tier를 바로 바꾸지 않고, `tier 적용` 또는
  `스탯 조정` 중 선택하게 합니다. 스탯 조정은 현재 tier와 추천 tier의 배율 차이로
  HP/공격/방어/XP를 스케일합니다.
- **클립보드 템플릿 공유**: 사용자 정의 템플릿을 `.md`/`.txt`로 내보내고 가져옵니다.
- **확장 이력 비교**: 이력 항목의 `이전`/`현재` 매니페스트 JSON을 나란히 비교합니다.

## Production Beta · Sprint 17 (규칙 & 라이브러리)

- **덱 충돌 규칙 저장**: 마지막으로 선택한 충돌 처리(`이름 변경/덮어쓰기/건너뛰기`)를
  localStorage에 저장해 다음 가져오기의 기본값으로 사용합니다.
- **난이도 목표 커브**: 적 tier별 목표 승률 구간(easy 80–100%, normal 50–80%,
  hard 20–50%, boss 0–20%)과 실제 시뮬레이션 승률을 비교해 `적정/너무 쉬움/너무
  어려움`을 표시합니다.
- **검색 템플릿 라이브러리**: 여러 사용자 템플릿을 이름과 함께 저장하고,
  라이브러리 전체를 JSON으로 가져오기/내보내기합니다. 기존 단일 템플릿은 자동
  마이그레이션됩니다.
- **이력 일괄 롤백**: 이력 항목을 여러 개 선택해 최신순으로 복원합니다.

## Production Beta · Sprint 18 (프로필 & 공유)

- **덱 충돌 규칙 프로필**: `이름 변경/덮어쓰기/건너뛰기` 조합을 이름으로 저장하고
  가져오기 미리보기에서 프로필을 전환합니다. 마지막 선택은 활성 프로필에 반영되며
  기존 단일 설정은 자동으로 기본 프로필로 마이그레이션됩니다.
- **난이도 커브 목표 편집**: RPG 적 편집의 `목표 구간`에서 easy/normal/hard/boss의
  목표 승률 범위를 프로젝트 설정(`settings.kits.rpg.difficultyTargets`)에 저장합니다.
  난이도 적합도와 난이도 제안이 편집한 구간을 사용하고, `기본값`으로 되돌릴 수 있습니다.
- **템플릿 공유 링크**: 검색 템플릿을 `aigm-template:v1:<base64url>` 링크로 복사하고
  링크를 붙여넣어 가져옵니다. 서버 없이 오프라인에서 동작하며, 단일 템플릿과
  라이브러리 모두 같은 형식을 사용합니다.
- **이력 시점 스냅샷**: 확장 매니페스트 전체를 이름과 함께 스냅샷으로 저장하고,
  스냅샷 시점으로 복원하거나 삭제합니다. 복원은 변경/추가/삭제된 파일을 모두
  되돌리고 각 변경을 이력에 `snapshot` 작업으로 기록합니다(최대 20개).
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 13 · kit-tcg 35 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 25 · rust 45 (+3 integration) · e2e 19

## Production Beta · Sprint 19 (컬렉션 & 세이브)

- **TCG 카드 세트/컬렉션**: 카드에 `set` 메타데이터를 추가하고 편집기에서 세트별
  컬렉션 칩·필터·일괄 지정을 제공합니다. 세트별 카드 수와 희귀도 분포를 요약합니다.
- **VN 플레이 세이브/로드**: 현재 노드·선택지·백로그·변수·배경을 `VnSave`로 저장하고
  `vn.load` 커맨드로 복원합니다. 스튜디오 프리뷰와 익스포트 플레이어 모두
  `localStorage`에 저장하며, 플레이어는 `S`/`L` 단축키도 지원합니다.
- **SFX 믹싱**: `settings.audio.sfx` 채널과 `VnAudio.playSfx`를 추가했습니다.
  라인 노드의 `sfxAssetId`를 프리뷰/플레이어에서 자동 재생하고, 익스포트 HTML에도
  SFX 에셋을 data URL로 포함합니다. VN 검사는 누락된 SFX 에셋을 경고합니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 16 · kit-tcg 36 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 25 · rust 45 (+3 integration) · e2e 21

## Production Beta · Sprint 20 (기록 & 자동화)

- **TCG 매치 히스토리**: 매치가 끝나면 승패·턴·양쪽 HP·모드·덱을 `tcg.match`
  엔티티로 자동 기록합니다. TCG 데모의 `매치 기록`에서 최근 경기 목록을 보고
  개별/전체 삭제할 수 있습니다.
- **VN 보이스 자동 진행**: 자동 모드에서 보이스가 있으면 재생이 끝난 뒤 다음
  라인으로 넘어갑니다. 보이스가 없거나 재생이 막히면 기존 1.8초 타이머로
  폴백합니다(안전 상한 10초). 스튜디오 프리뷰와 익스포트 플레이어 모두 적용됩니다.
- **SFX 생성/라이브러리**: Python mock `sfx` provider와 `/api/v1/generate/sfx`를
  추가했습니다. 라인 인스펙터에서 프리셋(`클릭/후우/차임/폭발/발소리`) 또는
  사용자 설명으로 SFX를 생성해 `sfxAssetId`에 연결합니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 16 · kit-tcg 37 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 26 · rust 46 (+3 integration) · e2e 22

## Production Beta · Sprint 21 (리플레이 & 연출)

- **TCG 매치 리플레이**: 매치 기록에 시드·양쪽 덱·AI 여부·외부 커맨드 로그를 함께
  저장합니다. `매치 기록`의 `리플레이`를 누르면 같은 시드/덱으로 커널을 재구성하고
  `다음` 버튼으로 한 커맨드씩 재생합니다. 리플레이 중에는 보드 조작이 비활성화됩니다.
- **VN 타자기/텍스트 속도**: `settings.kits.vn.textSpeed`(초당 글자 수, 0=즉시)를
  추가했습니다. PixiJS 스테이지가 대사를 타자기처럼 표시하며, 프리뷰 사이드 패널의
  `text speed` 슬라이더로 조절합니다. 익스포트 플레이어도 같은 설정을 사용합니다.
- **SFX 볼륨 ducking**: `settings.audio.duck`(기본 0.35)을 추가했습니다. 보이스나
  SFX가 재생되는 동안 BGM 볼륨을 자동으로 낮추고, 끝나면 복원합니다. 프리뷰의
  `duck` 슬라이더로 조절할 수 있습니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 16 · kit-tcg 37 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 26 · rust 46 (+3 integration) · e2e 23

## Production Beta · Sprint 22 (사이드보드 & 슬롯)

- **TCG 사이드보드**: `settings.kits.tcg.sideboard`(최대 15장)를 추가했습니다.
  덱 편집기에서 카드를 사이드보드에 추가/제거하고 `덱으로`/`SB` 버튼으로 교환합니다.
  덱+사이드보드 합계 4장 제한과 알 수 없는 카드를 검사하며, 덱 코드에도
  사이드보드가 포함됩니다.
- **VN 다중 세이브 슬롯**: 프로젝트별로 최대 20개의 이름 있는 세이브 슬롯을
  `localStorage`에 저장합니다. 스튜디오 프리뷰의 `세이브 슬롯` 패널에서 저장/불러오기/
  삭제가 가능하고, 기존 단일 세이브는 `이전 세이브` 슬롯으로 자동 마이그레이션됩니다.
  익스포트 플레이어도 슬롯 선택/저장/불러오기/삭제를 지원합니다.
- **SFX 실백엔드 어댑터**: `AIGM_SFX_URL`/`AIGM_SFX_MODEL`/`AIGM_SFX_API_KEY`
  (또는 `generation.json`의 `sfx` 섹션)로 HTTP `/audio/sfx` provider를 연결합니다.
  설정이 없으면 기존 mock SFX가 사용되며, `/api/v1/capabilities`가 `sfx.http`를
  보고합니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 18 · kit-tcg 38 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 28 · rust 46 (+3 integration) · e2e 24

## Production Beta · Sprint 23 (공유 & 프리셋)

- **TCG 매치 공유**: 매치 기록을 `aigm-tcg-match` JSON(`.match.json`)으로 내보내고
  가져옵니다. 리플레이 커맨드까지 포함되므로 다른 기기에서도 같은 매치를 재생할 수
  있습니다. 매치 기록의 `공유`/`매치 가져오기` 버튼을 사용합니다.
- **VN 세이브 가져오기/내보내기**: 세이브 슬롯을 `aigm-vn-save` JSON(`.save.json`)으로
  내보내고 가져옵니다. 가져온 세이브는 새 슬롯으로 추가되며, 스튜디오 프리뷰의
  `세이브 슬롯` 패널에서 슬롯별 `내보내기`와 `가져오기`를 제공합니다.
- **SFX 프리셋 확장**: UI/자연/전투/감정/이동 카테고리의 내장 프리셋 25종과
  사용자 프리셋 저장(`localStorage`, 최대 40개)을 추가했습니다. 라인 인스펙터에서
  카테고리 선택, 프리셋 저장, 사용자 초기화가 가능합니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 19 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 28 · rust 46 (+3 integration) · e2e 25

## Production Beta · Sprint 24 (온라인 & 동기화)

- **TCG 온라인 대전**: 생성 서비스의 HTTP 방 릴레이(`/api/v1/tcg/rooms`)를 통해
  두 클라이언트가 외부 커맨드만 교환합니다. 방 만들기/코드 참가, 닉네임, 호스트
  시작, 턴 소유권 검사, 상대 턴 핸드 표시를 지원합니다. 커널은 양쪽에서 동일한
  시드/덱으로 결정론적으로 실행됩니다.
- **VN 세이브 클라우드 동기화**: 생성 서비스의 `/api/v1/vn/saves` 저장소에 슬롯을
  업로드/다운로드합니다. 기본 경로는 `~/.aigm/vn-saves`이며 `AIGM_VN_SAVE_DIR`로
  공유 볼륨을 지정할 수 있습니다. 스튜디오 프리뷰의 `클라우드 업로드`/`클라우드
  가져오기` 버튼을 사용합니다.
- **SFX 프리셋 공유**: 사용자 SFX 프리셋을 `aigm-sfx-presets` JSON으로
  내보내기/가져오기합니다. 라인 인스펙터의 `내보내기`/`가져오기` 버튼을 사용합니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 19 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 32 · rust 46 (+3 integration) · e2e 26

## Production Beta · Sprint 25 (관전 & 충돌)

- **TCG 관전 모드**: 온라인 방에 `role: "spectator"`로 참가할 수 있습니다(방당 최대 8명).
  관전자는 시작 이벤트와 커맨드를 수신해 동일한 보드를 재생하며, 조작은 비활성화되고
  매치 기록도 남기지 않습니다.
- **VN 세이브 충돌 해소**: 파일 가져오기/클라우드 동기화 시 `이름 변경/덮어쓰기/건너뛰기`
  정책을 선택합니다. 정책은 localStorage에 저장되고, 결과에 추가/이름 변경/건너뜀
  개수를 표시합니다.
- **SFX 프리셋 편집**: 사용자 프리셋을 선택해 이름/프롬프트를 수정하거나 삭제할 수
  있습니다. `새 프리셋`으로 편집 상태를 초기화합니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 20 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 26

## Production Beta · Sprint 26 (채팅 & 백업)

- **TCG 관전 채팅**: 온라인 방의 플레이어/관전자가 채팅을 보낼 수 있습니다.
  서버는 `spectator` 발신을 허용하고, 클라이언트는 채팅 이벤트를 최근 50개까지
  로그로 표시합니다. 플레이어와 관전자 모두 같은 방 이벤트를 공유합니다.
- **VN 세이브 자동 백업**: 슬롯 삭제/덮어쓰기 전에 자동 백업을 만들고(최대 20개),
  `백업` 패널에서 복원/삭제합니다. 복원은 `복원 · <이름>` 슬롯으로 추가됩니다.
- **SFX 프리셋 카테고리 관리**: 사용자 프리셋에 임의의 카테고리를 지정하고,
  카테고리 필터가 사용자 카테고리까지 자동으로 확장됩니다. 내보내기/가져오기에도
  카테고리가 유지됩니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 21 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

## Production Beta · Sprint 27 (리액션 & 정리)

- **TCG 관전 리액션**: 온라인 방에서 👍/👏/😮/🔥/😂 리액션을 보낼 수 있습니다.
  리액션은 `reaction` 이벤트로 릴레이되고 최근 20개를 표시합니다.
- **VN 백업 내보내기**: 자동 백업을 `aigm-vn-save-backups` JSON으로 내보내고
  가져옵니다. 가져온 백업은 새 id로 추가되며 최대 20개까지 유지됩니다.
- **SFX 카테고리 정렬**: 카테고리를 내장 순서 + 사용자 카테고리 가나다순으로
  정렬하고, 프리셋을 `이름순/카테고리순`으로 정렬합니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 22 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

## Production Beta · Sprint 28 (애니메이션 & 정리)

- **TCG 리액션 애니메이션**: 리액션이 도착하면 보드 위에 이모지가 떠오르는
  애니메이션을 표시합니다(2.6초, 최근 10개). 온라인 패널의 리액션 로그와 함께
  동작합니다.
- **VN 백업 자동 정리**: 백업 생성/가져오기 시 중복(이름+저장 시각)을 제거하고
  30일이 지난 백업과 20개 초과분을 자동 정리합니다. 백업 패널의 `정리` 버튼으로
  즉시 실행할 수 있습니다.
- **SFX 카테고리 색상**: 내장 카테고리는 고정 색상, 사용자 카테고리는 이름 해시
  기반 색상을 사용합니다. 카테고리 칩과 프리셋 버튼 테두리에 색상이 반영됩니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 23 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

## Production Beta · Sprint 29 (사운드 & 통계)

- **TCG 리액션 사운드**: 리액션 이모지별 짧은 WebAudio 블립을 재생합니다.
  온라인 패널의 `리액션 사운드` 토글로 켜고 끌 수 있으며 설정은 localStorage에
  저장됩니다.
- **VN 백업 통계**: 백업 개수, 대략적인 크기(KB), 최근/가장 오래된 백업 시각을
  백업 패널에 표시합니다.
- **SFX 카테고리 아이콘**: 내장 카테고리는 고정 이모지, 사용자 카테고리는 해시
  기반 이모지를 사용합니다. 카테고리 칩과 프리셋 버튼에 아이콘이 표시됩니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 24 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

## Production Beta · Sprint 30 (볼륨 & 편집)

- **TCG 리액션 볼륨**: 리액션 사운드의 볼륨을 0~100% 슬라이더로 조절하고
  localStorage에 저장합니다. 사운드가 꺼져 있으면 슬라이더도 비활성화됩니다.
- **VN 백업 이름 변경**: 자동 백업 목록에서 `이름 변경`으로 인라인 편집합니다.
  빈 이름은 거부하며, 이름을 바꿔도 저장 데이터와 시각은 유지됩니다.
- **SFX 카테고리 아이콘 선택**: 카테고리별 아이콘을 선택하거나 기본값으로 되돌릴 수
  있으며, 선택은 localStorage에 저장되어 카테고리 칩과 프리셋 버튼에 반영됩니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 25 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

## Production Beta · Sprint 31 (리액션 세트 & 검색)

- **TCG 리액션 이모지 세트**: 온라인 패널에서 `기본/응원/웃음/전투` 세트를 선택하고
  localStorage에 저장합니다. 선택한 이모지는 리액션 버튼과 플로팅 애니메이션에
  반영되고, WebAudio 블립은 이모지별 주파수를 사용하며 알 수 없는 이모지는 기본
  주파수로 폴백합니다.
- **VN 백업 검색**: 백업 목록을 이름 부분 검색과 기간(`전체/7일/30일/90일`)으로
  필터링하고, 통계(개수/크기/최근·오래된 시각)를 필터 결과 기준으로 표시합니다.
  `필터 초기화`로 전체 목록으로 되돌립니다.
- **SFX 프리셋 태그**: 사용자 프리셋에 쉼표로 구분된 태그(최대 8개, 각 20자)를
  저장하고 태그 칩으로 필터링합니다. 태그는 `aigm-sfx-presets` 내보내기/가져오기에도
  포함됩니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 26 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

## Production Beta · Sprint 32 (사용자 정의 & 범위)

- **TCG 사용자 리액션 세트**: 이름과 이모지(최대 5개)로 사용자 리액션 세트를 만들어
  localStorage에 저장하고 선택/삭제합니다. 최대 10개까지 보관하며 중복 이모지를
  정리합니다.
- **VN 백업 날짜 범위 직접 선택**: 백업 시작일/종료일(`type="date"`)을 지정해
  생성 시각 기준으로 필터링합니다. 기간 프리셋, 이름 검색과 함께 적용되며
  `필터 초기화`로 모두 해제합니다.
- **SFX 태그 일괄 편집**: 사용자 프리셋을 여러 개 선택해 태그를 한 번에
  추가/제거/비울 수 있습니다. 변경 결과는 태그 칩과 공유 문서에 즉시 반영됩니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 26 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

## Production Beta · Sprint 33 (편집 & 안내)

- **TCG 사용자 세트 편집**: 선택한 사용자 리액션 세트의 이름/이모지를 입력란에 불러와
  수정합니다. 수정 후에도 선택 상태와 `localStorage` 저장이 유지됩니다.
- **VN 백업 날짜 오류 안내**: 시작일이 종료일보다 늦으면 필터 영역에 오류 메시지를
  표시합니다.
- **SFX 태그 자동완성**: 프리셋 태그/일괄 태그 입력에 추천 태그(`전투/자연/UI/감정/
  이동/보스/공용`)와 기존 사용자 태그를 `datalist` 자동완성으로 제공합니다.
- 테스트: engine 13 · schema 7 · project 43 · kit-vn 26 · kit-tcg 39 · kit-trpg 11 ·
  kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

## TCG 완성 (Production Beta)

TCG 킷을 카드 정의부터 매치·밸런스 도구까지 마무리했습니다.

### 카드 모델
- **유닛/주문** 구분, 비용/공격/체력, 텍스트, 아트 에셋
- **키워드**: `도발(taunt)` — 상대는 도발 유닛을 먼저 공격해야 함,
  `돌진(rush)` — 소환된 턴에 바로 공격 가능
- **주문 효과**: 적 영웅 피해 / 아군 영웅 회복 / 드로우 (비대상형)
- **희귀도/진영** 메타데이터, 카드별 아트 연결

### 덱 규칙 / 공유
- 덱 10–30장, 카드당 최대 4장, 알 수 없는 카드 검사
- 주문 비중 경고, 덱 합법 상태 표시, 비합법 덱은 새 게임 시작 불가
- `AIGM1.` 접두사의 UTF-8 base64url **덱 코드**로 복사/적용
- 덱 프리셋, 프리셋 비교, 묶음 가져오기/내보내기, 이름 충돌 처리 규칙 저장

### 편집 / 분석
- 카드 편집기: 검색/종류 필터/정렬, 복제, 메타데이터·키워드·주문 효과 편집
- 다중 선택 일괄 편집: 비용/공격/체력 ±, 아트 일괄 지정, 삭제/기본값 복원
- 덱 통계: 마나 커브, 평균 비용/스탯, 누락 카드
- 밸런스 가이드: 스탯 기대값 대비 `과함/적정/부족`, 주문은 별도 표시
- AI vs AI 시뮬레이션: 승률/평균 턴/카드 사용률

### 매치
- 그리디 AI, 도발 우선 타겟팅, 돌진 즉시 공격, 주문 즉시 해결
- 핸드/보드에 키워드·주문 효과·아트 표시

### 한계
- 주문은 대상 지정 없이 영웅 피해/회복/드로우만 지원합니다.
- 온라인 대전은 같은 생성 서비스(HTTP relay)에 연결된 두 플레이어와 관전자를
  전제로 하며, 채팅/리액션 애니메이션/사운드는 지원하지만 매치 리플레이 영상
  내보내기는 아직 없습니다.

## 비주얼 노벨 완성 (Production Beta)

### 스토리 편집
- `line / choice / bg / set / jump` 노드 팔레트, 엔트리·라벨·화자·대사·배경·보이스 편집
- **VN 검사**: 엔트리 누락/잘못된 엔트리, 중복/끊긴 엣지, 없는 화자·배경·보이스·스프라이트,
  분기 없는 선택지, end/line 누락, 도달 불가 노드
- 검사 결과 클릭 시 해당 노드로 이동

### 플레이
- 스튜디오 프리뷰: 다음/선택지, **자동 모드(1.8초)**, **백로그(화자/대사)**, 오디오
- 익스포트 플레이어: 자동(A)/기록(B) 버튼과 단축키, 백로그 패널
- 백로그는 VN 상태에 최대 256개 저장되고 뷰에 노출됩니다.

### CSP / PixiJS
- PixiJS v8은 기본적으로 eval 기반 동기화를 사용하지만, `pixi.js/unsafe-eval`의
  eval-free 폴리필을 import해 **`script-src 'self'` 프로덕션 CSP에서도** 프리뷰가
  동작합니다. Playwright의 production CSP 테스트로 검증합니다.

### 한계
- 세이브 슬롯은 최대 20개, 자동 백업은 최대 20개(30일 보관)입니다. 백업은 JSON으로
  내보내기/가져오기할 수 있고, 백업 패널에 개수/크기/최근·오래된 시각 통계를
  표시합니다. 클라우드 동기화는 생성 서비스의 `/api/v1/vn/saves` 저장소를
  사용합니다(공유 배포 시 `AIGM_VN_SAVE_DIR` 지정). 충돌은 이름 변경/덮어쓰기/
  건너뛰기로 해소합니다.
- 텍스트 속도는 프로젝트 설정으로 저장되며, 라인별 속도 오버라이드는 없습니다.

## AI 서비스 사용자 지정 (S10)

시스템 탭의 **생성 서비스 설정**에서 다음을 바꿀 수 있습니다.

- Base URL (기본 `http://127.0.0.1:8787`)
- 앱 시작 시 번들 Python 사이드카 자동 실행 여부
- LLM: `auto` / OpenAI-compatible / mock, URL·모델·API 키
- 이미지: `auto` / ComfyUI / mock, ComfyUI URL·워크플로우 파일
- TTS: `auto` / OpenAI-compatible / mock, URL·모델·보이스·API 키

설정은 `~/Library/Application Support/dev.aigm.studio/generation.json`에 저장되고,
Python 사이드카가 `AIGM_CONFIG_PATH`로 읽습니다. **API 키는 이 파일에 저장되지 않고**
macOS 키체인에만 보관됩니다. `auto`는 기존 환경변수 동작을 유지하고, `mock`은 실제 백엔드
설정이 있어도 mock을 강제합니다.

- Base URL/프로바이더/키 변경 시 번들 사이드카를 자동으로 재시작해 즉시 반영합니다.
- 자동 시작 설정은 다음 앱 실행부터 반영됩니다.
- Base URL이 원격 호스트이면 로컬 사이드카를 시작하지 않습니다.
- 설정 UI의 **연결 테스트**가 `/health`와 `/api/v1/capabilities`를 확인합니다.

## 패키징 (S9)

```bash
pnpm build:app
# apps/desktop/src-tauri/target/release/bundle/macos/AI Game Maker.app

# 빠른 확인용 (릴리스 최적화 생략)
pnpm build:app:debug
```

`build:app`은 `tools/rust-objcopy`를 PATH 앞에 두어, Homebrew Rust의 깨진
`rust-objcopy` 심볼릭 링크 문제를 우회합니다. LLVM이 필요합니다(`brew install llvm`).

- `build:app`은 키체인의 서명 identity를 자동 선택합니다
  (`Developer ID Application` 우선, 없으면 `Apple Development`). 없으면 ad-hoc(`-`)으로
  빌드하고 경고를 출력합니다.
- `pnpm signing:check`로 현재 사용 가능한 identity를 확인할 수 있습니다.
- 패키징 앱은 시작 시 번들된 Python 사이드카를 자동 실행합니다.

### 코드 서명 / 노타리제이션

| 인증서 | 용도 | 공개 배포 |
| --- | --- | --- |
| Apple Development | 개발/내부 테스트, 등록된 장비 | 부적합 |
| Developer ID Application | 팀 외부 배포 | 필요 |
| Developer ID + notarization | Gatekeeper 경고 없는 공개 베타 | 권장 |

- Xcode > Settings > Accounts > Manage Certificates에서 인증서를 생성/다운로드합니다.
- Apple Development 인증서가 있으면 `pnpm build:app`이 자동으로 서명합니다. 서명
  identity가 안정적이면 macOS 키체인 API 키 접근 프롬프트도 반복되지 않습니다.
- 공개 배포용 노타리제이션은 **Developer ID Application** 인증서와
  `APPLE_ID`/`APPLE_PASSWORD`(앱 전용 암호)/`APPLE_TEAM_ID`가 필요합니다.
- Personal Team의 Apple Development 인증서는 로컬/내부 서명에는 사용할 수 있지만
  노타리제이션과 공개 배포에는 사용할 수 없습니다.
- Apple Development로 서명한 앱은 `codesign --verify --deep --strict`를 통과하지만
  `spctl -a`에서는 rejected로 표시됩니다(노타리제이션 없음). 로컬/내부 실행에는
  문제가 없습니다.

### Python 사이드카

```bash
pnpm build:sidecar
# 결과: apps/desktop/src-tauri/binaries/aigm-gen-<triple>

# 실행 (앱과 별도 프로세스)
./apps/desktop/src-tauri/binaries/aigm-gen-aarch64-apple-darwin
```

사이드카는 `127.0.0.1:8787`에서 `/health`와 생성 API를 제공하며, 패키징 앱이 시작될 때
자동으로 실행됩니다. 앱이 실행한 사이드카는 `AIGM_GEN_TOKEN`으로 보호되며, 토큰이 없는
`pnpm gen:dev` 서비스는 그대로 재사용합니다. 수동 실행도 가능합니다.

## 실행

```bash
pnpm install
uv sync --project services/gen
pnpm dev
```

- Python 생성 서비스: `http://127.0.0.1:8787` (`/health`, `/api/v1/capabilities`)
- Tauri 앱 → Vite `http://localhost:5173`
- S1 하네스가 부팅 시 데모 프로젝트를 저장/로드하고 커널 리플레이를 검증
  - Tauri: `~/Library/Application Support/dev.aigm.studio/projects/demo`
  - 브라우저: 메모리 파일시스템으로 폴백
- 앱을 열면 **스토리** 탭에서 대사 테이블을 편집하고, **프리뷰** 탭에서 “프리뷰 반영”으로
  플레이할 수 있습니다.
- 인스펙터의 **GENERATE**는 Python 서비스가 필요합니다. `pnpm dev`가 함께 실행하며,
  결과물은 프로젝트 `assets/generated/`에 저장됩니다.

## 스크립트

| 명령 | 설명 |
| --- | --- |
| `pnpm dev` | 생성 서비스 + 데스크탑 앱 |
| `pnpm gen:dev` | Python 생성 서비스만 |
| `pnpm app:dev` | Tauri 앱만 |
| `pnpm build` | 워크스페이스 전체 빌드 (플레이어 템플릿 포함) |
| `pnpm build:player` | 익스포트용 단일 HTML 플레이어 빌드 |
| `pnpm check` | TS 타입체크 + `cargo check` + ruff + ESLint |
| `pnpm lint` / `pnpm format` | ESLint / Prettier |
| `pnpm format:check` | 포맷 검사 (CI) |
| `pnpm test` | 엔진/프로젝트 vitest + pytest + cargo test |
| `pnpm test:py` / `pnpm test:rust` | 개별 테스트 |
| `pnpm test:integration` | Rust→Python 통합 테스트 (Python 서비스 필요) |
| `pnpm test:e2e` | Playwright 브라우저 UI 스모크 테스트 |
| `pnpm tauri <cmd>` | Tauri CLI |

## 완료 기준

S1:

- [x] Zod 프로젝트 모델: meta/settings/entities/flows/assets
- [x] 마이그레이션 레지스트리 + 미래 버전 거부
- [x] 디렉터리 직렬화/역직렬화 + 정규화 + 중복 id 검증
- [x] Rust 원자적 쓰기/읽기, `.bak` 백업, 경로 검증
- [x] 결정론적 커널: seeded RNG, external/system 커맨드 로그, 스냅샷
- [x] 리플레이 해시 검증 + 중간 스냅샷 재개

S2:

- [x] `kit-vn` 노드 실행(line/choice/end/bg/set/jump) + 뷰 모델
- [x] 선택지 분기와 `vars` 기록, 잘못된 선택 거부
- [x] 결정론적 선택 경로 리플레이
- [x] PixiJS StageView: 배경/캐릭터/대화/선택지/엔딩
- [x] 스테이지 클릭·Space·숫자키 + 접근 가능한 DOM 선택지 버튼

S3:

- [x] 프로젝트 트리: 엔티티·플로우·에셋 + 생성 버튼
- [x] 대사 테이블 인라인 편집, 라인 삽입, 노드 삭제·재연결
- [x] 인스펙터: VN 컴포넌트, 노드 타입별 필드, 에셋 provenance
- [x] Undo/Redo(병합 포함) + `⌘S` 저장, dirty 표시
- [x] 편집 내용을 프리뷰에 반영하는 명시적 재시작
- [x] 테스트: kernel 13 · project 18 · kit-vn 8

S4:

- [x] Python 결정론적 mock provider (PNG/WAV) + 3개 생성 엔드포인트
- [x] Rust SQLite 잡 큐: 상태/진행률/취소, 프롬프트 캐시
- [x] blake3 에셋 저장 + 매니페스트 provenance
- [x] 스튜디오 생성 UI: 이미지·보이스, 진행률, 썸네일, 잡 목록
- [x] E2E 검증: Tauri 웹뷰 → Rust 큐 → Python → PNG/WAV + 캐시 히트
- [x] 테스트: python 9 · rust 9 (+2 integration)

S5:

- [x] `ScriptPatch` 스키마 (Python/Zod) + 노드·엣지·entry 검증
- [x] mock/LLM 시나리오 provider, 502 오류 처리
- [x] Rust `script` 잡 + 통합 테스트
- [x] AI 스토리 탭: 프롬프트, Diff 미리보기, 적용 + Undo
- [x] ComfyUI/TTS 어댑터 + capability 보고 + mock transport 테스트
- [x] E2E 검증: Tauri 웹뷰에서 image/voice/script 잡 모두 succeeded
- [x] 테스트: python 19 · schema 7 · project 24 · rust 9 (+3 integration)

S6:

- [x] `kit-tcg` 규칙(턴/마나/소환/공격/승리) + 뷰 모델 + 테스트 8개
- [x] **TCG 데모** 탭: 보드, 핸드, 공격 대상 선택, 로그
- [x] 단일 HTML 플레이어 빌드 + 인라인 스크립트/스타일
- [x] Rust `export_project`/`open_export` (원자적 쓰기, 경로 검증)
- [x] E2E: 익스포트 HTML을 브라우저에서 열어 VN 플레이 확인
- [x] 테스트: engine 13 · schema 7 · project 24 · kit-vn 8 · kit-tcg 8 · python 19 · rust 12 (+3 integration)

S7:

- [x] `kit-trpg`: d20 판정/크리티컬, 시트, HP/XP/인벤토리/장면 + 테스트 6개
- [x] `kit-rpg`: 턴 전투, 스킬/아이템, XP/레벨, 승리/패배 + 테스트 7개
- [x] **킷 데모** 탭(TCG/TRPG/RPG) 그룹화
- [x] 생성 이미지 프리뷰 로딩 (배경/캐릭터)
- [x] 익스포트 HTML에 이미지 data URL 임베드
- [x] E2E: 생성 이미지가 포함된 익스포트를 오프라인에서 재생
- [x] 테스트: engine 13 · schema 7 · project 24 · kit-vn 9 · kit-tcg 8 · kit-trpg 6 · kit-rpg 7 · python 19 · rust 12 (+3 integration)

S8:

- [x] 라인별 보이스 생성 → `voiceAssetId` + 매니페스트 기록
- [x] 프리뷰/익스포트에서 보이스 자동 재생 (에셋 변경 시)
- [x] 익스포트 HTML에 WAV data URL 임베드
- [x] `project_asset_preview`가 오디오 MIME 반환
- [x] TCG 그리디 AI 상대 + `AI 상대` 토글 + 테스트
- [x] E2E: 이미지+보이스가 포함된 익스포트를 오프라인 재생
- [x] 테스트: engine 13 · schema 7 · project 24 · kit-vn 10 · kit-tcg 9 · kit-trpg 6 · kit-rpg 7 · python 19 · rust 13 (+3 integration)

S9:

- [x] TCG 덱을 프로젝트 설정에 저장 + 덱 편집 UI + AI 상대 공유
- [x] `settings.audio`와 `VnAudio` 믹서 (BGM 루프/보이스/볼륨)
- [x] 장면 BGM 에셋 선택 + BGM 생성 버튼
- [x] 프리뷰 볼륨 슬라이더 + 익스포트 반영
- [x] macOS `.app` 번들 빌드
- [x] 테스트: engine 13 · schema 7 · project 24 · kit-vn 10 · kit-tcg 11 · kit-trpg 6 · kit-rpg 7 · python 19 · rust 13 (+3 integration)

S10:

- [x] 앱 레벨 생성 서비스 설정 (Base URL, 자동 시작, provider, 키)
- [x] Python 런타임 설정 파일 + provider 선택 (auto/mock/comfyui/openai/llm)
- [x] 시스템 탭 설정 UI + 연결 테스트 (health/capabilities)
- [x] 사이드카에 설정 경로/포트 전달, 외부 URL이면 로컬 사이드카 생략
- [x] 테스트: engine 13 · schema 7 · project 24 · kit-vn 10 · kit-tcg 11 · kit-trpg 6 · kit-rpg 7 · python 23 · rust 17 (+3 integration)

Production Beta Sprint 1:

- [x] git 기준선 + CI(TS/vitest/pytest/cargo/clippy/format)
- [x] 웰컴 화면, 새 프로젝트/폴더 열기, 최근 프로젝트/마지막 복원
- [x] 단일 인스턴스 + `.aigm.lock` 프로젝트 잠금
- [x] 자동 저장, 닫기 전 저장, Error Boundary
- [x] `.bak` + 10분 간격 백업 10개 로테이션
- [x] 프로젝트 메뉴(열기/다른 이름 저장/닫기)
- [x] 테스트: engine 13 · schema 7 · project 25 · kit-vn 10 · kit-tcg 11 · kit-trpg 6 · kit-rpg 7 · python 23 · rust 22 (+3 integration)

Production Beta Sprint 2:

- [x] 개발/프로덕션 CSP 분리 및 `'self'` 기반으로 축소
- [x] API 키를 macOS 키체인으로 이전, 평문 마이그레이션
- [x] 단일 인스턴스 사이드카 토큰(`AIGM_GEN_TOKEN`) + Rust 인증 헤더
- [x] 설정 변경 시 사이드카 자동 재시작
- [x] Tauri updater + GitHub Releases 릴리스 워크플로 + `latest.json` 생성
- [x] 업데이트 확인/설치 UI와 자동 확인
- [x] 테스트: engine 13 · schema 7 · project 25 · kit-vn 10 · kit-tcg 11 · kit-trpg 6 · kit-rpg 7 · python 25 · rust 23 (+3 integration)

Production Beta Sprint 3:

- [x] 프로젝트 스키마 v2 + v1 자동 마이그레이션 + 미래 버전 거부
- [x] `meta.appVersion` 기록 (Tauri `getVersion`)
- [x] Rust 패닉 훅/로그 로테이션 + UI 오류 로컬 수집
- [x] 진단 번들 zip 저장 (키/프로젝트 내용 제외)
- [x] Playwright UI E2E 4개 + CI e2e job
- [x] 테스트: engine 13 · schema 7 · project 28 · kit-vn 10 · kit-tcg 11 · kit-trpg 6 · kit-rpg 7 · python 25 · rust 25 (+3 integration) · e2e 4

Production Beta Sprint 4:

- [x] `.aigm.zip` 프로젝트 내보내기/가져오기 (경로/크기/심볼릭 링크 방어)
- [x] 가져오기 실패 시 생성 폴더 정리 + 최근 목록 연동
- [x] 에셋 무결성 검사 (크기 + blake3) 및 시스템 탭 리포트
- [x] TCG 카드 엔티티/컴포넌트 + 카드 편집기 + 커스텀 덱
- [x] 테스트: engine 13 · schema 7 · project 28 · kit-vn 10 · kit-tcg 15 · kit-trpg 6 · kit-rpg 7 · python 25 · rust 32 (+3 integration) · e2e 5

Production Beta Sprint 5:

- [x] 프로젝트 템플릿 3종 + 웰컴 선택 UI
- [x] 프로젝트 복제 (에셋 포함, 새 id/이름)
- [x] TCG 카드 아트 에셋 연결 + 편집기/핸드/보드 썸네일
- [x] TRPG 캠페인 장면/NPC 엔티티 편집 + 세션 장면 적용
- [x] 백업 목록/복원 UI + 복원 전 안전 백업 + 엔티티/플로우 교체
- [x] 테스트: engine 13 · schema 7 · project 34 · kit-vn 10 · kit-tcg 15 · kit-trpg 8 · kit-rpg 7 · python 25 · rust 34 (+3 integration) · e2e 6

Production Beta Sprint 6:

- [x] TCG AI vs AI 결정론적 밸런스 시뮬레이션 + 카드 사용률/평균 턴 리포트
- [x] TRPG 세션 스냅샷 저장/불러오기 + 안전한 정규화
- [x] ⌘K 프로젝트 검색 (엔티티/플로우/에셋, 키보드 탐색)
- [x] 강조 색/화면 크기/모션 줄이기 + 포커스 링 (로컬 저장)
- [x] 테스트: engine 13 · schema 7 · project 34 · kit-vn 10 · kit-tcg 17 · kit-trpg 11 · kit-rpg 7 · python 25 · rust 34 (+3 integration) · e2e 10

Production Beta Sprint 7:

- [x] TCG 카드 밸런스 가이드 (과함/적정/부족, 텍스트 효과 제외)
- [x] 프로젝트 통계 카드 (엔티티/플로우/단어/에셋/킷)
- [x] RPG 세션 저장/불러오기 + TRPG 세션 이름 변경/판정 횟수
- [x] `@aigm/extensions` 코드 레벨 킷 레지스트리 + 시스템 탭 목록
- [x] 테스트: engine 13 · schema 7 · project 36 · kit-vn 10 · kit-tcg 20 · kit-trpg 11 · kit-rpg 10 · extensions 3 · python 25 · rust 34 (+3 integration) · e2e 11

Production Beta Sprint 8:

- [x] 노드/대사/선택지/화자 검색 + 노드 선택 연동
- [x] TCG 카드 다중 선택 일괄 편집 (스탯/아트/삭제)
- [x] RPG 전투 결정론 시뮬레이션 + 밸런스 리포트
- [x] 확장 매니페스트 검증기 + JSON Schema + 레지스트리 유효성 표시
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 20 · kit-trpg 11 · kit-rpg 12 · extensions 6 · python 25 · rust 34 (+3 integration) · e2e 13

Production Beta Sprint 9:

- [x] 검색 범위 필터 + 최근 항목(localStorage, 최대 8개)
- [x] 덱 통계(마나 커브/평균 비용/총 스탯/누락 id)
- [x] RPG 커스텀 적 편집기 + 적 선택 전투/시뮬레이션
- [x] 외부 확장 매니페스트 스캔/검증 (검증 전용, 코드 실행 없음)
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 22 · kit-trpg 11 · kit-rpg 14 · extensions 6 · python 25 · rust 36 (+3 integration) · e2e 15

Production Beta Sprint 10:

- [x] 검색 결과 하이라이트 + 관련도/이름/종류 정렬
- [x] 덱 프리셋 저장/적용/삭제 (`tcg.deck` 엔티티)
- [x] RPG 적 그룹/난이도 + 시뮬레이션 적 선택 표시
- [x] 확장 매니페스트 파일 가져오기 UI (검증 전용, 코드 실행 없음)
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 24 · kit-trpg 11 · kit-rpg 16 · extensions 6 · python 25 · rust 38 (+3 integration) · e2e 15

Production Beta Sprint 11:

- [x] 덱 프리셋 A/B 비교 (카드별 수량/총계/평균 비용)
- [x] RPG 커스텀 적 전체 일괄 시뮬레이션 (그룹/난이도/승률)
- [x] 검색 결과 Markdown/JSON/Text 내보내기
- [x] 외부 확장 매니페스트 교체/삭제
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 25 · kit-trpg 11 · kit-rpg 17 · extensions 6 · python 25 · rust 39 (+3 integration) · e2e 15

Production Beta Sprint 12:

- [x] 덱 프리셋 `.deck.json` 내보내기/가져오기 + 형식 검증
- [x] RPG 적 난이도 커브 (tier/파워 정렬, 승률 막대)
- [x] 검색 결과 Markdown 클립보드 복사 (clipboard-manager)
- [x] 외부 매니페스트 가져오기/교체/삭제 이력 (최대 50개)
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 27 · kit-trpg 11 · kit-rpg 19 · extensions 6 · python 25 · rust 41 (+3 integration) · e2e 15

Production Beta Sprint 13:

- [x] 덱 프리셋 묶음 내보내기/가져오기 (단일·묶음 모두 지원)
- [x] 적 난이도 자동 제안 (40판 시뮬레이션 기반)
- [x] 클립보드 복사 형식 선택 (Markdown/JSON/Text)
- [x] 확장 매니페스트 이력 필터
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 29 · kit-trpg 11 · kit-rpg 20 · extensions 6 · python 25 · rust 41 (+3 integration) · e2e 15

Production Beta Sprint 14:

- [x] 덱 묶음 가져오기 미리보기 + 선택 병합
- [x] 적 난이도 전체 일괄 제안
- [x] 클립보드 Markdown 템플릿 (기본/간단/리포트)
- [x] 확장 매니페스트 이력 JSON/Markdown 내보내기
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 29 · kit-trpg 11 · kit-rpg 20 · extensions 6 · python 25 · rust 41 (+3 integration) · e2e 15

Production Beta Sprint 15:

- [x] 덱 묶음 이름 충돌 처리 (이름 변경/덮어쓰기/건너뛰기)
- [x] 적 난이도 추천 근거(승률/승패/평균 턴) 표시
- [x] 사용자 클립보드 템플릿 (치환자 + localStorage)
- [x] 확장 매니페스트 이력 이전 상태 복원
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 35 · kit-trpg 11 · kit-rpg 20 · extensions 6 · python 25 · rust 42 (+3 integration) · e2e 15

Production Beta Sprint 16:

- [x] 덱 묶음 충돌 일괄 처리 (모두 선택/이름 변경/덮어쓰기/건너뛰기)
- [x] 난이도 제안 후 `tier 적용` 또는 `스탯 조정` 선택
- [x] 클립보드 템플릿 파일 가져오기/내보내기
- [x] 확장 매니페스트 이력 이전/현재 비교 다이얼로그
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 35 · kit-trpg 11 · kit-rpg 21 · extensions 6 · python 25 · rust 43 (+3 integration) · e2e 15

Production Beta Sprint 17:

- [x] 덱 충돌 기본 처리 규칙 저장 (localStorage)
- [x] 적 난이도 목표 승률 구간 대비 적정/쉬움/어려움 표시
- [x] 검색 템플릿 라이브러리 (다중 템플릿 + JSON 가져오기/내보내기)
- [x] 확장 매니페스트 이력 다중 선택 롤백
- [x] 테스트: engine 13 · schema 7 · project 39 · kit-vn 10 · kit-tcg 35 · kit-trpg 11 · kit-rpg 22 · extensions 6 · python 25 · rust 43 (+3 integration) · e2e 15

Production Beta Sprint 18:

- [x] 덱 충돌 규칙 프로필 (이름 저장/전환/삭제, 기존 설정 마이그레이션)
- [x] 난이도 커브 목표 구간 편집 + 적합도/제안 연동
- [x] 검색 템플릿 공유 링크 (`aigm-template:v1:`, 오프라인)
- [x] 확장 매니페스트 전체 스냅샷 저장/복원/삭제
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 13 · kit-tcg 35 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 25 · rust 45 (+3 integration) · e2e 19

Production Beta Sprint 19:

- [x] TCG 카드 세트/컬렉션 (세트 필터·컬렉션 요약·일괄 지정)
- [x] VN 플레이 세이브/로드 (`VnSave`, `vn.load`, 스튜디오/플레이어)
- [x] SFX 채널 믹싱 + 라인별 SFX 재생 + 익스포트 임베드
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 16 · kit-tcg 36 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 25 · rust 45 (+3 integration) · e2e 21

Production Beta Sprint 20:

- [x] TCG 매치 히스토리 (`tcg.match` 자동 기록 + 목록/삭제)
- [x] VN 보이스 자동 진행 (보이스 종료 시 다음 라인, 폴백 타이머)
- [x] SFX 생성 provider/엔드포인트 + 라인 인스펙터 프리셋 라이브러리
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 16 · kit-tcg 37 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 26 · rust 46 (+3 integration) · e2e 22

Production Beta Sprint 21:

- [x] TCG 매치 리플레이 (시드/덱/커맨드 로그 저장 + 단계별 재생)
- [x] VN 타자기/텍스트 속도 (`settings.kits.vn.textSpeed`, 프리뷰/플레이어)
- [x] SFX/BGM ducking (`settings.audio.duck`, 보이스·SFX 재생 중 BGM 감쇠)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 16 · kit-tcg 37 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 26 · rust 46 (+3 integration) · e2e 23

Production Beta Sprint 22:

- [x] TCG 사이드보드 (최대 15장, 덱 교환, 합계 4장 검사, 덱 코드 포함)
- [x] VN 다중 세이브 슬롯 (이름/최대 20개, 기존 세이브 마이그레이션, 플레이어 지원)
- [x] SFX HTTP 실백엔드 어댑터 (`AIGM_SFX_URL` / `AIGM_SFX_MODEL`)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 18 · kit-tcg 38 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 28 · rust 46 (+3 integration) · e2e 24

Production Beta Sprint 23:

- [x] TCG 매치 공유 (`aigm-tcg-match` JSON, 리플레이 커맨드 포함)
- [x] VN 세이브 가져오기/내보내기 (`aigm-vn-save` JSON)
- [x] SFX 프리셋 확장 (카테고리 25종 + 사용자 프리셋)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 19 · kit-tcg 39 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 28 · rust 46 (+3 integration) · e2e 25

Production Beta Sprint 24:

- [x] TCG 온라인 대전 (HTTP 방 릴레이, 방 코드, 턴 소유권, 상대 턴 핸드)
- [x] VN 세이브 클라우드 동기화 (`/api/v1/vn/saves`, 업로드/가져오기)
- [x] SFX 프리셋 공유 (`aigm-sfx-presets` JSON 내보내기/가져오기)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 19 · kit-tcg 39 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 32 · rust 46 (+3 integration) · e2e 26

Production Beta Sprint 25:

- [x] TCG 관전 모드 (spectator 참가, 시작/커맨드 수신, 조작 비활성)
- [x] VN 세이브 충돌 해소 (이름 변경/덮어쓰기/건너뛰기, 정책 저장)
- [x] SFX 사용자 프리셋 편집/삭제
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 20 · kit-tcg 39 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 26

Production Beta Sprint 26:

- [x] TCG 관전 채팅 (플레이어/관전자, 최근 50개 로그)
- [x] VN 세이브 자동 백업 (삭제/덮어쓰기 전, 최대 20개, 복원/삭제)
- [x] SFX 프리셋 카테고리 관리 (사용자 카테고리, 필터/공유 유지)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 21 · kit-tcg 39 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

Production Beta Sprint 27:

- [x] TCG 관전 리액션 (👍/👏/😮/🔥/😂, 최근 20개)
- [x] VN 백업 내보내기/가져오기 (`aigm-vn-save-backups`)
- [x] SFX 카테고리/프리셋 정렬 (내장 순서 + 가나다, 이름순/카테고리순)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 22 · kit-tcg 39 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

Production Beta Sprint 28:

- [x] TCG 리액션 애니메이션 (보드 위 이모지, 최근 10개)
- [x] VN 백업 자동 정리 (중복/30일/20개 초과, 수동 `정리`)
- [x] SFX 카테고리 색상 (내장 고정, 사용자 해시 색상)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 23 · kit-tcg 39 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

Production Beta Sprint 29:

- [x] TCG 리액션 사운드 (WebAudio 블립, 토글/저장)
- [x] VN 백업 통계 (개수/크기/최근·오래된 시각)
- [x] SFX 카테고리 아이콘 (내장 고정, 사용자 해시)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 24 · kit-tcg 39 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

Production Beta Sprint 30:

- [x] TCG 리액션 볼륨 슬라이더 (0~100%, localStorage 저장)
- [x] VN 백업 이름 변경 (인라인 편집, 빈 이름 거부)
- [x] SFX 카테고리 아이콘 선택 (카테고리별 저장/기본값 복원)
- [x] 테스트: engine 13 · schema 7 · project 43 · kit-vn 25 · kit-tcg 39 · kit-trpg 11 · kit-rpg 23 · extensions 6 · python 33 · rust 46 (+3 integration) · e2e 27

Production Beta Sprint 31:

- [x] TCG 리액션 이모지 세트 선택/저장 (기본/응원/웃음/전투)
- [x] VN 백업 이름/기간 검색 필터 + 필터 기준 통계
- [x] SFX 사용자 프리셋 태그 및 태그 필터 (공유 문서 포함)
- [x] 테스트: kit-vn 필터 단위 테스트 + E2E 검증

Production Beta Sprint 32:

- [x] TCG 사용자 리액션 세트 생성/선택/삭제 (최대 10개, 이모지 5개)
- [x] VN 백업 시작일/종료일 직접 선택 필터
- [x] SFX 태그 일괄 추가/제거/비우기
- [x] 테스트: kit-vn 날짜 범위 단위 테스트 + E2E 검증

Production Beta Sprint 33:

- [x] TCG 사용자 리액션 세트 이름/이모지 편집
- [x] VN 백업 날짜 범위 오류 안내
- [x] SFX 태그 자동완성 (`datalist` 추천 + 사용자 태그)
- [x] 테스트: E2E 세트 편집/날짜 오류/자동완성 검증

Production Beta · TCG/VN 완성:

- [x] TCG 유닛/주문, 도발/돌진, 주문 효과, 덱 합법성·덱 코드, 카드 편집 도구
- [x] VN 노드 팔레트·검사, 자동 모드·백로그(스튜디오/플레이어)
- [x] 테스트: engine 13 · schema 7 · project 40 · kit-vn 13 · kit-tcg 35 · kit-trpg 11 · kit-rpg 22 · extensions 6 · python 25 · rust 43 (+3 integration) · e2e 17

## 참고

- 서명 identity가 없는 환경에서는 ad-hoc으로 빌드됩니다. Apple Development 인증서를 설치하면 `pnpm build:app`이 자동 서명하고, 공개 배포에는 Developer ID Application + 노타리제이션이 필요합니다.
- 자동 업데이트는 공개 GitHub Releases의 `latest.json`을 사용합니다. 저장소 owner를 설정하고
  릴리스 서명 키를 GitHub secrets에 등록해야 동작합니다.
- 다음: Sprint 34 — TCG 사용자 세트 공유, VN 백업 날짜 프리셋 저장, SFX 태그 추천 클릭 입력.
