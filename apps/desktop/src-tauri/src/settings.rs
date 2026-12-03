use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;
use url::Url;

pub const DEFAULT_BASE_URL: &str = "http://127.0.0.1:8787";

const KEYCHAIN_SERVICE: &str = "dev.aigm.studio";
const LLM_ACCOUNT: &str = "llm-api-key";
const TTS_ACCOUNT: &str = "tts-api-key";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LlmSettings {
    pub provider: String,
    pub url: String,
    pub model: String,
    pub api_key: String,
}

impl Default for LlmSettings {
    fn default() -> Self {
        Self {
            provider: "auto".to_string(),
            url: String::new(),
            model: String::new(),
            api_key: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ImageSettings {
    pub provider: String,
    pub url: String,
    pub workflow: String,
}

impl Default for ImageSettings {
    fn default() -> Self {
        Self {
            provider: "auto".to_string(),
            url: String::new(),
            workflow: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TtsSettings {
    pub provider: String,
    pub url: String,
    pub model: String,
    pub voice: String,
    pub api_key: String,
}

impl Default for TtsSettings {
    fn default() -> Self {
        Self {
            provider: "auto".to_string(),
            url: String::new(),
            model: String::new(),
            voice: "alloy".to_string(),
            api_key: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GenerationSettings {
    pub base_url: String,
    pub auto_start_sidecar: bool,
    pub llm: LlmSettings,
    pub image: ImageSettings,
    pub tts: TtsSettings,
}

impl Default for GenerationSettings {
    fn default() -> Self {
        Self {
            base_url: DEFAULT_BASE_URL.to_string(),
            auto_start_sidecar: true,
            llm: LlmSettings::default(),
            image: ImageSettings::default(),
            tts: TtsSettings::default(),
        }
    }
}

pub fn default_path<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("generation.json"))
}

pub fn read_from(path: &Path) -> GenerationSettings {
    let contents = match fs::read_to_string(path) {
        Ok(contents) => contents,
        Err(_) => return GenerationSettings::default(),
    };
    serde_json::from_str(&contents).unwrap_or_default()
}

pub fn write_to(path: &Path, settings: &GenerationSettings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("create {}: {error}", parent.display()))?;
    }
    let temp = PathBuf::from(format!("{}.tmp-{}", path.display(), std::process::id()));
    let clean = without_secrets(settings);
    let contents =
        serde_json::to_string_pretty(&clean).map_err(|error| format!("serialize: {error}"))?;
    fs::write(&temp, contents).map_err(|error| format!("write {}: {error}", temp.display()))?;
    fs::rename(&temp, path).map_err(|error| format!("rename {}: {error}", path.display()))?;
    Ok(())
}

pub fn normalize(mut settings: GenerationSettings) -> Result<GenerationSettings, String> {
    settings.base_url = settings.base_url.trim().trim_end_matches('/').to_string();
    if settings.base_url.is_empty() {
        settings.base_url = DEFAULT_BASE_URL.to_string();
    }
    let parsed = Url::parse(&settings.base_url)
        .map_err(|error| format!("invalid generation service URL: {error}"))?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("generation service URL must use http or https".to_string());
    }
    Ok(settings)
}

fn keychain_entry(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, account)
        .map_err(|error| format!("open keychain entry {account}: {error}"))
}

/// Reads a secret from the OS keychain. Missing entries and locked keychains
/// degrade to an empty value so the app still starts and can be repaired from
/// the settings panel.
pub fn read_secret(account: &str) -> Option<String> {
    let entry = keychain_entry(account).ok()?;
    match entry.get_password() {
        Ok(value) if !value.trim().is_empty() => Some(value),
        Ok(_) => None,
        Err(keyring::Error::NoEntry) => None,
        Err(error) => {
            eprintln!("[settings] keychain read failed ({account}): {error}");
            None
        }
    }
}

fn write_secret(account: &str, value: &str) -> Result<(), String> {
    let entry = keychain_entry(account)?;
    let value = value.trim();
    if value.is_empty() {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(format!("delete keychain entry {account}: {error}")),
        }
    } else {
        entry
            .set_password(value)
            .map_err(|error| format!("write keychain entry {account}: {error}"))
    }
}

fn store_secrets(settings: &GenerationSettings) -> Result<(), String> {
    write_secret(LLM_ACCOUNT, &settings.llm.api_key)?;
    write_secret(TTS_ACCOUNT, &settings.tts.api_key)?;
    Ok(())
}

/// Fills the in-memory settings from the keychain so the UI and sidecar can
/// use provider keys without persisting them to `generation.json`.
pub fn apply_secrets(settings: &mut GenerationSettings) {
    if let Some(value) = read_secret(LLM_ACCOUNT) {
        settings.llm.api_key = value;
    }
    if let Some(value) = read_secret(TTS_ACCOUNT) {
        settings.tts.api_key = value;
    }
}

fn without_secrets(settings: &GenerationSettings) -> GenerationSettings {
    let mut clean = settings.clone();
    clean.llm.api_key.clear();
    clean.tts.api_key.clear();
    clean
}

/// Moves keys from older plaintext `generation.json` files into the keychain.
/// If the keychain is unavailable the plaintext file is left untouched.
fn migrate_legacy_secrets(path: &Path, settings: &GenerationSettings) {
    let legacy_llm = !settings.llm.api_key.trim().is_empty();
    let legacy_tts = !settings.tts.api_key.trim().is_empty();
    if !legacy_llm && !legacy_tts {
        return;
    }
    if legacy_llm {
        if let Err(error) = write_secret(LLM_ACCOUNT, &settings.llm.api_key) {
            eprintln!("[settings] cannot migrate LLM key: {error}");
            return;
        }
    }
    if legacy_tts {
        if let Err(error) = write_secret(TTS_ACCOUNT, &settings.tts.api_key) {
            eprintln!("[settings] cannot migrate TTS key: {error}");
            return;
        }
    }
    if let Err(error) = write_to(path, settings) {
        eprintln!("[settings] cannot rewrite generation.json: {error}");
    }
}

/// Migrates plaintext provider keys from an older `generation.json`.
pub fn migrate_legacy_file(path: &Path) {
    let settings = read_from(path);
    migrate_legacy_secrets(path, &settings);
}

#[tauri::command]
pub fn generation_settings_get<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<GenerationSettings, String> {
    let path = default_path(&app)?;
    let settings = read_from(&path);
    migrate_legacy_secrets(&path, &settings);
    let mut settings = read_from(&path);
    apply_secrets(&mut settings);
    Ok(settings)
}

#[tauri::command]
pub fn generation_settings_set<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    settings: GenerationSettings,
) -> Result<GenerationSettings, String> {
    let settings = normalize(settings)?;
    let path = default_path(&app)?;
    let mut previous = read_from(&path);
    apply_secrets(&mut previous);

    store_secrets(&settings)?;
    write_to(&path, &settings)?;

    let provider_changed = previous.base_url != settings.base_url
        || previous.auto_start_sidecar != settings.auto_start_sidecar
        || previous.llm.url != settings.llm.url
        || previous.llm.provider != settings.llm.provider
        || previous.tts.url != settings.tts.url
        || previous.tts.provider != settings.tts.provider
        || previous.llm.api_key != settings.llm.api_key
        || previous.tts.api_key != settings.tts.api_key;
    if provider_changed {
        let token = app.state::<crate::SidecarToken>().0.clone();
        crate::sidecar::restart(&app, &token);
    }

    Ok(settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "aigm-settings-{tag}-{}-{}",
            std::process::id(),
            crate::project_files::unix_millis()
        ));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn defaults_roundtrip() {
        let dir = temp_dir("roundtrip");
        let path = dir.join("generation.json");
        let settings = GenerationSettings::default();
        write_to(&path, &settings).expect("write");
        let loaded = read_from(&path);
        assert_eq!(loaded.base_url, DEFAULT_BASE_URL);
        assert!(loaded.auto_start_sidecar);
        assert_eq!(loaded.llm.provider, "auto");
        assert_eq!(loaded.tts.voice, "alloy");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn partial_config_uses_defaults() {
        let dir = temp_dir("partial");
        let path = dir.join("generation.json");
        fs::write(&path, r#"{"baseUrl":"http://localhost:9000"}"#).expect("write");
        let loaded = read_from(&path);
        assert_eq!(loaded.base_url, "http://localhost:9000");
        assert!(loaded.auto_start_sidecar);
        assert_eq!(loaded.image.provider, "auto");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn invalid_json_falls_back_to_defaults() {
        let dir = temp_dir("invalid");
        let path = dir.join("generation.json");
        fs::write(&path, "{ not json").expect("write");
        assert_eq!(read_from(&path).base_url, DEFAULT_BASE_URL);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn never_persists_api_keys() {
        let dir = temp_dir("secrets");
        let path = dir.join("generation.json");
        let settings = GenerationSettings {
            llm: LlmSettings {
                api_key: "sk-llm".to_string(),
                ..Default::default()
            },
            tts: TtsSettings {
                api_key: "sk-tts".to_string(),
                ..Default::default()
            },
            ..Default::default()
        };
        write_to(&path, &settings).expect("write");
        let raw = fs::read_to_string(&path).expect("read");
        assert!(!raw.contains("sk-llm"));
        assert!(!raw.contains("sk-tts"));
        assert_eq!(read_from(&path).llm.api_key, "");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn normalizes_url_and_rejects_bad_schemes() {
        let settings = GenerationSettings {
            base_url: "  http://127.0.0.1:9000/  ".to_string(),
            ..Default::default()
        };
        assert_eq!(
            normalize(settings.clone()).expect("normalize").base_url,
            "http://127.0.0.1:9000"
        );
        let mut invalid = settings;
        invalid.base_url = "ftp://bad".to_string();
        assert!(normalize(invalid).is_err());
    }
}
