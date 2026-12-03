use serde::Serialize;
use tauri::AppHandle;
use tauri_plugin_updater::{Updater, UpdaterExt};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub version: String,
    pub notes: Option<String>,
    pub date: Option<String>,
}

/// Builds an updater, letting release builds override the configured endpoint
/// with `AIGM_UPDATE_ENDPOINT` so the public release URL does not have to be
/// hardcoded while the repository is still private.
fn updater(app: &AppHandle) -> Result<Updater, String> {
    let mut builder = app.updater_builder();
    if let Some(endpoint) = option_env!("AIGM_UPDATE_ENDPOINT") {
        let endpoint = endpoint.trim();
        if !endpoint.is_empty() {
            let url = endpoint
                .parse()
                .map_err(|error| format!("invalid update endpoint: {error}"))?;
            builder = builder
                .endpoints(vec![url])
                .map_err(|error| format!("invalid update endpoint: {error}"))?;
        }
    }
    builder
        .build()
        .map_err(|error| format!("initialize updater: {error}"))
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    let updater = updater(&app)?;
    let update = updater
        .check()
        .await
        .map_err(|error| format!("check for updates: {error}"))?;
    Ok(update.map(|update| UpdateInfo {
        current_version: update.current_version,
        version: update.version,
        notes: update.body,
        date: update.date.map(|date| date.to_string()),
    }))
}

/// Downloads and installs the available update, then restarts into it. The
/// command never returns on success because the process is restarted.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<Option<String>, String> {
    let updater = updater(&app)?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|error| format!("check for updates: {error}"))?
    else {
        return Ok(None);
    };

    let version = update.version.clone();
    update
        .download_and_install(|_chunk, _total| {}, || {})
        .await
        .map_err(|error| format!("install update: {error}"))?;
    eprintln!("[update] installed {version}, restarting");
    app.restart();
}
