use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::Manager;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

const LOG_DIR: &str = "logs";
const LOG_FILE: &str = "studio.log";
const MAX_LOG_BYTES: u64 = 2 * 1024 * 1024;
const MAX_LOG_FILES: usize = 3;
const BUNDLE_FILE_LIMIT: usize = 1024 * 1024;

struct Logger {
    path: PathBuf,
}

static LOGGER: OnceLock<Mutex<Option<Logger>>> = OnceLock::new();

fn logger() -> &'static Mutex<Option<Logger>> {
    LOGGER.get_or_init(|| Mutex::new(None))
}

fn now_iso() -> String {
    OffsetDateTime::now_utc()
        .format(&Rfc3339)
        .unwrap_or_else(|_| "unknown".to_string())
}

pub fn logs_dir<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> PathBuf {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join(LOG_DIR))
        .unwrap_or_else(|_| std::env::temp_dir().join("aigm-logs"))
}

fn rotate(path: &Path) {
    let too_large = fs::metadata(path)
        .map(|meta| meta.len() > MAX_LOG_BYTES)
        .unwrap_or(false);
    if !too_large {
        return;
    }
    for index in (1..MAX_LOG_FILES).rev() {
        let from = PathBuf::from(format!("{}.{index}", path.display()));
        let to = PathBuf::from(format!("{}.{}", path.display(), index + 1));
        if from.exists() {
            fs::rename(&from, &to).ok();
        }
    }
    fs::rename(path, PathBuf::from(format!("{}.1", path.display()))).ok();
}

fn append_line(path: &Path, line: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    rotate(path);
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?;
    writeln!(file, "{line}")
}

/// Appends a line to the studio log. Failures are ignored: diagnostics must
/// never take down the app.
pub fn log(level: &str, message: &str) {
    let line = format!("{} [{level}] {message}", now_iso());
    if let Ok(state) = logger().lock() {
        if let Some(logger) = state.as_ref() {
            let _ = append_line(&logger.path, &line);
        }
    }
    if level == "error" || level == "panic" {
        eprintln!("{line}");
    }
}

/// Appends raw text to a log file with the same 2 MiB rotation as the studio
/// log. Used for the sidecar output stream.
pub fn append_raw(path: &Path, text: &str) {
    let _ = append_line(path, text);
}

fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|location| format!("{}:{}", location.file(), location.line()))
            .unwrap_or_else(|| "unknown".to_string());
        let payload = info
            .payload()
            .downcast_ref::<&str>()
            .map(|text| (*text).to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "non-string panic payload".to_string());
        let backtrace = std::backtrace::Backtrace::force_capture();
        log("panic", &format!("at {location}: {payload}\n{backtrace}"));
        previous(info);
    }));
}

pub fn init<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    let dir = logs_dir(app);
    let path = dir.join(LOG_FILE);
    if let Ok(mut state) = logger().lock() {
        *state = Some(Logger { path });
    }
    install_panic_hook();
    log(
        "info",
        &format!(
            "studio {} started on {} {}",
            app.package_info().version,
            std::env::consts::OS,
            std::env::consts::ARCH
        ),
    );
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagnosticsInfo {
    pub log_dir: String,
    pub log_file: String,
    pub app_version: String,
    pub os: String,
    pub arch: String,
}

#[tauri::command]
pub fn diagnostics_info<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> DiagnosticsInfo {
    let dir = logs_dir(&app);
    DiagnosticsInfo {
        log_file: dir.join(LOG_FILE).to_string_lossy().to_string(),
        log_dir: dir.to_string_lossy().to_string(),
        app_version: app.package_info().version.to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
    }
}

fn clamp(value: &str, limit: usize) -> String {
    value.chars().take(limit).collect()
}

#[tauri::command]
pub fn diagnostics_log(
    level: String,
    message: String,
    context: Option<String>,
) -> Result<(), String> {
    let level = match level.as_str() {
        "error" | "warn" | "info" | "debug" => level,
        _ => "info".to_string(),
    };
    let message = clamp(&message, 4000);
    match context {
        Some(context) => log(
            &level,
            &format!("{message} | context: {}", clamp(&context, 4000)),
        ),
        None => log(&level, &message),
    }
    Ok(())
}

fn read_tail(path: &Path) -> Option<(Vec<u8>, bool)> {
    let bytes = fs::read(path).ok()?;
    if bytes.len() > BUNDLE_FILE_LIMIT {
        Some((bytes[bytes.len() - BUNDLE_FILE_LIMIT..].to_vec(), true))
    } else {
        Some((bytes, false))
    }
}

fn add_log(
    zip: &mut ZipWriter<File>,
    name: &str,
    path: &Path,
    options: SimpleFileOptions,
) -> Result<(), String> {
    let Some((bytes, truncated)) = read_tail(path) else {
        return Ok(());
    };
    zip.start_file(name, options)
        .map_err(|error| format!("zip {name}: {error}"))?;
    if truncated {
        zip.write_all(b"[...truncated to the last 1 MiB...]\n")
            .map_err(|error| format!("zip {name}: {error}"))?;
    }
    zip.write_all(&bytes)
        .map_err(|error| format!("zip {name}: {error}"))
}

fn add_text(
    zip: &mut ZipWriter<File>,
    name: &str,
    text: &str,
    options: SimpleFileOptions,
) -> Result<(), String> {
    zip.start_file(name, options)
        .map_err(|error| format!("zip {name}: {error}"))?;
    zip.write_all(text.as_bytes())
        .map_err(|error| format!("zip {name}: {error}"))
}

/// Reads `generation.json` and removes provider API keys before zipping it.
/// The file should already be key-free, but legacy plaintext files must never
/// leak into a diagnostics bundle.
fn sanitized_settings(path: &Path) -> Option<String> {
    let raw = fs::read_to_string(path).ok()?;
    let mut value: serde_json::Value = serde_json::from_str(&raw).ok()?;
    for section in ["llm", "tts"] {
        if let Some(object) = value.get_mut(section).and_then(|item| item.as_object_mut()) {
            object.remove("apiKey");
            object.remove("api_key");
        }
    }
    serde_json::to_string_pretty(&value).ok()
}

fn build_summary<R: tauri::Runtime>(app: &tauri::AppHandle<R>, data_dir: &Path) -> String {
    let settings = crate::settings::read_from(&data_dir.join("generation.json"));
    let recent = fs::read_to_string(data_dir.join("recent-projects.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<Vec<serde_json::Value>>(&text).ok())
        .map(|entries| entries.len())
        .unwrap_or(0);

    format!(
        "AI Game Maker diagnostics\n\
         \n\
         generated: {generated}\n\
         app version: {version}\n\
         identifier: {identifier}\n\
         os: {os} {arch}\n\
         recent projects: {recent}\n\
         \n\
         generation baseUrl: {base_url}\n\
         autoStartSidecar: {auto_start}\n\
         llm provider: {llm}\n\
         image provider: {image}\n\
         tts provider: {tts}\n\
         \n\
         API keys live in the macOS keychain and are not included in this bundle.\n\
         Project contents are not included.\n",
        generated = now_iso(),
        version = app.package_info().version,
        identifier = app.config().identifier,
        os = std::env::consts::OS,
        arch = std::env::consts::ARCH,
        recent = recent,
        base_url = settings.base_url,
        auto_start = settings.auto_start_sidecar,
        llm = settings.llm.provider,
        image = settings.image.provider,
        tts = settings.tts.provider,
    )
}

fn write_bundle(data_dir: &Path, destination: &Path, summary: &str) -> Result<PathBuf, String> {
    let mut destination = destination.to_path_buf();
    if destination.extension().and_then(|value| value.to_str()) != Some("zip") {
        destination.set_extension("zip");
    }
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("create {}: {error}", parent.display()))?;
    }

    let file = File::create(&destination)
        .map_err(|error| format!("create {}: {error}", destination.display()))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    zip.start_file("diagnostics.txt", options)
        .map_err(|error| format!("zip diagnostics.txt: {error}"))?;
    zip.write_all(summary.as_bytes())
        .map_err(|error| format!("zip diagnostics.txt: {error}"))?;

    let logs = data_dir.join(LOG_DIR);
    add_log(&mut zip, "logs/studio.log", &logs.join(LOG_FILE), options)?;
    for index in 1..MAX_LOG_FILES {
        add_log(
            &mut zip,
            &format!("logs/studio.log.{index}"),
            &logs.join(format!("{LOG_FILE}.{index}")),
            options,
        )?;
    }
    add_log(
        &mut zip,
        "logs/gen-sidecar.log",
        &data_dir.join("gen-sidecar.log"),
        options,
    )?;
    if let Some(settings) = sanitized_settings(&data_dir.join("generation.json")) {
        add_text(&mut zip, "settings/generation.json", &settings, options)?;
    }

    zip.finish()
        .map_err(|error| format!("finish {}: {error}", destination.display()))?;
    Ok(destination)
}

#[tauri::command]
pub fn diagnostics_export<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    destination: String,
) -> Result<String, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("resolve app data: {error}"))?;
    let summary = build_summary(&app, &data_dir);
    let path = write_bundle(&data_dir, Path::new(&destination), &summary)?;
    log(
        "info",
        &format!("diagnostics bundle written to {}", path.display()),
    );
    Ok(path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "aigm-diagnostics-{tag}-{}-{}",
            std::process::id(),
            crate::project_files::unix_millis()
        ));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn appends_and_rotates_logs() {
        let dir = temp_dir("rotate");
        let path = dir.join(LOG_FILE);
        fs::write(&path, "x".repeat(MAX_LOG_BYTES as usize + 1)).expect("seed");
        append_line(&path, "after").expect("append");
        assert!(path.is_file());
        assert!(PathBuf::from(format!("{}.1", path.display())).is_file());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn writes_a_bundle_without_secrets() {
        let dir = temp_dir("bundle");
        fs::create_dir_all(dir.join(LOG_DIR)).expect("logs");
        fs::write(dir.join(LOG_DIR).join(LOG_FILE), "studio log line\n").expect("log");
        fs::write(dir.join("gen-sidecar.log"), "sidecar line\n").expect("sidecar");
        fs::write(
            dir.join("generation.json"),
            r#"{"llm":{"provider":"auto","apiKey":"sk-llm-secret"},"tts":{"provider":"auto","apiKey":"sk-tts-secret"}}"#,
        )
        .expect("settings");

        let destination = dir.join("out");
        let path = write_bundle(&dir, &destination, "summary line\n").expect("bundle");
        assert_eq!(
            path.extension().and_then(|value| value.to_str()),
            Some("zip")
        );

        let file = File::open(&path).expect("open zip");
        let mut archive = zip::ZipArchive::new(file).expect("zip archive");
        assert!(archive.by_name("diagnostics.txt").is_ok());
        assert!(archive.by_name("logs/studio.log").is_ok());
        assert!(archive.by_name("logs/gen-sidecar.log").is_ok());
        assert!(archive.by_name("settings/generation.json").is_ok());
        assert!(archive.by_name("logs/studio.log.1").is_err());

        let mut settings = String::new();
        std::io::Read::read_to_string(
            &mut archive
                .by_name("settings/generation.json")
                .expect("settings"),
            &mut settings,
        )
        .expect("read settings");
        assert!(!settings.contains("sk-llm-secret"));
        assert!(!settings.contains("sk-tts-secret"));
        assert!(settings.contains("\"provider\": \"auto\""));
        fs::remove_dir_all(&dir).ok();
    }
}
