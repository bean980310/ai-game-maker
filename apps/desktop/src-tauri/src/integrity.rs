use std::fs;
use std::io::Read;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;

use crate::project_files::{validate_relative, validate_root};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetIssue {
    pub asset_id: String,
    pub logical_path: String,
    pub reason: String,
    pub detail: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetReport {
    pub total: usize,
    pub ok: usize,
    pub missing: usize,
    pub corrupted: usize,
    pub issues: Vec<AssetIssue>,
}

impl AssetReport {
    fn new() -> Self {
        Self {
            total: 0,
            ok: 0,
            missing: 0,
            corrupted: 0,
            issues: Vec::new(),
        }
    }
}

fn file_hash(path: &Path) -> Result<String, String> {
    let mut file =
        fs::File::open(path).map_err(|error| format!("open {}: {error}", path.display()))?;
    let mut hasher = blake3::Hasher::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("read {}: {error}", path.display()))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(hasher.finalize().to_hex().to_string())
}

fn check_assets(root: &Path) -> Result<AssetReport, String> {
    let mut report = AssetReport::new();
    let manifest_path = root.join("assets/manifest.json");
    if !manifest_path.is_file() {
        return Ok(report);
    }
    let contents = fs::read_to_string(&manifest_path)
        .map_err(|error| format!("read {}: {error}", manifest_path.display()))?;
    let manifest: Value = serde_json::from_str(&contents)
        .map_err(|error| format!("parse {}: {error}", manifest_path.display()))?;
    let Some(assets) = manifest.get("assets").and_then(Value::as_array) else {
        return Ok(report);
    };

    for asset in assets {
        report.total += 1;
        let asset_id = asset
            .get("id")
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_string();
        let logical_path = asset
            .get("logicalPath")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let mut issue = |reason: &str, detail: String| {
            report.issues.push(AssetIssue {
                asset_id: asset_id.clone(),
                logical_path: logical_path.clone(),
                reason: reason.to_string(),
                detail,
            });
        };

        if let Err(error) = validate_relative(&logical_path) {
            report.corrupted += 1;
            issue("invalid-path", error);
            continue;
        }

        let path = root.join(&logical_path);
        if !path.is_file() {
            report.missing += 1;
            issue("missing", "asset file does not exist".to_string());
            continue;
        }

        let metadata = match fs::metadata(&path) {
            Ok(metadata) => metadata,
            Err(error) => {
                report.corrupted += 1;
                issue("unreadable", format!("stat failed: {error}"));
                continue;
            }
        };

        if let Some(expected) = asset.get("bytes").and_then(Value::as_u64) {
            if metadata.len() != expected {
                report.corrupted += 1;
                issue(
                    "size-mismatch",
                    format!("expected {expected} bytes, found {}", metadata.len()),
                );
                continue;
            }
        }

        if let Some(expected) = asset
            .get("hash")
            .and_then(Value::as_str)
            .filter(|value| !value.is_empty())
        {
            match file_hash(&path) {
                Ok(actual) if actual.eq_ignore_ascii_case(expected) => {}
                Ok(actual) => {
                    report.corrupted += 1;
                    issue(
                        "hash-mismatch",
                        format!("expected {expected}, found {actual}"),
                    );
                    continue;
                }
                Err(error) => {
                    report.corrupted += 1;
                    issue("unreadable", error);
                    continue;
                }
            }
        }

        report.ok += 1;
    }

    Ok(report)
}

#[tauri::command]
pub fn project_verify_assets(root: String) -> Result<AssetReport, String> {
    let root = validate_root(&root)?;
    check_assets(&root)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project_files::unix_millis;

    fn temp_root(tag: &str) -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!(
            "aigm-integrity-{tag}-{}-{}",
            std::process::id(),
            unix_millis()
        ));
        fs::create_dir_all(root.join("assets")).expect("assets dir");
        root
    }

    fn digest(bytes: &[u8]) -> String {
        blake3::hash(bytes).to_hex().to_string()
    }

    #[test]
    fn reports_ok_missing_and_corrupted_assets() {
        let root = temp_root("report");
        let good = b"good-bytes";
        fs::write(root.join("assets/good.png"), good).expect("good");
        fs::write(root.join("assets/bad.png"), b"changed").expect("bad");
        let manifest = serde_json::json!({
            "assets": [
                {
                    "id": "good",
                    "logicalPath": "assets/good.png",
                    "bytes": good.len(),
                    "hash": digest(good)
                },
                {
                    "id": "bad",
                    "logicalPath": "assets/bad.png",
                    "hash": digest(b"original")
                },
                { "id": "gone", "logicalPath": "assets/gone.png" }
            ]
        });
        fs::write(
            root.join("assets/manifest.json"),
            serde_json::to_string(&manifest).expect("json"),
        )
        .expect("manifest");

        let report = check_assets(&root).expect("check");
        assert_eq!(report.total, 3);
        assert_eq!(report.ok, 1);
        assert_eq!(report.missing, 1);
        assert_eq!(report.corrupted, 1);
        assert!(report
            .issues
            .iter()
            .any(|issue| issue.reason == "hash-mismatch"));
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn missing_manifest_is_an_empty_report() {
        let root = temp_root("empty");
        let report = check_assets(&root).expect("check");
        assert_eq!(report.total, 0);
        fs::remove_dir_all(&root).ok();
    }
}
