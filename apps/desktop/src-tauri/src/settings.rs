use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;
use url::Url;

pub const DEFAULT_BASE_URL: &str = "http://127.0.0.1:8787";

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
    let contents =
        serde_json::to_string_pretty(settings).map_err(|error| format!("serialize: {error}"))?;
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

#[tauri::command]
pub fn generation_settings_get<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<GenerationSettings, String> {
    let path = default_path(&app)?;
    Ok(read_from(&path))
}

#[tauri::command]
pub fn generation_settings_set<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    settings: GenerationSettings,
) -> Result<GenerationSettings, String> {
    let settings = normalize(settings)?;
    let path = default_path(&app)?;
    write_to(&path, &settings)?;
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
