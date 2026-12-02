use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::Manager;

// ---------------------------------------------------------------------------
// Project file layer
//
// Rust intentionally knows nothing about the game schema. It moves a flat map
// of relative path -> UTF-8 JSON and keeps every write atomic. The TS side
// (`@aigm/project`) owns composition and validation.
// ---------------------------------------------------------------------------

pub(crate) const PROJECT_FILE: &str = "project.json";
const ALLOWED_PREFIXES: [&str; 3] = ["entities/", "flows/", "assets/"];

pub(crate) fn unix_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

pub(crate) fn validate_root(root: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(root);
    if !path.is_absolute() {
        return Err(format!("project root must be an absolute path: {root}"));
    }
    Ok(path)
}

pub(crate) fn validate_relative(rel: &str) -> Result<(), String> {
    if rel.is_empty() || rel.contains('\\') {
        return Err(format!("invalid project file path: {rel}"));
    }
    if Path::new(rel).is_absolute() {
        return Err(format!("project file path must be relative: {rel}"));
    }
    for component in Path::new(rel).components() {
        if !matches!(component, Component::Normal(_)) {
            return Err(format!("project file path escapes the project root: {rel}"));
        }
    }
    if rel == PROJECT_FILE
        || ALLOWED_PREFIXES
            .iter()
            .any(|prefix| rel.starts_with(prefix))
    {
        Ok(())
    } else {
        Err(format!("unsupported project file path: {rel}"))
    }
}

pub(crate) fn validate_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 128 {
        return Err(format!("invalid id: {id}"));
    }
    let mut chars = id.chars();
    let first = chars.next().ok_or_else(|| "empty id".to_string())?;
    if !first.is_ascii_alphanumeric() {
        return Err(format!("id must start with a letter or digit: {id}"));
    }
    if !chars.all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-') {
        return Err(format!("id contains unsupported characters: {id}"));
    }
    Ok(())
}

fn read_text(path: &Path) -> Result<String, String> {
    fs::read_to_string(path).map_err(|error| format!("read {}: {error}", path.display()))
}

/// Writes each file atomically. `project.json` is written last so an
/// interrupted save never advertises half-written entities.
fn write_project_files(root: &Path, files: &BTreeMap<String, String>) -> Result<(), String> {
    if !files.contains_key(PROJECT_FILE) {
        return Err(format!(
            "refusing to write a project without {PROJECT_FILE}"
        ));
    }

    let mut ordered: Vec<(&String, &String)> = files.iter().collect();
    ordered.sort_by_key(|(rel, _)| u8::from(rel.as_str() == PROJECT_FILE));

    for (rel, contents) in ordered {
        validate_relative(rel)?;
        let target = root.join(rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("create {}: {error}", parent.display()))?;
        }
        if target.is_file() {
            let backup = PathBuf::from(format!("{}.bak", target.display()));
            fs::copy(&target, &backup)
                .map_err(|error| format!("backup {}: {error}", target.display()))?;
        }
        let temp = PathBuf::from(format!("{}.tmp-{}", target.display(), std::process::id()));
        fs::write(&temp, contents.as_bytes())
            .map_err(|error| format!("write {}: {error}", temp.display()))?;
        fs::rename(&temp, &target)
            .map_err(|error| format!("rename {}: {error}", target.display()))?;
    }
    Ok(())
}

fn read_project_files(root: &Path) -> Result<BTreeMap<String, String>, String> {
    let project_path = root.join(PROJECT_FILE);
    if !project_path.is_file() {
        return Err(format!("{PROJECT_FILE} not found in {}", root.display()));
    }

    let mut files = BTreeMap::new();
    files.insert(PROJECT_FILE.to_string(), read_text(&project_path)?);

    for (dir, prefix) in [("entities", "entities/"), ("flows", "flows/")] {
        let dir_path = root.join(dir);
        if !dir_path.is_dir() {
            continue;
        }
        let mut entries: Vec<PathBuf> = fs::read_dir(&dir_path)
            .map_err(|error| format!("read {}: {error}", dir_path.display()))?
            .filter_map(|entry| entry.ok().map(|entry| entry.path()))
            .filter(|path| {
                path.is_file()
                    && path
                        .extension()
                        .is_some_and(|extension| extension == "json")
            })
            .collect();
        entries.sort();

        for path in entries {
            let name = path
                .file_name()
                .and_then(|name| name.to_str())
                .ok_or_else(|| format!("non-UTF-8 file name in {}", dir_path.display()))?;
            let rel = format!("{prefix}{name}");
            validate_relative(&rel)?;
            files.insert(rel, read_text(&path)?);
        }
    }

    let manifest = root.join("assets/manifest.json");
    if manifest.is_file() {
        files.insert("assets/manifest.json".to_string(), read_text(&manifest)?);
    }

    Ok(files)
}

#[tauri::command]
pub fn project_default_root(app: tauri::AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("projects")
        .join("demo");
    fs::create_dir_all(&dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn project_exists(root: String) -> Result<bool, String> {
    let root = validate_root(&root)?;
    Ok(root.join(PROJECT_FILE).is_file())
}

#[tauri::command]
pub fn project_read(root: String) -> Result<BTreeMap<String, String>, String> {
    let root = validate_root(&root)?;
    read_project_files(&root)
}

#[tauri::command]
pub fn project_write(root: String, files: BTreeMap<String, String>) -> Result<(), String> {
    let root = validate_root(&root)?;
    fs::create_dir_all(&root).map_err(|error| format!("create {}: {error}", root.display()))?;
    write_project_files(&root, &files)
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

    fn sample_files() -> BTreeMap<String, String> {
        let mut files = BTreeMap::new();
        files.insert(
            "project.json".to_string(),
            r#"{"meta":{"id":"demo"}}"#.to_string(),
        );
        files.insert(
            "entities/char-lina.json".to_string(),
            r#"{"id":"char-lina"}"#.to_string(),
        );
        files.insert(
            "assets/manifest.json".to_string(),
            r#"{"assets":[]}"#.to_string(),
        );
        files
    }

    #[test]
    fn round_trips_the_file_map() {
        let root = temp_root("roundtrip");
        let files = sample_files();
        write_project_files(&root, &files).expect("write");
        let read = read_project_files(&root).expect("read");
        assert_eq!(read, files);
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn backs_up_the_previous_revision() {
        let root = temp_root("backup");
        let mut files = sample_files();
        write_project_files(&root, &files).expect("first write");

        files.insert(
            "project.json".to_string(),
            r#"{"meta":{"id":"demo","revision":2}}"#.to_string(),
        );
        write_project_files(&root, &files).expect("second write");

        let backup = fs::read_to_string(root.join("project.json.bak")).expect("backup");
        assert!(backup.contains(r#""id":"demo""#));
        assert!(!backup.contains("revision"));
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn rejects_path_traversal_and_unknown_paths() {
        assert!(validate_relative("../evil.json").is_err());
        assert!(validate_relative("entities/../../evil.json").is_err());
        assert!(validate_relative("/etc/passwd").is_err());
        assert!(validate_relative("secrets.json").is_err());
        assert!(validate_relative("entities\\evil.json").is_err());
        assert!(validate_relative("entities/ok.json").is_ok());
        assert!(validate_relative("assets/manifest.json").is_ok());
    }

    #[test]
    fn validates_asset_ids() {
        assert!(validate_id("asset-1").is_ok());
        assert!(validate_id("asset_gen.2").is_ok());
        assert!(validate_id("../evil").is_err());
        assert!(validate_id("").is_err());
        assert!(validate_id("a/b").is_err());
    }

    #[test]
    fn refuses_to_write_without_manifest() {
        let root = temp_root("nomanifest");
        let mut files = BTreeMap::new();
        files.insert("entities/a.json".to_string(), "{}".to_string());
        assert!(write_project_files(&root, &files).is_err());
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn missing_manifest_is_an_error() {
        let root = temp_root("missing");
        assert!(read_project_files(&root).is_err());
        fs::remove_dir_all(&root).ok();
    }
}
