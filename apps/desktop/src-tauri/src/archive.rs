use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};

use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::project_files::{validate_relative, validate_root};
use crate::projects::allocate_project_dir;

const MAX_ENTRIES: usize = 20_000;
const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;

fn is_ignored(name: &str) -> bool {
    name == ".DS_Store"
        || name.ends_with("/.DS_Store")
        || name == "Thumbs.db"
        || name.starts_with("__MACOSX/")
}

fn relative_string(path: &Path) -> Option<String> {
    let mut parts = Vec::new();
    for component in path.components() {
        match component {
            Component::Normal(value) => parts.push(value.to_str()?.to_string()),
            _ => return None,
        }
    }
    Some(parts.join("/"))
}

fn collect_files(root: &Path, current: &Path, out: &mut Vec<String>) -> Result<(), String> {
    for entry in
        fs::read_dir(current).map_err(|error| format!("read {}: {error}", current.display()))?
    {
        let entry = entry.map_err(|error| format!("read entry: {error}"))?;
        let path = entry.path();
        let file_type = entry
            .file_type()
            .map_err(|error| format!("stat {}: {error}", path.display()))?;
        if file_type.is_symlink() {
            continue;
        }
        let Some(relative) = path.strip_prefix(root).ok().and_then(relative_string) else {
            continue;
        };
        if file_type.is_dir() {
            if relative == "backups" || relative.starts_with("backups/") {
                continue;
            }
            collect_files(root, &path, out)?;
        } else if file_type.is_file()
            && !is_ignored(&relative)
            && validate_relative(&relative).is_ok()
        {
            out.push(relative);
        }
    }
    Ok(())
}

fn with_zip_extension(path: PathBuf) -> PathBuf {
    if path.extension().and_then(|value| value.to_str()) == Some("zip") {
        path
    } else {
        let mut path = path;
        path.set_extension("zip");
        path
    }
}

fn export_archive(root: &Path, destination: &Path) -> Result<PathBuf, String> {
    if !root.join("project.json").is_file() {
        return Err(format!("{} does not contain project.json", root.display()));
    }
    let mut files = Vec::new();
    collect_files(root, root, &mut files)?;
    files.sort();
    if files.is_empty() {
        return Err("project has no exportable files".to_string());
    }

    let destination = with_zip_extension(destination.to_path_buf());
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("create {}: {error}", parent.display()))?;
    }
    let file = File::create(&destination)
        .map_err(|error| format!("create {}: {error}", destination.display()))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    for relative in &files {
        let path = root.join(relative);
        zip.start_file(relative, options)
            .map_err(|error| format!("zip {relative}: {error}"))?;
        let mut source =
            File::open(&path).map_err(|error| format!("open {}: {error}", path.display()))?;
        io::copy(&mut source, &mut zip).map_err(|error| format!("zip {relative}: {error}"))?;
    }

    zip.finish()
        .map_err(|error| format!("finish {}: {error}", destination.display()))?;
    Ok(destination)
}

fn archive_name<R: std::io::Read + ?Sized>(
    entry: &zip::read::ZipFile<'_, R>,
) -> Result<Option<String>, String> {
    let name = entry
        .name()
        .map_err(|error| format!("invalid archive entry name: {error}"))?;
    let name = name.as_ref();
    if name.ends_with('/') {
        return Ok(None);
    }
    if is_ignored(name) {
        return Ok(None);
    }
    if name.contains('\\') {
        return Err(format!("archive entry uses backslashes: {name}"));
    }
    if entry
        .unix_mode()
        .is_some_and(|mode| mode & 0o170000 == 0o120000)
    {
        return Err(format!("archive entry is a symlink: {name}"));
    }
    let Some(enclosed) = entry.enclosed_name() else {
        return Err(format!("archive entry escapes the destination: {name}"));
    };
    let relative = relative_string(&enclosed)
        .ok_or_else(|| format!("archive entry has an unsupported path: {name}"))?;
    // Safe but non-project files (README, .aigm.lock, OS junk) are ignored
    // rather than rejecting an otherwise valid archive.
    if validate_relative(&relative).is_err() {
        return Ok(None);
    }
    Ok(Some(relative))
}

fn extract_archive(source: &Path, target: &Path) -> Result<(), String> {
    let file = File::open(source).map_err(|error| format!("open {}: {error}", source.display()))?;
    let mut archive =
        ZipArchive::new(file).map_err(|error| format!("read {}: {error}", source.display()))?;
    if archive.len() > MAX_ENTRIES {
        return Err(format!(
            "archive has too many entries ({} > {MAX_ENTRIES})",
            archive.len()
        ));
    }

    let mut total: u64 = 0;
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|error| format!("read archive entry {index}: {error}"))?;
        let Some(relative) = archive_name(&entry)? else {
            continue;
        };
        let size = entry.size();
        let remaining = MAX_TOTAL_BYTES
            .checked_sub(total)
            .ok_or_else(|| "archive is larger than the 2 GiB import limit".to_string())?;

        let output = target.join(&relative);
        if let Some(parent) = output.parent() {
            fs::create_dir_all(parent)
                .map_err(|error| format!("create {}: {error}", parent.display()))?;
        }
        let mut writer = File::create(&output)
            .map_err(|error| format!("create {}: {error}", output.display()))?;
        // Cap the read independently of the declared size so a lying archive
        // cannot stream past the import limit.
        let copied = io::copy(&mut entry.take(remaining + 1), &mut writer)
            .map_err(|error| format!("extract {relative}: {error}"))?;
        if copied > remaining {
            return Err("archive is larger than the 2 GiB import limit".to_string());
        }
        if copied != size {
            return Err(format!(
                "archive entry {relative} declared {size} bytes but contained {copied}"
            ));
        }
        total += copied;
    }

    if !target.join("project.json").is_file() {
        return Err("archive does not contain project.json".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn project_export_archive(root: String, destination: String) -> Result<String, String> {
    let root = validate_root(&root)?;
    let path = export_archive(&root, Path::new(&destination))?;
    crate::diagnostics::log(
        "info",
        &format!("exported project archive to {}", path.display()),
    );
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub fn project_import_archive(app: tauri::AppHandle, source: String) -> Result<String, String> {
    let source = PathBuf::from(&source);
    if !source.is_file() {
        return Err(format!("archive not found: {}", source.display()));
    }
    let name = source
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("imported")
        .to_string();
    let target = allocate_project_dir(&app, &name)?;
    match extract_archive(&source, &target) {
        Ok(()) => {
            crate::diagnostics::log(
                "info",
                &format!("imported project archive into {}", target.display()),
            );
            Ok(target.to_string_lossy().to_string())
        }
        Err(error) => {
            fs::remove_dir_all(&target).ok();
            Err(error)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_files::unix_millis;
    use std::sync::atomic::{AtomicU64, Ordering};

    static COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_dir(tag: &str) -> PathBuf {
        let unique = COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "aigm-archive-{tag}-{}-{}-{unique}",
            std::process::id(),
            unix_millis()
        ));
        fs::create_dir_all(&dir).expect("temp dir");
        dir
    }

    fn seeded_project() -> PathBuf {
        let root = temp_dir("project");
        fs::write(root.join("project.json"), "{\"meta\":{}}").expect("project");
        fs::create_dir_all(root.join("entities")).expect("entities");
        fs::write(root.join("entities/a.json"), "{}").expect("entity");
        fs::create_dir_all(root.join("assets/images")).expect("assets");
        fs::write(root.join("assets/images/a.bin"), b"asset-bytes").expect("asset");
        fs::write(root.join(".aigm.lock"), "").expect("lock");
        fs::write(root.join(".DS_Store"), "junk").expect("ds");
        fs::create_dir_all(root.join("backups/1")).expect("backups");
        fs::write(root.join("backups/1/project.json"), "{}").expect("backup");
        root
    }

    #[test]
    fn exports_only_project_files() {
        let root = seeded_project();
        let destination = root.join("out/project.zip");
        let path = export_archive(&root, &destination).expect("export");
        let file = File::open(&path).expect("open");
        let mut archive = ZipArchive::new(file).expect("zip");
        let names: Vec<String> = (0..archive.len())
            .map(|index| {
                archive
                    .by_index(index)
                    .expect("entry")
                    .name()
                    .expect("name")
                    .to_string()
            })
            .collect();
        assert!(names.contains(&"project.json".to_string()));
        assert!(names.contains(&"entities/a.json".to_string()));
        assert!(names.contains(&"assets/images/a.bin".to_string()));
        assert!(!names.iter().any(|name| name.contains(".aigm.lock")));
        assert!(!names.iter().any(|name| name.contains("backups/")));
        assert!(!names.iter().any(|name| name.contains(".DS_Store")));
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn round_trips_an_export() {
        let root = seeded_project();
        let destination = root.join("out/project.zip");
        let path = export_archive(&root, &destination).expect("export");

        let target = temp_dir("imported");
        extract_archive(&path, &target).expect("extract");
        assert!(target.join("project.json").is_file());
        assert_eq!(
            fs::read(target.join("assets/images/a.bin")).expect("asset"),
            b"asset-bytes"
        );
        fs::remove_dir_all(&root).ok();
        fs::remove_dir_all(&target).ok();
    }

    #[test]
    fn rejects_path_traversal_entries() {
        let dir = temp_dir("traversal");
        let source = dir.join("evil.zip");
        let file = File::create(&source).expect("zip file");
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default();
        zip.start_file("../evil.txt", options).expect("entry");
        io::Write::write_all(&mut zip, b"nope").expect("write");
        zip.finish().expect("finish");

        let target = dir.join("target");
        fs::create_dir_all(&target).expect("target");
        assert!(extract_archive(&source, &target).is_err());
        assert!(!dir.join("evil.txt").exists());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn ignores_non_project_entries() {
        let dir = temp_dir("extras");
        let source = dir.join("extras.zip");
        let file = File::create(&source).expect("zip file");
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default();
        for name in [
            "project.json",
            "entities/a.json",
            ".aigm.lock",
            "backups/1/project.json",
            "README.md",
        ] {
            zip.start_file(name, options).expect("entry");
            io::Write::write_all(&mut zip, b"{}").expect("write");
        }
        zip.finish().expect("finish");

        let target = dir.join("target");
        fs::create_dir_all(&target).expect("target");
        extract_archive(&source, &target).expect("extract");
        assert!(target.join("project.json").is_file());
        assert!(target.join("entities/a.json").is_file());
        assert!(!target.join(".aigm.lock").exists());
        assert!(!target.join("backups").exists());
        assert!(!target.join("README.md").exists());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn rejects_archives_without_a_project() {
        let dir = temp_dir("empty");
        let source = dir.join("empty.zip");
        let file = File::create(&source).expect("zip file");
        let mut zip = ZipWriter::new(file);
        zip.start_file("entities/a.json", SimpleFileOptions::default())
            .expect("entry");
        io::Write::write_all(&mut zip, b"{}").expect("write");
        zip.finish().expect("finish");

        let target = dir.join("target");
        fs::create_dir_all(&target).expect("target");
        assert!(extract_archive(&source, &target).is_err());
        fs::remove_dir_all(&dir).ok();
    }
}
