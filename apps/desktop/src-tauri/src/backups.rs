use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::project_files::{force_backup, validate_id, validate_root, BACKUP_DIR, PROJECT_FILE};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub id: String,
    pub created_at: u64,
    pub files: usize,
    pub bytes: u64,
}

struct Snapshot {
    project: Vec<u8>,
    entities: Vec<(String, Vec<u8>)>,
    flows: Vec<(String, Vec<u8>)>,
    manifest: Option<Vec<u8>>,
}

fn backup_root(root: &Path) -> PathBuf {
    root.join(BACKUP_DIR)
}

fn dir_stats(dir: &Path) -> (usize, u64) {
    let mut files = 0;
    let mut bytes = 0;
    let Ok(entries) = fs::read_dir(dir) else {
        return (0, 0);
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            let (nested_files, nested_bytes) = dir_stats(&path);
            files += nested_files;
            bytes += nested_bytes;
        } else if file_type.is_file() {
            files += 1;
            bytes += entry.metadata().map(|meta| meta.len()).unwrap_or(0);
        }
    }
    (files, bytes)
}

pub(crate) fn list_backups(root: &Path) -> Result<Vec<BackupInfo>, String> {
    let dir = backup_root(root);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut backups = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|error| format!("read {}: {error}", dir.display()))? {
        let entry = entry.map_err(|error| format!("read entry: {error}"))?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };
        let Ok(created_at) = name.parse::<u64>() else {
            continue;
        };
        if !path.join(PROJECT_FILE).is_file() {
            continue;
        }
        let (files, bytes) = dir_stats(&path);
        backups.push(BackupInfo {
            id: name.to_string(),
            created_at,
            files,
            bytes,
        });
    }
    backups.sort_by_key(|backup| std::cmp::Reverse(backup.created_at));
    Ok(backups)
}

fn read_json_entries(dir: &Path) -> Result<Vec<(String, Vec<u8>)>, String> {
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut entries = Vec::new();
    for entry in fs::read_dir(dir).map_err(|error| format!("read {}: {error}", dir.display()))? {
        let entry = entry.map_err(|error| format!("read entry: {error}"))?;
        let path = entry.path();
        if !path.is_file() || path.extension().and_then(|value| value.to_str()) != Some("json") {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|value| value.to_str()) else {
            continue;
        };
        validate_id(stem)?;
        entries.push((
            path.file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string(),
            fs::read(&path).map_err(|error| format!("read {}: {error}", path.display()))?,
        ));
    }
    Ok(entries)
}

fn read_snapshot(source: &Path) -> Result<Snapshot, String> {
    let project = fs::read(source.join(PROJECT_FILE))
        .map_err(|error| format!("read {}: {error}", source.display()))?;
    let manifest_path = source.join("assets/manifest.json");
    Ok(Snapshot {
        project,
        entities: read_json_entries(&source.join("entities"))?,
        flows: read_json_entries(&source.join("flows"))?,
        manifest: if manifest_path.is_file() {
            Some(
                fs::read(&manifest_path)
                    .map_err(|error| format!("read {}: {error}", manifest_path.display()))?,
            )
        } else {
            None
        },
    })
}

fn write_json_entries(dir: &Path, entries: &[(String, Vec<u8>)]) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|error| format!("create {}: {error}", dir.display()))?;
    for (name, bytes) in entries {
        let target = dir.join(name);
        fs::write(&target, bytes)
            .map_err(|error| format!("write {}: {error}", target.display()))?;
    }
    Ok(())
}

pub(crate) fn restore_backup(root: &Path, id: &str) -> Result<String, String> {
    let stamp = id
        .parse::<u64>()
        .map_err(|_| format!("invalid backup id: {id}"))?;
    let source = backup_root(root).join(stamp.to_string());
    if !source.is_dir() {
        return Err(format!("backup not found: {id}"));
    }
    let snapshot = read_snapshot(&source)?;

    // Keep the pre-restore state recoverable before touching any files.
    let safety = force_backup(root)?;

    for dir in ["entities", "flows"] {
        let path = root.join(dir);
        if path.is_dir() {
            fs::remove_dir_all(&path)
                .map_err(|error| format!("clear {}: {error}", path.display()))?;
        }
    }
    write_json_entries(&root.join("entities"), &snapshot.entities)?;
    write_json_entries(&root.join("flows"), &snapshot.flows)?;

    if let Some(manifest) = snapshot.manifest {
        let assets = root.join("assets");
        fs::create_dir_all(&assets)
            .map_err(|error| format!("create {}: {error}", assets.display()))?;
        fs::write(assets.join("manifest.json"), manifest)
            .map_err(|error| format!("write assets/manifest.json: {error}"))?;
    }

    // `project.json` last, matching the save path.
    let target = root.join(PROJECT_FILE);
    let temp = PathBuf::from(format!(
        "{}.restore-{}",
        target.display(),
        std::process::id()
    ));
    fs::write(&temp, snapshot.project)
        .map_err(|error| format!("write {}: {error}", temp.display()))?;
    fs::rename(&temp, &target).map_err(|error| format!("rename {}: {error}", target.display()))?;

    Ok(safety.to_string_lossy().to_string())
}

#[tauri::command]
pub fn project_list_backups(root: String) -> Result<Vec<BackupInfo>, String> {
    let root = validate_root(&root)?;
    list_backups(&root)
}

#[tauri::command]
pub fn project_restore_backup(root: String, id: String) -> Result<String, String> {
    let root = validate_root(&root)?;
    let safety = restore_backup(&root, &id)?;
    crate::diagnostics::log(
        "info",
        &format!("restored backup {id}; safety backup at {safety}"),
    );
    Ok(safety)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_files::unix_millis;

    fn temp_root(tag: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!(
            "aigm-backups-{tag}-{}-{}",
            std::process::id(),
            unix_millis()
        ));
        fs::create_dir_all(root.join("entities")).expect("entities");
        fs::create_dir_all(root.join("assets")).expect("assets");
        fs::write(root.join(PROJECT_FILE), b"{\"rev\":1}").expect("project");
        fs::write(root.join("entities/a.json"), b"{\"id\":\"a\"}").expect("entity");
        fs::write(root.join("assets/manifest.json"), b"{\"assets\":[]}").expect("manifest");
        root
    }

    #[test]
    fn lists_and_restores_backups() {
        let root = temp_root("restore");
        crate::project_files::backup_project(&root, 1_000, true)
            .expect("backup")
            .expect("created");

        fs::write(root.join(PROJECT_FILE), b"{\"rev\":2}").expect("project");
        fs::write(root.join("entities/b.json"), b"{\"id\":\"b\"}").expect("entity");

        let backups = list_backups(&root).expect("list");
        assert_eq!(backups.len(), 1);
        assert_eq!(backups[0].id, "1000");

        let safety = restore_backup(&root, "1000").expect("restore");
        assert_eq!(
            fs::read(root.join(PROJECT_FILE)).expect("read"),
            b"{\"rev\":1}"
        );
        assert!(root.join("entities/a.json").is_file());
        assert!(!root.join("entities/b.json").exists());
        assert!(Path::new(&safety).is_dir());
        assert_eq!(list_backups(&root).expect("list").len(), 2);

        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn rejects_unknown_and_unsafe_ids() {
        let root = temp_root("invalid");
        assert!(restore_backup(&root, "nope").is_err());
        assert!(restore_backup(&root, "../1000").is_err());
        fs::remove_dir_all(&root).ok();
    }
}
