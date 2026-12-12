use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{Manager, State};
use uuid::Uuid;

use crate::project_files::{unix_millis, validate_id, validate_relative, validate_root};

// ---------------------------------------------------------------------------
// Generation jobs
//
// Rust owns the queue and the asset store. Python only converts a request into
// bytes; the schema/manifest is updated by the TS editor after a job succeeds.
// ---------------------------------------------------------------------------

const GENERATED_DIR: &str = "assets/generated";
const MAX_PREVIEW_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Clone)]
pub struct GenerationState {
    db_path: PathBuf,
    cache_dir: PathBuf,
    client: reqwest::Client,
    settings_path: PathBuf,
    sidecar_token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JobRecord {
    pub id: String,
    pub kind: String,
    pub status: String,
    pub payload: Value,
    pub result: Option<Value>,
    pub error: Option<String>,
    pub progress: f64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Deserialize)]
struct GeneratedPayload {
    kind: String,
    mime: String,
    data: String,
    provider: String,
    model: String,
    prompt: String,
    seed: i64,
    bytes: usize,
}

struct CacheEntry {
    path: PathBuf,
    meta: Value,
}

struct AssetRequest {
    kind: &'static str,
    endpoint: &'static str,
    body: Value,
    ext: &'static str,
}

impl GenerationState {
    pub fn new(app: &tauri::AppHandle, sidecar_token: &str) -> Result<Self, String> {
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?;
        fs::create_dir_all(&data_dir)
            .map_err(|error| format!("create {}: {error}", data_dir.display()))?;

        let cache_dir = data_dir.join("asset-cache");
        fs::create_dir_all(&cache_dir)
            .map_err(|error| format!("create {}: {error}", cache_dir.display()))?;

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|error| format!("build http client: {error}"))?;

        let settings_path = data_dir.join("generation.json");
        if !settings_path.exists() {
            let _ = crate::settings::write_to(
                &settings_path,
                &crate::settings::GenerationSettings::default(),
            );
        }
        let state = Self {
            db_path: data_dir.join("jobs.sqlite3"),
            cache_dir,
            client,
            settings_path,
            sidecar_token: sidecar_token.to_string(),
        };
        state.init_db()?;
        Ok(state)
    }

    pub fn base_url(&self) -> String {
        crate::settings::read_from(&self.settings_path).base_url
    }

    fn is_local(&self) -> bool {
        url::Url::parse(&self.base_url())
            .ok()
            .and_then(|url| url.host_str().map(str::to_string))
            .is_some_and(|host| host == "127.0.0.1" || host == "localhost")
    }

    /// Attaches the sidecar bearer token only for the local bundled service so
    /// it is never leaked to a user-configured remote provider.
    fn authorize(&self, request: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
        if self.is_local() && !self.sidecar_token.is_empty() {
            request.bearer_auth(&self.sidecar_token)
        } else {
            request
        }
    }

    fn connect(&self) -> Result<Connection, String> {
        let connection =
            Connection::open(&self.db_path).map_err(|error| format!("open jobs db: {error}"))?;
        connection
            .busy_timeout(Duration::from_secs(5))
            .map_err(|error| format!("sqlite busy_timeout: {error}"))?;
        connection
            .execute_batch("PRAGMA journal_mode=WAL;")
            .map_err(|error| format!("sqlite wal: {error}"))?;
        Ok(connection)
    }

    fn init_db(&self) -> Result<(), String> {
        let connection = self.connect()?;
        connection
            .execute_batch(
                r#"
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    status TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    result TEXT,
                    error TEXT,
                    progress REAL NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL,
                    updated_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS jobs_created ON jobs(created_at DESC);
                CREATE TABLE IF NOT EXISTS asset_cache (
                    key TEXT PRIMARY KEY,
                    hash TEXT NOT NULL,
                    path TEXT NOT NULL,
                    meta TEXT NOT NULL,
                    bytes INTEGER NOT NULL,
                    created_at INTEGER NOT NULL
                );
                "#,
            )
            .map_err(|error| format!("init jobs db: {error}"))
    }

    fn insert_job(&self, record: &JobRecord) -> Result<(), String> {
        let connection = self.connect()?;
        connection
            .execute(
                "INSERT INTO jobs (id, kind, status, payload, result, error, progress, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, NULL, NULL, ?5, ?6, ?7)",
                params![
                    record.id,
                    record.kind,
                    record.status,
                    serde_json::to_string(&record.payload)
                        .map_err(|error| format!("serialize payload: {error}"))?,
                    record.progress,
                    record.created_at,
                    record.updated_at
                ],
            )
            .map_err(|error| format!("insert job: {error}"))?;
        Ok(())
    }

    fn update_job(
        &self,
        id: &str,
        status: &str,
        progress: f64,
        result: Option<&Value>,
        error: Option<&str>,
    ) -> Result<(), String> {
        let connection = self.connect()?;
        let result_text = result
            .map(serde_json::to_string)
            .transpose()
            .map_err(|value| format!("serialize result: {value}"))?;
        connection
            .execute(
                "UPDATE jobs SET status = ?2, progress = ?3, result = ?4, error = ?5, updated_at = ?6
                 WHERE id = ?1",
                params![id, status, progress, result_text, error, unix_millis() as i64],
            )
            .map_err(|error| format!("update job: {error}"))?;
        Ok(())
    }

    fn status_of(&self, id: &str) -> Result<Option<String>, String> {
        let connection = self.connect()?;
        connection
            .query_row("SELECT status FROM jobs WHERE id = ?1", [id], |row| {
                row.get::<_, String>(0)
            })
            .optional()
            .map_err(|error| format!("read job status: {error}"))
    }

    fn fetch_job(&self, id: &str) -> Result<Option<JobRecord>, String> {
        let connection = self.connect()?;
        connection
            .query_row(
                "SELECT id, kind, status, payload, result, error, progress, created_at, updated_at
                 FROM jobs WHERE id = ?1",
                [id],
                map_job,
            )
            .optional()
            .map_err(|error| format!("read job: {error}"))
    }

    fn fetch_jobs(&self, limit: u32) -> Result<Vec<JobRecord>, String> {
        let connection = self.connect()?;
        let mut statement = connection
            .prepare(
                "SELECT id, kind, status, payload, result, error, progress, created_at, updated_at
                 FROM jobs ORDER BY created_at DESC LIMIT ?1",
            )
            .map_err(|error| format!("prepare job list: {error}"))?;
        let rows = statement
            .query_map([limit], map_job)
            .map_err(|error| format!("query job list: {error}"))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|error| format!("collect job list: {error}"))
    }
}

fn map_job(row: &rusqlite::Row<'_>) -> rusqlite::Result<JobRecord> {
    let payload: String = row.get(3)?;
    let result: Option<String> = row.get(4)?;
    Ok(JobRecord {
        id: row.get(0)?,
        kind: row.get(1)?,
        status: row.get(2)?,
        payload: serde_json::from_str(&payload).unwrap_or(Value::Null),
        result: result.and_then(|text| serde_json::from_str(&text).ok()),
        error: row.get(5)?,
        progress: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

fn validate_kind(kind: &str) -> Result<(), String> {
    match kind {
        "image" | "voice" | "music" | "sfx" | "script" => Ok(()),
        other => Err(format!("unsupported job kind: {other}")),
    }
}

fn required_string(payload: &Value, key: &str) -> Result<String, String> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .map(str::to_string)
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| format!("payload.{key} is required"))
}

fn optional_u64(payload: &Value, key: &str) -> Option<u64> {
    payload.get(key).and_then(Value::as_u64)
}

fn optional_f64(payload: &Value, key: &str) -> Option<f64> {
    payload.get(key).and_then(Value::as_f64)
}

fn meta_string(meta: &Value, key: &str) -> String {
    meta.get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

fn build_request(kind: &str, payload: &Value) -> Result<AssetRequest, String> {
    match kind {
        "image" => {
            let prompt = required_string(payload, "prompt")?;
            let width = optional_u64(payload, "width")
                .unwrap_or(960)
                .clamp(64, 2048);
            let height = optional_u64(payload, "height")
                .unwrap_or(540)
                .clamp(64, 2048);
            let seed = payload.get("seed").and_then(Value::as_i64);
            Ok(AssetRequest {
                kind: "image",
                endpoint: "/api/v1/generate/image",
                body: json!({ "prompt": prompt, "width": width, "height": height, "seed": seed }),
                ext: "png",
            })
        }
        "voice" => {
            let text = required_string(payload, "text")?;
            let voice = payload
                .get("voice")
                .and_then(Value::as_str)
                .unwrap_or("default")
                .to_string();
            let speed = optional_f64(payload, "speed")
                .unwrap_or(1.0)
                .clamp(0.5, 2.0);
            Ok(AssetRequest {
                kind: "voice",
                endpoint: "/api/v1/generate/voice",
                body: json!({ "text": text, "voice": voice, "speed": speed }),
                ext: "wav",
            })
        }
        "music" => {
            let prompt = required_string(payload, "prompt")?;
            let seconds = optional_f64(payload, "seconds")
                .unwrap_or(4.0)
                .clamp(1.0, 12.0);
            let seed = payload.get("seed").and_then(Value::as_i64);
            Ok(AssetRequest {
                kind: "music",
                endpoint: "/api/v1/generate/music",
                body: json!({ "prompt": prompt, "seconds": seconds, "seed": seed }),
                ext: "wav",
            })
        }
        "sfx" => {
            let prompt = required_string(payload, "prompt")?;
            let seconds = optional_f64(payload, "seconds")
                .unwrap_or(0.6)
                .clamp(0.1, 2.0);
            let seed = payload.get("seed").and_then(Value::as_i64);
            Ok(AssetRequest {
                kind: "sfx",
                endpoint: "/api/v1/generate/sfx",
                body: json!({ "prompt": prompt, "seconds": seconds, "seed": seed }),
                ext: "wav",
            })
        }
        other => Err(format!("unsupported job kind: {other}")),
    }
}

fn cache_key(kind: &str, body: &Value) -> String {
    let canonical = serde_json::to_string(body).unwrap_or_default();
    blake3::hash(format!("mock|{kind}|{canonical}").as_bytes())
        .to_hex()
        .to_string()
}

fn lookup_cache(state: &GenerationState, key: &str) -> Result<Option<CacheEntry>, String> {
    let connection = state.connect()?;
    let row = connection
        .query_row(
            "SELECT path, meta FROM asset_cache WHERE key = ?1",
            [key],
            |row| {
                let path: String = row.get(0)?;
                let meta: String = row.get(1)?;
                Ok((path, meta))
            },
        )
        .optional()
        .map_err(|error| format!("read cache: {error}"))?;
    Ok(row.map(|(path, meta)| CacheEntry {
        path: PathBuf::from(path),
        meta: serde_json::from_str(&meta).unwrap_or(Value::Null),
    }))
}

fn store_cache(
    state: &GenerationState,
    key: &str,
    bytes: &[u8],
    meta: &Value,
    ext: &str,
) -> Result<(), String> {
    let hash = blake3::hash(bytes).to_hex().to_string();
    let path = state.cache_dir.join(format!("{hash}.{ext}"));
    if !path.is_file() {
        fs::write(&path, bytes)
            .map_err(|error| format!("write cache {}: {error}", path.display()))?;
    }
    let connection = state.connect()?;
    connection
        .execute(
            "INSERT OR REPLACE INTO asset_cache (key, hash, path, meta, bytes, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                key,
                hash,
                path.to_string_lossy().to_string(),
                serde_json::to_string(meta).map_err(|error| format!("serialize meta: {error}"))?,
                bytes.len() as i64,
                unix_millis() as i64
            ],
        )
        .map_err(|error| format!("write cache row: {error}"))?;
    Ok(())
}

/// Writes bytes to `assets/generated/<assetId>.<ext>` atomically and returns
/// the manifest-facing asset descriptor.
fn finalize_asset(
    root: &Path,
    asset_id: &str,
    ext: &str,
    bytes: &[u8],
    meta: &Value,
) -> Result<Value, String> {
    validate_id(asset_id)?;
    let logical_path = format!("{GENERATED_DIR}/{asset_id}.{ext}");
    validate_relative(&logical_path)?;

    let target = root.join(&logical_path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("create {}: {error}", parent.display()))?;
    }
    let temp = PathBuf::from(format!("{}.tmp-{}", target.display(), std::process::id()));
    fs::write(&temp, bytes).map_err(|error| format!("write {}: {error}", temp.display()))?;
    fs::rename(&temp, &target).map_err(|error| format!("rename {}: {error}", target.display()))?;

    let hash = blake3::hash(bytes).to_hex().to_string();

    Ok(json!({
        "assetId": asset_id,
        "kind": meta_string(meta, "kind"),
        "mime": meta_string(meta, "mime"),
        "logicalPath": logical_path,
        "hash": hash,
        "bytes": bytes.len(),
        "provider": meta_string(meta, "provider"),
        "model": meta_string(meta, "model"),
        "prompt": meta_string(meta, "prompt"),
        "seed": meta.get("seed").and_then(Value::as_i64),
    }))
}

async fn generate(
    state: &GenerationState,
    payload: &Value,
    request: AssetRequest,
) -> Result<Value, String> {
    let root = validate_root(&required_string(payload, "root")?)?;
    let asset_id = required_string(payload, "assetId")?;
    validate_id(&asset_id)?;

    let key = cache_key(request.kind, &request.body);
    if let Some(entry) = lookup_cache(state, &key)? {
        let bytes = fs::read(&entry.path)
            .map_err(|error| format!("read cached asset {}: {error}", entry.path.display()))?;
        return finalize_asset(&root, &asset_id, request.ext, &bytes, &entry.meta);
    }

    let url = format!(
        "{}{}",
        state.base_url().trim_end_matches('/'),
        request.endpoint
    );
    let response = state
        .authorize(state.client.post(&url).json(&request.body))
        .send()
        .await
        .map_err(|error| format!("generation service unreachable ({url}): {error}"))?;

    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(format!("generation service returned {status}: {text}"));
    }

    let generated: GeneratedPayload = response
        .json()
        .await
        .map_err(|error| format!("invalid generation response: {error}"))?;
    let bytes = STANDARD
        .decode(generated.data.as_bytes())
        .map_err(|error| format!("invalid base64 payload: {error}"))?;
    if generated.bytes != bytes.len() {
        return Err(format!(
            "generation size mismatch: header {} vs {}",
            generated.bytes,
            bytes.len()
        ));
    }

    let meta = json!({
        "kind": generated.kind,
        "mime": generated.mime,
        "provider": generated.provider,
        "model": generated.model,
        "prompt": generated.prompt,
        "seed": generated.seed,
    });
    store_cache(state, &key, &bytes, &meta, request.ext)?;
    finalize_asset(&root, &asset_id, request.ext, &bytes, &meta)
}

async fn generate_script(state: &GenerationState, payload: &Value) -> Result<Value, String> {
    let prompt = required_string(payload, "prompt")?;
    let locale = payload
        .get("locale")
        .and_then(Value::as_str)
        .unwrap_or("ko");
    let existing = payload
        .get("existing")
        .cloned()
        .unwrap_or_else(|| json!({ "entities": [], "flows": [] }));

    let url = format!(
        "{}/api/v1/generate/script",
        state.base_url().trim_end_matches('/')
    );
    let response = state
        .authorize(
            state
                .client
                .post(&url)
                .json(&json!({ "prompt": prompt, "locale": locale, "existing": existing })),
        )
        .send()
        .await
        .map_err(|error| format!("generation service unreachable ({url}): {error}"))?;

    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(format!("generation service returned {status}: {text}"));
    }

    let value: Value = response
        .json()
        .await
        .map_err(|error| format!("invalid script response: {error}"))?;
    if value.get("patch").is_none() {
        return Err("script response is missing a patch".to_string());
    }
    Ok(value)
}

async fn run_job(
    state: GenerationState,
    job_id: &str,
    kind: &str,
    payload: Value,
) -> Result<(), String> {
    if state.status_of(job_id)?.as_deref() == Some("cancelled") {
        return Ok(());
    }
    state.update_job(job_id, "running", 0.05, None, None)?;

    let outcome = if kind == "script" {
        generate_script(&state, &payload).await
    } else {
        match build_request(kind, &payload) {
            Ok(request) => generate(&state, &payload, request).await,
            Err(error) => Err(error),
        }
    };

    if state.status_of(job_id)?.as_deref() == Some("cancelled") {
        return Ok(());
    }

    match outcome {
        Ok(asset) => {
            state.update_job(job_id, "succeeded", 1.0, Some(&asset), None)?;
            Ok(())
        }
        Err(error) => {
            state.update_job(job_id, "failed", 1.0, None, Some(&error))?;
            Err(error)
        }
    }
}

#[tauri::command]
pub async fn job_enqueue(
    state: State<'_, GenerationState>,
    kind: String,
    payload: Value,
) -> Result<JobRecord, String> {
    validate_kind(&kind)?;
    let now = unix_millis() as i64;
    let record = JobRecord {
        id: Uuid::new_v4().to_string(),
        kind: kind.clone(),
        status: "queued".to_string(),
        payload: payload.clone(),
        result: None,
        error: None,
        progress: 0.0,
        created_at: now,
        updated_at: now,
    };
    state.insert_job(&record)?;

    let state_clone = state.inner().clone();
    let job_id = record.id.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = run_job(state_clone, &job_id, &kind, payload).await {
            eprintln!("generation job {job_id} failed: {error}");
            crate::diagnostics::log(
                "error",
                &format!("generation job {job_id} ({kind}) failed: {error}"),
            );
        }
    });

    Ok(record)
}

#[tauri::command]
pub fn job_get(state: State<GenerationState>, id: String) -> Result<JobRecord, String> {
    state
        .fetch_job(&id)?
        .ok_or_else(|| format!("job not found: {id}"))
}

#[tauri::command]
pub fn job_list(
    state: State<GenerationState>,
    limit: Option<u32>,
) -> Result<Vec<JobRecord>, String> {
    state.fetch_jobs(limit.unwrap_or(20).clamp(1, 100))
}

#[tauri::command]
pub fn job_cancel(state: State<GenerationState>, id: String) -> Result<JobRecord, String> {
    let connection = state.connect()?;
    connection
        .execute(
            "UPDATE jobs SET status = 'cancelled', updated_at = ?2
             WHERE id = ?1 AND status IN ('queued', 'running')",
            params![id, unix_millis() as i64],
        )
        .map_err(|error| format!("cancel job: {error}"))?;
    state
        .fetch_job(&id)?
        .ok_or_else(|| format!("job not found: {id}"))
}

async fn fetch_service_json(state: &GenerationState, path: &str) -> Result<Value, String> {
    let url = format!("{}{}", state.base_url().trim_end_matches('/'), path);
    let response = state
        .authorize(state.client.get(&url).timeout(Duration::from_secs(3)))
        .send()
        .await
        .map_err(|error| format!("generation service unreachable ({url}): {error}"))?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(format!("generation service returned {status}: {text}"));
    }
    response
        .json()
        .await
        .map_err(|error| format!("invalid generation response: {error}"))
}

async fn service_json(
    state: &GenerationState,
    method: reqwest::Method,
    path: &str,
    body: Option<Value>,
) -> Result<Value, String> {
    let url = format!("{}{}", state.base_url().trim_end_matches('/'), path);
    let mut request = state.authorize(state.client.request(method, &url));
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request
        .send()
        .await
        .map_err(|error| format!("generation service unreachable ({url}): {error}"))?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(format!("generation service returned {status}: {text}"));
    }
    response
        .json()
        .await
        .map_err(|error| format!("invalid service response: {error}"))
}

#[tauri::command]
pub async fn generation_health(state: State<'_, GenerationState>) -> Result<Value, String> {
    fetch_service_json(&state, "/health").await
}

#[tauri::command]
pub async fn vn_cloud_list(
    state: State<'_, GenerationState>,
    project_id: String,
) -> Result<Value, String> {
    service_json(
        &state,
        reqwest::Method::GET,
        &format!("/api/v1/vn/saves/{project_id}"),
        None,
    )
    .await
}

#[tauri::command]
pub async fn vn_cloud_put(
    state: State<'_, GenerationState>,
    project_id: String,
    slot_id: String,
    name: String,
    saved_at: i64,
    save: Value,
) -> Result<Value, String> {
    service_json(
        &state,
        reqwest::Method::PUT,
        &format!("/api/v1/vn/saves/{project_id}/{slot_id}"),
        Some(json!({ "name": name, "savedAt": saved_at, "save": save })),
    )
    .await
}

#[tauri::command]
pub async fn vn_cloud_delete(
    state: State<'_, GenerationState>,
    project_id: String,
    slot_id: String,
) -> Result<Value, String> {
    service_json(
        &state,
        reqwest::Method::DELETE,
        &format!("/api/v1/vn/saves/{project_id}/{slot_id}"),
        None,
    )
    .await
}

#[tauri::command]
pub async fn tcg_online_create(
    state: State<'_, GenerationState>,
    name: String,
) -> Result<Value, String> {
    service_json(
        &state,
        reqwest::Method::POST,
        "/api/v1/tcg/rooms",
        Some(json!({ "name": name })),
    )
    .await
}

#[tauri::command]
pub async fn tcg_online_join(
    state: State<'_, GenerationState>,
    room: String,
    name: String,
    role: Option<String>,
) -> Result<Value, String> {
    service_json(
        &state,
        reqwest::Method::POST,
        &format!("/api/v1/tcg/rooms/{room}/join"),
        Some(json!({
            "name": name,
            "role": role.unwrap_or_else(|| "player".to_string()),
        })),
    )
    .await
}

#[tauri::command]
pub async fn tcg_online_send(
    state: State<'_, GenerationState>,
    room: String,
    player: String,
    event: Value,
) -> Result<Value, String> {
    service_json(
        &state,
        reqwest::Method::POST,
        &format!("/api/v1/tcg/rooms/{room}/events"),
        Some(json!({ "player": player, "event": event })),
    )
    .await
}

#[tauri::command]
pub async fn tcg_online_poll(
    state: State<'_, GenerationState>,
    room: String,
    since: u64,
) -> Result<Value, String> {
    service_json(
        &state,
        reqwest::Method::GET,
        &format!("/api/v1/tcg/rooms/{room}/events?since={since}"),
        None,
    )
    .await
}

#[tauri::command]
pub async fn generation_capabilities(state: State<'_, GenerationState>) -> Result<Value, String> {
    fetch_service_json(&state, "/api/v1/capabilities").await
}

#[tauri::command(rename_all = "camelCase")]
pub fn project_asset_preview(root: String, logical_path: String) -> Result<Option<String>, String> {
    let root = validate_root(&root)?;
    validate_relative(&logical_path)?;
    let path = root.join(&logical_path);
    if !path.is_file() {
        return Ok(None);
    }
    let metadata =
        fs::metadata(&path).map_err(|error| format!("stat {}: {error}", path.display()))?;
    if metadata.len() > MAX_PREVIEW_BYTES {
        return Err("asset is too large for an inline preview".to_string());
    }
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let mime = match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "mp3" => "audio/mpeg",
        _ => return Ok(None),
    };
    let bytes = fs::read(&path).map_err(|error| format!("read {}: {error}", path.display()))?;
    Ok(Some(format!(
        "data:{mime};base64,{}",
        STANDARD.encode(bytes)
    )))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "aigm-{tag}-{}-{}",
            std::process::id(),
            unix_millis()
        ));
        fs::create_dir_all(&root).expect("create temp root");
        root
    }

    fn test_state(root: &Path) -> GenerationState {
        let cache = root.join("cache");
        fs::create_dir_all(&cache).expect("cache");
        GenerationState {
            db_path: root.join("jobs.sqlite3"),
            cache_dir: cache,
            client: reqwest::Client::new(),
            settings_path: root.join("generation.json"),
            sidecar_token: "test-token".to_string(),
        }
    }

    fn image_meta() -> Value {
        json!({
            "kind": "image",
            "mime": "image/png",
            "provider": "mock",
            "model": "placeholder-image-v1",
            "prompt": "test",
            "seed": 7,
        })
    }

    #[test]
    fn writes_generated_asset_with_hash() {
        let root = temp_root("finalize");
        let bytes = b"not-a-real-png";
        let result = finalize_asset(&root, "asset-1", "png", bytes, &image_meta()).expect("write");
        let path = root.join("assets/generated/asset-1.png");
        assert_eq!(fs::read(&path).expect("read"), bytes);
        assert_eq!(
            result["hash"].as_str().expect("hash"),
            blake3::hash(bytes).to_hex().to_string()
        );
        assert_eq!(result["kind"], "image");
        assert!(result["logicalPath"]
            .as_str()
            .unwrap()
            .ends_with("asset-1.png"));
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn rejects_unsafe_asset_ids() {
        let root = temp_root("unsafe");
        assert!(finalize_asset(&root, "../evil", "png", b"x", &image_meta()).is_err());
        assert!(finalize_asset(&root, "a/b", "png", b"x", &image_meta()).is_err());
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn previews_audio_assets() {
        let root = temp_root("preview");
        let dir = root.join("assets/generated");
        fs::create_dir_all(&dir).expect("dir");
        fs::write(dir.join("a.wav"), b"RIFFtest").expect("write");
        let url = project_asset_preview(
            root.to_string_lossy().to_string(),
            "assets/generated/a.wav".to_string(),
        )
        .expect("preview")
        .expect("url");
        assert!(url.starts_with("data:audio/wav;base64,"));
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn builds_sfx_requests_with_clamped_duration() {
        let request = build_request("sfx", &json!({ "prompt": "click", "seconds": 9 }))
            .expect("sfx request");
        assert_eq!(request.kind, "sfx");
        assert_eq!(request.endpoint, "/api/v1/generate/sfx");
        assert_eq!(request.ext, "wav");
        assert_eq!(request.body["seconds"], 2.0);
        assert!(validate_kind("sfx").is_ok());
    }

    #[test]
    fn cache_key_is_stable_and_request_sensitive() {
        let first = json!({"prompt": "a", "width": 64, "height": 64, "seed": null});
        let second = json!({"prompt": "b", "width": 64, "height": 64, "seed": null});
        assert_eq!(cache_key("image", &first), cache_key("image", &first));
        assert_ne!(cache_key("image", &first), cache_key("image", &second));
        assert_ne!(cache_key("image", &first), cache_key("voice", &first));
    }

    #[tokio::test]
    #[ignore = "requires services/gen on 127.0.0.1:8787"]
    async fn fetches_image_from_python_service() {
        let client = reqwest::Client::new();
        let response = client
            .post("http://127.0.0.1:8787/api/v1/generate/image")
            .json(&json!({"prompt": "smoke", "width": 64, "height": 64, "seed": 1}))
            .send()
            .await
            .expect("python service");
        assert!(response.status().is_success());
        let generated: GeneratedPayload = response.json().await.expect("json");
        let bytes = STANDARD.decode(generated.data).expect("base64");
        assert!(bytes.starts_with(b"\x89PNG"));
        assert_eq!(generated.provider, "mock");
    }

    #[tokio::test]
    #[ignore = "requires services/gen on 127.0.0.1:8787"]
    async fn runs_image_job_end_to_end_and_caches() {
        let base = temp_root("job");
        let state = test_state(&base);
        state.init_db().expect("db");
        let root = base.join("project");
        fs::create_dir_all(&root).expect("project");

        let now = unix_millis() as i64;
        let record = JobRecord {
            id: "job-1".to_string(),
            kind: "image".to_string(),
            status: "queued".to_string(),
            payload: json!({}),
            result: None,
            error: None,
            progress: 0.0,
            created_at: now,
            updated_at: now,
        };
        state.insert_job(&record).expect("insert");

        let payload = json!({
            "root": root.to_string_lossy(),
            "assetId": "asset-1",
            "prompt": "smoke test",
            "width": 64,
            "height": 64,
            "seed": 3
        });
        run_job(state.clone(), &record.id, "image", payload.clone())
            .await
            .expect("run job");

        let job = state.fetch_job(&record.id).expect("fetch").expect("job");
        assert_eq!(job.status, "succeeded");
        assert!(job.result.is_some());
        assert!(root.join("assets/generated/asset-1.png").is_file());

        let second = json!({
            "root": root.to_string_lossy(),
            "assetId": "asset-2",
            "prompt": "smoke test",
            "width": 64,
            "height": 64,
            "seed": 3
        });
        run_job(state.clone(), "job-1", "image", second)
            .await
            .expect("second run");

        assert!(root.join("assets/generated/asset-2.png").is_file());
        let cache_rows: i64 = state
            .connect()
            .expect("db")
            .query_row("SELECT COUNT(*) FROM asset_cache", [], |row| row.get(0))
            .expect("count");
        assert_eq!(cache_rows, 1, "second run should hit the prompt cache");

        fs::remove_dir_all(&base).ok();
    }

    #[tokio::test]
    #[ignore = "requires services/gen on 127.0.0.1:8787"]
    async fn runs_script_job_end_to_end() {
        let base = temp_root("script");
        let state = test_state(&base);
        state.init_db().expect("db");

        let now = unix_millis() as i64;
        let record = JobRecord {
            id: "job-script".to_string(),
            kind: "script".to_string(),
            status: "queued".to_string(),
            payload: json!({}),
            result: None,
            error: None,
            progress: 0.0,
            created_at: now,
            updated_at: now,
        };
        state.insert_job(&record).expect("insert");

        run_job(
            state.clone(),
            &record.id,
            "script",
            json!({
                "prompt": "별빛 우주선의 첫 조우",
                "locale": "ko",
                "existing": { "entities": [], "flows": [] }
            }),
        )
        .await
        .expect("run script");

        let job = state.fetch_job(&record.id).expect("fetch").expect("job");
        assert_eq!(job.status, "succeeded");
        let result = job.result.expect("result");
        assert_eq!(result["provider"], "mock");
        assert!(result["patch"]["flow"]["nodes"]
            .as_array()
            .map(|nodes| nodes.len() >= 4)
            .unwrap_or(false));

        fs::remove_dir_all(&base).ok();
    }
}
