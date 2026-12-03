use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use tauri::Manager;

use crate::project_files::unix_millis;

fn sanitize_slug(name: &str) -> String {
    let mut slug = String::new();
    let mut last_dash = false;
    for character in name.chars() {
        if character.is_ascii_alphanumeric() {
            slug.push(character.to_ascii_lowercase());
            last_dash = false;
        } else if (character.is_whitespace() || character == '-' || character == '_') && !last_dash
        {
            slug.push('-');
            last_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "game".to_string()
    } else {
        trimmed
    }
}

fn write_export(dir: &Path, name: &str, html: &str) -> Result<PathBuf, String> {
    if html.trim().is_empty() {
        return Err("refusing to export an empty html bundle".to_string());
    }
    if !html.contains("aigm-project") {
        return Err("export html is missing the embedded project payload".to_string());
    }

    fs::create_dir_all(dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
    let file = dir.join(format!("{}-{}.html", sanitize_slug(name), unix_millis()));
    let temp = PathBuf::from(format!("{}.tmp-{}", file.display(), std::process::id()));
    fs::write(&temp, html.as_bytes())
        .map_err(|error| format!("write {}: {error}", temp.display()))?;
    fs::rename(&temp, &file).map_err(|error| format!("rename {}: {error}", file.display()))?;
    Ok(file)
}

pub(crate) fn open_path(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(target_os = "windows")]
    let opener = "explorer";
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let opener = "xdg-open";

    Command::new(opener)
        .arg(path)
        .spawn()
        .map_err(|error| format!("open {}: {error}", path.display()))?;
    Ok(())
}

#[tauri::command]
pub fn export_project(app: tauri::AppHandle, html: String, name: String) -> Result<String, String> {
    let dir = app
        .path()
        .document_dir()
        .map_err(|error| error.to_string())?
        .join("AI Game Maker");
    let path = write_export(&dir, &name, &html)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn open_export(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let dir = app
        .path()
        .document_dir()
        .map_err(|error| error.to_string())?
        .join("AI Game Maker");
    let resolved = fs::canonicalize(&path).map_err(|error| format!("resolve export: {error}"))?;
    let allowed = fs::canonicalize(&dir).map_err(|error| format!("resolve exports: {error}"))?;
    if !resolved.starts_with(&allowed) {
        return Err("refusing to open a file outside the export directory".to_string());
    }
    open_path(&resolved)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "aigm-export-{tag}-{}-{}",
            std::process::id(),
            unix_millis()
        ));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn slugifies_names() {
        assert_eq!(sanitize_slug("별빛 우체국"), "game");
        assert_eq!(sanitize_slug("My Game 2"), "my-game-2");
        assert_eq!(sanitize_slug("__"), "game");
    }

    #[test]
    fn writes_a_single_html_file() {
        let dir = temp_dir("write");
        let html = r#"<script id="aigm-project" type="application/json">{}</script>"#;
        let path = write_export(&dir, "Demo Game", html).expect("write");
        assert!(path.is_file());
        assert_eq!(fs::read_to_string(&path).expect("read"), html);
        assert!(path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("")
            .starts_with("demo-game-"));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rejects_empty_or_invalid_html() {
        let dir = temp_dir("invalid");
        assert!(write_export(&dir, "x", "").is_err());
        assert!(write_export(&dir, "x", "<html></html>").is_err());
        fs::remove_dir_all(&dir).ok();
    }
}
