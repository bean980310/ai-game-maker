use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::Manager;

const MAX_FILES: usize = 100;
const HISTORY_FILE: &str = "history.json";
const SNAPSHOT_FILE: &str = "snapshots.json";
const MAX_HISTORY: usize = 50;
const MAX_SNAPSHOTS: usize = 20;
const MAX_FILE_BYTES: u64 = 256 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestFile {
    pub file: String,
    pub content: Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestError {
    pub file: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryRecord {
    pub at: u64,
    pub action: String,
    pub file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous: Option<Value>,
    #[serde(default)]
    pub restorable: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryComparison {
    pub before: Option<Value>,
    pub after: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotFile {
    pub file: String,
    pub content: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotRecord {
    pub at: u64,
    pub label: String,
    pub files: Vec<SnapshotFile>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ManifestScan {
    pub files: Vec<ManifestFile>,
    pub errors: Vec<ManifestError>,
}

pub(crate) fn extensions_dir<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("extensions"))
}

fn history_path(dir: &Path) -> PathBuf {
    dir.join(HISTORY_FILE)
}

fn read_history(dir: &Path) -> Vec<HistoryRecord> {
    let Ok(text) = fs::read_to_string(history_path(dir)) else {
        return Vec::new();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

fn read_manifest_value(path: &Path) -> Option<Value> {
    let text = fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn append_history(
    dir: &Path,
    action: &str,
    file: &str,
    previous: Option<Value>,
) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
    let mut records = read_history(dir);
    let mut at = crate::project_files::unix_millis();
    while records.iter().any(|entry| entry.at == at) {
        at = at.saturating_add(1);
    }
    records.insert(
        0,
        HistoryRecord {
            at,
            action: action.to_string(),
            file: file.to_string(),
            previous,
            restorable: true,
        },
    );
    records.truncate(MAX_HISTORY);
    let text = serde_json::to_string_pretty(&records)
        .map_err(|error| format!("serialize history: {error}"))?;
    fs::write(history_path(dir), text).map_err(|error| format!("write history: {error}"))
}

fn snapshot_path(dir: &Path) -> PathBuf {
    dir.join(SNAPSHOT_FILE)
}

fn read_snapshots(dir: &Path) -> Vec<SnapshotRecord> {
    let Ok(text) = fs::read_to_string(snapshot_path(dir)) else {
        return Vec::new();
    };
    serde_json::from_str(&text).unwrap_or_default()
}

fn write_snapshots(dir: &Path, records: &[SnapshotRecord]) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
    let text = serde_json::to_string_pretty(records)
        .map_err(|error| format!("serialize snapshots: {error}"))?;
    fs::write(snapshot_path(dir), text).map_err(|error| format!("write snapshots: {error}"))
}

fn capture_snapshot(dir: &Path, label: &str) -> Result<SnapshotRecord, String> {
    let scan = scan_dir(dir)?;
    let mut files: Vec<SnapshotFile> = scan
        .files
        .into_iter()
        .map(|file| SnapshotFile {
            file: file.file,
            content: file.content,
        })
        .collect();
    files.sort_by(|left, right| left.file.cmp(&right.file));

    let mut records = read_snapshots(dir);
    let mut at = crate::project_files::unix_millis();
    while records.iter().any(|entry| entry.at == at) {
        at = at.saturating_add(1);
    }
    let trimmed = label.trim();
    let label = if trimmed.is_empty() {
        format!("snapshot-{at}")
    } else {
        trimmed.chars().take(80).collect()
    };
    let record = SnapshotRecord { at, label, files };
    records.insert(0, record.clone());
    records.truncate(MAX_SNAPSHOTS);
    write_snapshots(dir, &records)?;
    Ok(record)
}

fn restore_snapshot(dir: &Path, at: u64) -> Result<usize, String> {
    let records = read_snapshots(dir);
    let record = records
        .iter()
        .find(|entry| entry.at == at)
        .ok_or_else(|| format!("snapshot not found: {at}"))?;
    let current = scan_dir(dir)?;
    let mut changed = 0usize;

    for snapshot in &record.files {
        validate_manifest_file_name(&snapshot.file)?;
        let target = dir.join(&snapshot.file);
        let previous = read_manifest_value(&target);
        if previous.as_ref() == Some(&snapshot.content) {
            continue;
        }
        let text = serde_json::to_string_pretty(&snapshot.content)
            .map_err(|error| format!("serialize manifest: {error}"))?;
        fs::create_dir_all(dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
        fs::write(&target, text)
            .map_err(|error| format!("write {}: {error}", target.display()))?;
        append_history(dir, "snapshot", &snapshot.file, previous)?;
        changed += 1;
    }

    for current_file in current.files {
        if record.files.iter().any(|entry| entry.file == current_file.file) {
            continue;
        }
        let target = dir.join(&current_file.file);
        if target.is_file() {
            fs::remove_file(&target)
                .map_err(|error| format!("delete {}: {error}", target.display()))?;
        }
        append_history(dir, "snapshot", &current_file.file, Some(current_file.content))?;
        changed += 1;
    }

    Ok(changed)
}

fn delete_snapshot(dir: &Path, at: u64) -> Result<(), String> {
    let mut records = read_snapshots(dir);
    let before = records.len();
    records.retain(|entry| entry.at != at);
    if records.len() == before {
        return Err(format!("snapshot not found: {at}"));
    }
    write_snapshots(dir, &records)
}

fn scan_dir(dir: &Path) -> Result<ManifestScan, String> {
    fs::create_dir_all(dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
    let mut entries: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(|error| format!("read {}: {error}", dir.display()))?
        .filter_map(|entry| entry.ok().map(|entry| entry.path()))
        .filter(|path| {
            path.is_file()
                && path.extension().and_then(|value| value.to_str()) == Some("json")
                && path.file_name().and_then(|value| value.to_str()) != Some(HISTORY_FILE)
                && path.file_name().and_then(|value| value.to_str()) != Some(SNAPSHOT_FILE)
        })
        .collect();
    entries.sort();

    let mut files = Vec::new();
    let mut errors = Vec::new();
    for path in entries.into_iter().take(MAX_FILES) {
        let file = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("unknown.json")
            .to_string();
        if fs::metadata(&path)
            .map(|meta| meta.len() > MAX_FILE_BYTES)
            .unwrap_or(false)
        {
            errors.push(ManifestError {
                file,
                error: format!("manifest is larger than {MAX_FILE_BYTES} bytes"),
            });
            continue;
        }
        let text = match fs::read_to_string(&path) {
            Ok(text) => text,
            Err(error) => {
                errors.push(ManifestError {
                    file,
                    error: format!("read failed: {error}"),
                });
                continue;
            }
        };
        match serde_json::from_str::<Value>(&text) {
            Ok(content) => files.push(ManifestFile { file, content }),
            Err(error) => errors.push(ManifestError {
                file,
                error: format!("invalid JSON: {error}"),
            }),
        }
    }

    Ok(ManifestScan { files, errors })
}

fn sanitize_manifest_name(name: &str) -> String {
    let stem = name.trim_end_matches(".json").trim();
    let mut out = String::new();
    for character in stem.chars() {
        if character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-') {
            out.push(character.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches(['-', '.']).to_string();
    let base = if trimmed.is_empty() {
        "extension".to_string()
    } else {
        trimmed.chars().take(60).collect()
    };
    format!("{base}.json")
}

fn validate_manifest_file_name(file: &str) -> Result<(), String> {
    if file.is_empty() || file.contains('/') || file.contains('\\') || !file.ends_with(".json") {
        return Err(format!("invalid manifest file name: {file}"));
    }
    Ok(())
}

fn import_manifest(source: &Path, dir: &Path, overwrite: Option<&str>) -> Result<String, String> {
    if !source.is_file() {
        return Err(format!("manifest not found: {}", source.display()));
    }
    if source.extension().and_then(|value| value.to_str()) != Some("json") {
        return Err("manifest must be a .json file".to_string());
    }
    if fs::metadata(source)
        .map(|meta| meta.len() > MAX_FILE_BYTES)
        .unwrap_or(false)
    {
        return Err(format!("manifest is larger than {MAX_FILE_BYTES} bytes"));
    }
    let text = fs::read_to_string(source)
        .map_err(|error| format!("read {}: {error}", source.display()))?;
    serde_json::from_str::<Value>(&text).map_err(|error| format!("invalid JSON: {error}"))?;

    fs::create_dir_all(dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
    let name = source
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("extension.json");
    let target = if let Some(existing) = overwrite {
        validate_manifest_file_name(existing)?;
        let target = dir.join(existing);
        if !target.is_file() {
            return Err(format!("manifest not found: {existing}"));
        }
        target
    } else {
        let safe = sanitize_manifest_name(name);
        let stem = safe.trim_end_matches(".json").to_string();
        let mut target = dir.join(&safe);
        let mut index = 2;
        while target.exists() {
            target = dir.join(format!("{stem}-{index}.json"));
            index += 1;
        }
        target
    };
    fs::write(&target, text).map_err(|error| format!("write {}: {error}", target.display()))?;
    Ok(target
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("extension.json")
        .to_string())
}

#[tauri::command]
pub fn extensions_import<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    source: String,
    overwrite: Option<String>,
) -> Result<String, String> {
    let dir = extensions_dir(&app)?;
    let action = if overwrite.is_some() {
        "replace"
    } else {
        "import"
    };
    let previous = overwrite
        .as_deref()
        .and_then(|file| read_manifest_value(&dir.join(file)));
    let file = import_manifest(Path::new(&source), &dir, overwrite.as_deref())?;
    append_history(&dir, action, &file, previous)?;
    crate::diagnostics::log("info", &format!("imported extension manifest {file}"));
    Ok(file)
}

fn delete_manifest(dir: &Path, file: &str) -> Result<(), String> {
    validate_manifest_file_name(file)?;
    let target = dir.join(file);
    if !target.is_file() {
        return Err(format!("manifest not found: {file}"));
    }
    let dir =
        fs::canonicalize(dir).map_err(|error| format!("resolve {}: {error}", dir.display()))?;
    let target = fs::canonicalize(&target)
        .map_err(|error| format!("resolve {}: {error}", target.display()))?;
    if !target.starts_with(&dir) {
        return Err("refusing to delete a file outside the extensions directory".to_string());
    }
    fs::remove_file(&target).map_err(|error| format!("delete {}: {error}", target.display()))
}

#[tauri::command]
pub fn extensions_delete<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    file: String,
) -> Result<(), String> {
    let dir = extensions_dir(&app)?;
    let previous = read_manifest_value(&dir.join(&file));
    delete_manifest(&dir, &file)?;
    append_history(&dir, "delete", &file, previous)?;
    crate::diagnostics::log("info", &format!("deleted extension manifest {file}"));
    Ok(())
}

fn restore_history(dir: &Path, at: u64) -> Result<String, String> {
    let records = read_history(dir);
    let record = records
        .iter()
        .find(|entry| entry.at == at)
        .ok_or_else(|| format!("history entry not found: {at}"))?;
    if !record.restorable {
        return Err("this history entry cannot be restored".to_string());
    }
    validate_manifest_file_name(&record.file)?;
    let target = dir.join(&record.file);
    let current = read_manifest_value(&target);
    match record.previous.clone() {
        Some(previous) => {
            let text = serde_json::to_string_pretty(&previous)
                .map_err(|error| format!("serialize manifest: {error}"))?;
            fs::create_dir_all(dir)
                .map_err(|error| format!("create {}: {error}", dir.display()))?;
            fs::write(&target, text)
                .map_err(|error| format!("write {}: {error}", target.display()))?;
        }
        None => {
            if target.is_file() {
                fs::remove_file(&target)
                    .map_err(|error| format!("delete {}: {error}", target.display()))?;
            }
        }
    }
    append_history(dir, "restore", &record.file, current)?;
    Ok(record.file.clone())
}

#[tauri::command]
pub fn extensions_restore<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    at: u64,
) -> Result<String, String> {
    let dir = extensions_dir(&app)?;
    let file = restore_history(&dir, at)?;
    crate::diagnostics::log("info", &format!("restored extension manifest {file}"));
    Ok(file)
}

fn compare_history(dir: &Path, at: u64) -> Result<HistoryComparison, String> {
    let records = read_history(dir);
    let record = records
        .iter()
        .find(|entry| entry.at == at)
        .ok_or_else(|| format!("history entry not found: {at}"))?;
    validate_manifest_file_name(&record.file)?;
    Ok(HistoryComparison {
        before: record.previous.clone(),
        after: read_manifest_value(&dir.join(&record.file)),
    })
}

#[tauri::command]
pub fn extensions_compare<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    at: u64,
) -> Result<HistoryComparison, String> {
    let dir = extensions_dir(&app)?;
    compare_history(&dir, at)
}

#[tauri::command]
pub fn extensions_history<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<Vec<HistoryRecord>, String> {
    let dir = extensions_dir(&app)?;
    Ok(read_history(&dir))
}

#[tauri::command]
pub fn extensions_snapshot<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    label: String,
) -> Result<SnapshotRecord, String> {
    let dir = extensions_dir(&app)?;
    let record = capture_snapshot(&dir, &label)?;
    crate::diagnostics::log(
        "info",
        &format!(
            "captured extension snapshot {} ({} files)",
            record.at,
            record.files.len()
        ),
    );
    Ok(record)
}

#[tauri::command]
pub fn extensions_snapshots<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<Vec<SnapshotRecord>, String> {
    let dir = extensions_dir(&app)?;
    Ok(read_snapshots(&dir))
}

#[tauri::command]
pub fn extensions_restore_snapshot<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    at: u64,
) -> Result<usize, String> {
    let dir = extensions_dir(&app)?;
    let changed = restore_snapshot(&dir, at)?;
    crate::diagnostics::log(
        "info",
        &format!("restored extension snapshot {at} ({changed} files changed)"),
    );
    Ok(changed)
}

#[tauri::command]
pub fn extensions_delete_snapshot<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    at: u64,
) -> Result<(), String> {
    let dir = extensions_dir(&app)?;
    delete_snapshot(&dir, at)?;
    crate::diagnostics::log("info", &format!("deleted extension snapshot {at}"));
    Ok(())
}

#[tauri::command]
pub fn extensions_scan<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
) -> Result<ManifestScan, String> {
    let dir = extensions_dir(&app)?;
    let scan = scan_dir(&dir)?;
    crate::diagnostics::log(
        "info",
        &format!(
            "scanned {} extension manifests ({} errors)",
            scan.files.len(),
            scan.errors.len()
        ),
    );
    Ok(scan)
}

#[tauri::command]
pub fn extensions_open_dir<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Result<(), String> {
    let dir = extensions_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
    crate::export::open_path(&dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_files::unix_millis;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "aigm-extensions-{tag}-{}-{}",
            std::process::id(),
            unix_millis()
        ));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn scans_json_manifests_and_reports_errors() {
        let dir = temp_dir("scan");
        fs::write(dir.join("valid.json"), r#"{"id":"kit","name":"Kit"}"#).expect("valid");
        fs::write(dir.join("broken.json"), "{ nope").expect("broken");
        fs::write(dir.join("notes.txt"), "ignored").expect("txt");

        let scan = scan_dir(&dir).expect("scan");
        assert_eq!(scan.files.len(), 1);
        assert_eq!(scan.files[0].file, "valid.json");
        assert_eq!(scan.errors.len(), 1);
        assert_eq!(scan.errors[0].file, "broken.json");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn imports_manifests_and_avoids_overwrites() {
        let dir = temp_dir("import");
        let source = dir.join("source.json");
        fs::write(&source, r#"{"id":"kit","name":"Kit"}"#).expect("source");
        let first = import_manifest(&source, &dir.join("extensions"), None).expect("first");
        let second = import_manifest(&source, &dir.join("extensions"), None).expect("second");
        assert_eq!(first, "source.json");
        assert_ne!(second, first);
        assert!(dir.join("extensions").join("source.json").is_file());

        let replaced = import_manifest(&source, &dir.join("extensions"), Some("source.json"))
            .expect("overwrite");
        assert_eq!(replaced, "source.json");
        delete_manifest(&dir.join("extensions"), "source.json").expect("delete");
        assert!(!dir.join("extensions").join("source.json").exists());
        assert!(delete_manifest(&dir.join("extensions"), "../source.json").is_err());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rejects_invalid_imports() {
        let dir = temp_dir("import-bad");
        let source = dir.join("bad.json");
        fs::write(&source, "{ nope").expect("source");
        assert!(import_manifest(&source, &dir.join("extensions"), None).is_err());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn records_and_reads_history() {
        let dir = temp_dir("history");
        append_history(&dir, "import", "a.json", None).expect("first");
        append_history(&dir, "delete", "b.json", None).expect("second");
        let history = read_history(&dir);
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].action, "delete");
        assert_eq!(history[1].file, "a.json");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn restores_previous_manifest_content() {
        let dir = temp_dir("restore");
        let source = dir.join("source.json");
        fs::write(&source, r#"{"id":"v1"}"#).expect("v1");
        let file = import_manifest(&source, &dir, None).expect("import");
        append_history(&dir, "import", &file, None).expect("history");

        fs::write(&source, r#"{"id":"v2"}"#).expect("v2");
        let previous = read_manifest_value(&dir.join(&file));
        import_manifest(&source, &dir, Some(&file)).expect("replace");
        append_history(&dir, "replace", &file, previous).expect("history");

        let replace = read_history(&dir)
            .into_iter()
            .find(|entry| entry.action == "replace")
            .expect("replace entry");
        restore_history(&dir, replace.at).expect("restore");
        let value = read_manifest_value(&dir.join(&file)).expect("value");
        assert_eq!(value["id"], "v1");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn compares_before_and_after_manifests() {
        let dir = temp_dir("compare");
        let source = dir.join("source.json");
        fs::write(&source, r#"{"id":"v1","name":"one"}"#).expect("v1");
        let file = import_manifest(&source, &dir, None).expect("import");
        append_history(&dir, "import", &file, None).expect("history");

        fs::write(&source, r#"{"id":"v2","name":"two"}"#).expect("v2");
        let previous = read_manifest_value(&dir.join(&file));
        import_manifest(&source, &dir, Some(&file)).expect("replace");
        append_history(&dir, "replace", &file, previous).expect("history");

        let replace = read_history(&dir)
            .into_iter()
            .find(|entry| entry.action == "replace")
            .expect("entry");
        let comparison = compare_history(&dir, replace.at).expect("compare");
        assert_eq!(comparison.before.expect("before")["id"], "v1");
        assert_eq!(comparison.after.expect("after")["id"], "v2");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn captures_and_restores_whole_snapshots() {
        let dir = temp_dir("snapshot");
        fs::write(dir.join("a.json"), r#"{"id":"a1"}"#).expect("a1");
        fs::write(dir.join("b.json"), r#"{"id":"b1"}"#).expect("b1");

        let snapshot = capture_snapshot(&dir, "before edits").expect("capture");
        assert_eq!(snapshot.label, "before edits");
        assert_eq!(snapshot.files.len(), 2);

        fs::write(dir.join("a.json"), r#"{"id":"a2"}"#).expect("a2");
        fs::remove_file(dir.join("b.json")).expect("remove b");
        fs::write(dir.join("c.json"), r#"{"id":"c1"}"#).expect("c1");

        let changed = restore_snapshot(&dir, snapshot.at).expect("restore");
        assert_eq!(changed, 3);
        let a = read_manifest_value(&dir.join("a.json")).expect("a");
        assert_eq!(a["id"], "a1");
        let b = read_manifest_value(&dir.join("b.json")).expect("b");
        assert_eq!(b["id"], "b1");
        assert!(!dir.join("c.json").exists());

        let history = read_history(&dir);
        assert!(history.iter().any(|entry| entry.action == "snapshot"));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn lists_and_deletes_snapshots() {
        let dir = temp_dir("snapshot-list");
        fs::write(dir.join("a.json"), r#"{"id":"a"}"#).expect("a");
        let first = capture_snapshot(&dir, "").expect("first");
        let second = capture_snapshot(&dir, "second").expect("second");
        assert_eq!(read_snapshots(&dir).len(), 2);
        assert!(first.label.starts_with("snapshot-"));

        delete_snapshot(&dir, first.at).expect("delete");
        let remaining = read_snapshots(&dir);
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].at, second.at);
        assert!(delete_snapshot(&dir, first.at).is_err());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rejects_oversized_manifests() {
        let dir = temp_dir("large");
        fs::write(
            dir.join("large.json"),
            "x".repeat((MAX_FILE_BYTES + 1) as usize),
        )
        .expect("large");
        let scan = scan_dir(&dir).expect("scan");
        assert!(scan.files.is_empty());
        assert_eq!(scan.errors.len(), 1);
        fs::remove_dir_all(&dir).ok();
    }
}
