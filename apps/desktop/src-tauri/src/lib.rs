mod export;
mod generation;
mod project_files;
mod projects;
mod settings;
mod sidecar;

use serde::Serialize;
use tauri::Manager;

/// Reply shape for the IPC handshake.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PingResponse {
    message: String,
    app_version: String,
    os: String,
    arch: String,
    timestamp_ms: u64,
}

#[tauri::command]
fn ping(name: String) -> PingResponse {
    PingResponse {
        message: format!("hello, {name}"),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        timestamp_ms: project_files::unix_millis(),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let state = generation::GenerationState::new(app.handle())
                .map_err(|error| -> Box<dyn std::error::Error> { error.into() })?;
            app.manage(state);
            app.manage(projects::ProjectLockState::default());
            sidecar::start(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ping,
            project_files::project_default_root,
            project_files::project_exists,
            project_files::project_read,
            project_files::project_write,
            generation::job_enqueue,
            generation::job_get,
            generation::job_list,
            generation::job_cancel,
            generation::project_asset_preview,
            generation::generation_health,
            generation::generation_capabilities,
            settings::generation_settings_get,
            settings::generation_settings_set,
            projects::project_create_dir,
            projects::recent_list,
            projects::recent_touch,
            projects::recent_remove,
            projects::project_lock,
            projects::project_unlock,
            projects::project_copy_assets,
            export::export_project,
            export::open_export
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            sidecar::stop(app_handle);
        }
    });
}
