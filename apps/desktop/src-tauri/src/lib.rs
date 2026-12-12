mod archive;
mod backups;
mod diagnostics;
mod export;
mod extensions;
mod generation;
mod integrity;
mod project_files;
mod projects;
mod settings;
mod sidecar;
mod updates;

use serde::Serialize;
use tauri::Manager;

/// Reply shape for the IPC handshake.
#[derive(Clone)]
pub struct SidecarToken(pub String);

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
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            diagnostics::init(app.handle());
            if let Ok(path) = settings::default_path(app.handle()) {
                settings::migrate_legacy_file(&path);
            }
            let sidecar_token = uuid::Uuid::new_v4().simple().to_string();
            let state = generation::GenerationState::new(app.handle(), &sidecar_token)
                .map_err(|error| -> Box<dyn std::error::Error> { error.into() })?;
            app.manage(state);
            app.manage(SidecarToken(sidecar_token.clone()));
            app.manage(projects::ProjectLockState::default());
            sidecar::start(app.handle(), &sidecar_token);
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
            integrity::project_verify_assets,
            generation::generation_health,
            generation::generation_capabilities,
            generation::vn_cloud_list,
            generation::vn_cloud_put,
            generation::vn_cloud_delete,
            generation::tcg_online_create,
            generation::tcg_online_join,
            generation::tcg_online_send,
            generation::tcg_online_poll,
            settings::generation_settings_get,
            settings::generation_settings_set,
            projects::project_create_dir,
            projects::project_delete_dir,
            archive::project_export_archive,
            archive::project_import_archive,
            backups::project_list_backups,
            backups::project_restore_backup,
            projects::recent_list,
            projects::recent_touch,
            projects::recent_remove,
            projects::project_lock,
            projects::project_unlock,
            projects::project_copy_assets,
            export::export_project,
            export::export_search_results,
            export::export_text_file,
            export::read_text_file,
            export::open_export,
            diagnostics::diagnostics_info,
            diagnostics::diagnostics_log,
            diagnostics::diagnostics_export,
            extensions::extensions_scan,
            extensions::extensions_open_dir,
            extensions::extensions_import,
            extensions::extensions_delete,
            extensions::extensions_history,
            extensions::extensions_restore,
            extensions::extensions_compare,
            extensions::extensions_snapshot,
            extensions::extensions_snapshots,
            extensions::extensions_restore_snapshot,
            extensions::extensions_delete_snapshot,
            updates::update_check,
            updates::update_install
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            sidecar::stop(app_handle);
        }
    });
}
