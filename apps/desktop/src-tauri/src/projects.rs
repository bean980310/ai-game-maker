use std::cmp::Reverse;
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use fs2::FileExt;
use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::project_files::{unix_millis, validate_root};

const RECENT_FILE: &str = "recent-projects.json";
const MAX_RECENT: usize = 12;
const LOCK_FILE: &str = ".aigm.lock";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentProject {
    pub path: String,
    pub name: String,
    pub last_opened: i64,
}

#[derive(Default)]
pub struct ProjectLockState {
    locks: Mutex<HashMap<String, File>>,
}

pub(crate) fn app_data(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|error| error.to_string())
}

fn recent_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app_data(app)?.join(RECENT_FILE))
}

fn read_recent_from(path: &Path) -> Vec<RecentProject> {
    let contents = match fs::read_to_string(path) {
        Ok(contents) => contents,
        Err(_) => return Vec::new(),
    };
    let mut list: Vec<RecentProject> = serde_json::from_str(&contents).unwrap_or_default();
    list.retain(|entry| !entry.path.is_empty());
    list.sort_by_key(|entry| Reverse(entry.last_opened));
    list.truncate(MAX_RECENT);
    list
}

fn write_recent_to(path: &Path, list: &[RecentProject]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("create {}: {error}", parent.display()))?;
    }
    let temp = PathBuf::from(format!("{}.tmp-{}", path.display(), std::process::id()));
    let contents =
        serde_json::to_string_pretty(list).map_err(|error| format!("serialize: {error}"))?;
    fs::write(&temp, contents).map_err(|error| format!("write {}: {error}", temp.display()))?;
    fs::rename(&temp, path).map_err(|error| format!("rename {}: {error}", path.display()))?;
    Ok(())
}

pub(crate) fn slugify(name: &str) -> String {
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
        "project".to_string()
    } else {
        trimmed
    }
}

fn copy_dir(from: &Path, to: &Path) -> Result<(), String> {
    fs::create_dir_all(to).map_err(|error| format!("create {}: {error}", to.display()))?;
    for entry in fs::read_dir(from).map_err(|error| format!("read {}: {error}", from.display()))? {
        let entry = entry.map_err(|error| format!("read entry: {error}"))?;
        let file_type = entry
            .file_type()
            .map_err(|error| format!("stat {}: {error}", entry.path().display()))?;
        if file_type.is_symlink() {
            continue;
        }
        let target = to.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if file_type.is_file() {
            fs::copy(entry.path(), &target).map_err(|error| {
                format!(
                    "copy {} -> {}: {error}",
                    entry.path().display(),
                    target.display()
                )
            })?;
        }
    }
    Ok(())
}

/// Allocates a fresh, uniquely named directory under `<app data>/projects`.
pub(crate) fn allocate_project_dir(app: &tauri::AppHandle, name: &str) -> Result<PathBuf, String> {
    let root = app_data(app)?.join("projects");
    fs::create_dir_all(&root).map_err(|error| format!("create {}: {error}", root.display()))?;
    let base = slugify(name);
    let mut candidate = root.join(&base);
    let mut index = 2;
    while candidate.exists() {
        candidate = root.join(format!("{base}-{index}"));
        index += 1;
    }
    fs::create_dir_all(&candidate)
        .map_err(|error| format!("create {}: {error}", candidate.display()))?;
    Ok(candidate)
}

#[tauri::command]
pub fn project_create_dir(app: tauri::AppHandle, name: String) -> Result<String, String> {
    Ok(allocate_project_dir(&app, &name)?
        .to_string_lossy()
        .to_string())
}

/// Removes a project directory created by import, but only under the app data
/// projects root.
#[tauri::command]
pub fn project_delete_dir(app: tauri::AppHandle, root: String) -> Result<(), String> {
    let projects = app_data(&app)?.join("projects");
    fs::create_dir_all(&projects)
        .map_err(|error| format!("create {}: {error}", projects.display()))?;
    let projects = fs::canonicalize(&projects)
        .map_err(|error| format!("resolve {}: {error}", projects.display()))?;
    let target = fs::canonicalize(&root).map_err(|error| format!("resolve {root}: {error}"))?;
    if target == projects || !target.starts_with(&projects) {
        return Err("refusing to delete a directory outside app projects".to_string());
    }
    fs::remove_dir_all(&target).map_err(|error| format!("delete {}: {error}", target.display()))
}

#[tauri::command]
pub fn recent_list(app: tauri::AppHandle) -> Result<Vec<RecentProject>, String> {
    Ok(read_recent_from(&recent_path(&app)?))
}

#[tauri::command]
pub fn recent_touch(
    app: tauri::AppHandle,
    path: String,
    name: String,
) -> Result<Vec<RecentProject>, String> {
    let file = recent_path(&app)?;
    let mut list = read_recent_from(&file);
    list.retain(|entry| entry.path != path);
    list.insert(
        0,
        RecentProject {
            path,
            name,
            last_opened: unix_millis() as i64,
        },
    );
    list.truncate(MAX_RECENT);
    write_recent_to(&file, &list)?;
    Ok(list)
}

#[tauri::command]
pub fn recent_remove(app: tauri::AppHandle, path: String) -> Result<Vec<RecentProject>, String> {
    let file = recent_path(&app)?;
    let mut list = read_recent_from(&file);
    list.retain(|entry| entry.path != path);
    write_recent_to(&file, &list)?;
    Ok(list)
}

#[tauri::command]
pub fn project_lock(state: tauri::State<ProjectLockState>, root: String) -> Result<bool, String> {
    let root = validate_root(&root)?;
    fs::create_dir_all(&root).map_err(|error| format!("create {}: {error}", root.display()))?;
    let lock_path = root.join(LOCK_FILE);
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(&lock_path)
        .map_err(|error| format!("open {}: {error}", lock_path.display()))?;
    match file.try_lock_exclusive() {
        Ok(()) => {
            if let Ok(mut locks) = state.locks.lock() {
                locks.insert(root.to_string_lossy().to_string(), file);
            }
            Ok(true)
        }
        Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => Ok(false),
        Err(error) => Err(format!("lock {}: {error}", lock_path.display())),
    }
}

#[tauri::command]
pub fn project_unlock(state: tauri::State<ProjectLockState>, root: String) -> Result<(), String> {
    let Some(file) = state
        .locks
        .lock()
        .ok()
        .and_then(|mut locks| locks.remove(&root))
    else {
        return Ok(());
    };
    FileExt::unlock(&file).map_err(|error| format!("unlock {root}: {error}"))
}

#[tauri::command]
pub fn project_copy_assets(from_root: String, to_root: String) -> Result<(), String> {
    let from = validate_root(&from_root)?.join("assets");
    let to = validate_root(&to_root)?.join("assets");
    if !from.is_dir() {
        return Ok(());
    }
    copy_dir(&from, &to)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "aigm-projects-{tag}-{}-{}",
            std::process::id(),
            unix_millis()
        ));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    #[test]
    fn slugify_handles_korean_and_spaces() {
        assert_eq!(slugify("My Game 2"), "my-game-2");
        assert_eq!(slugify("별빛 우체국"), "project");
        assert_eq!(slugify("__"), "project");
    }

    #[test]
    fn recent_roundtrip_orders_and_dedupes() {
        let dir = temp_dir("recent");
        let path = dir.join(RECENT_FILE);
        write_recent_to(
            &path,
            &[
                RecentProject {
                    path: "/a".to_string(),
                    name: "A".to_string(),
                    last_opened: 1,
                },
                RecentProject {
                    path: "/b".to_string(),
                    name: "B".to_string(),
                    last_opened: 2,
                },
            ],
        )
        .expect("write");
        let list = read_recent_from(&path);
        assert_eq!(list[0].path, "/b");
        assert_eq!(list.len(), 2);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn copies_asset_directories() {
        let dir = temp_dir("copy");
        let from = dir.join("from");
        let to = dir.join("to");
        fs::create_dir_all(from.join("generated")).expect("from");
        fs::write(from.join("generated/a.png"), b"png").expect("write");
        copy_dir(&from, &to).expect("copy");
        assert_eq!(fs::read(to.join("generated/a.png")).expect("read"), b"png");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn lock_is_exclusive() {
        let dir = temp_dir("lock");
        let path = dir.join(LOCK_FILE);
        let first = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(&path)
            .expect("first");
        first.try_lock_exclusive().expect("first lock");
        let second = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(&path)
            .expect("second");
        assert!(second.try_lock_exclusive().is_err());
        FileExt::unlock(&first).ok();
        fs::remove_dir_all(&dir).ok();
    }
}
