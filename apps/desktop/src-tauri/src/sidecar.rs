use std::net::{SocketAddr, TcpStream};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

pub struct SidecarState {
    child: Mutex<Option<CommandChild>>,
}

fn service_is_up(port: u16) -> bool {
    let address: SocketAddr = ([127, 0, 0, 1], port).into();
    TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok()
}

/// Starts the bundled Python generation service unless something is already
/// listening on the port (for example the `pnpm dev` uvicorn process).
pub fn start<R: Runtime>(app: &AppHandle<R>, token: &str) {
    let settings_path = match crate::settings::default_path(app) {
        Ok(path) => path,
        Err(error) => {
            eprintln!("[gen] cannot resolve settings path: {error}");
            return;
        }
    };
    let mut settings = crate::settings::read_from(&settings_path);
    crate::settings::apply_secrets(&mut settings);
    if !settings.auto_start_sidecar {
        eprintln!("[gen] sidecar auto-start disabled");
        return;
    }

    let parsed = match url::Url::parse(&settings.base_url) {
        Ok(url) => url,
        Err(error) => {
            eprintln!("[gen] invalid generation service URL: {error}");
            return;
        }
    };
    let host = parsed.host_str().unwrap_or("");
    if host != "127.0.0.1" && host != "localhost" {
        eprintln!("[gen] external generation service configured; not starting sidecar");
        return;
    }
    let port = parsed.port().unwrap_or(8787);
    if service_is_up(port) {
        eprintln!("[gen] existing generation service detected on :{port}");
        crate::diagnostics::log("info", &format!("reusing sidecar on :{port}"));
        return;
    }

    let command = match app.shell().sidecar("aigm-gen") {
        Ok(command) => command
            .env("AIGM_PARENT_PID", std::process::id().to_string())
            .env("AIGM_GEN_PORT", port.to_string())
            .env(
                "AIGM_CONFIG_PATH",
                settings_path.to_string_lossy().to_string(),
            )
            .env("AIGM_GEN_TOKEN", token)
            .env("AIGM_LLM_API_KEY", &settings.llm.api_key)
            .env("AIGM_TTS_API_KEY", &settings.tts.api_key),
        Err(error) => {
            eprintln!("[gen] sidecar is not available: {error}");
            crate::diagnostics::log("error", &format!("sidecar unavailable: {error}"));
            return;
        }
    };

    let (mut receiver, child) = match command.spawn() {
        Ok(pair) => pair,
        Err(error) => {
            eprintln!("[gen] failed to spawn sidecar: {error}");
            crate::diagnostics::log("error", &format!("failed to spawn sidecar: {error}"));
            return;
        }
    };

    app.manage(SidecarState {
        child: Mutex::new(Some(child)),
    });
    eprintln!("[gen] sidecar started on :{port}");
    crate::diagnostics::log("info", &format!("sidecar started on :{port}"));

    let log_path = app.path().app_data_dir().ok().map(|dir| {
        let _ = std::fs::create_dir_all(&dir);
        dir.join("gen-sidecar.log")
    });

    tauri::async_runtime::spawn(async move {
        while let Some(event) = receiver.recv().await {
            match event {
                CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                    let text = String::from_utf8_lossy(&line).to_string();
                    eprintln!("[gen] {text}");
                    if let Some(path) = &log_path {
                        crate::diagnostics::append_raw(path, &text);
                    }
                }
                CommandEvent::Terminated(payload) => {
                    eprintln!("[gen] sidecar terminated: {payload:?}");
                    crate::diagnostics::log("warn", &format!("sidecar terminated: {payload:?}"));
                    break;
                }
                CommandEvent::Error(error) => {
                    eprintln!("[gen] sidecar error: {error}");
                    crate::diagnostics::log("error", &format!("sidecar error: {error}"));
                }
                _ => {}
            }
        }
    });
}

/// Restarts the sidecar so a new provider key or base URL takes effect.
pub fn restart<R: Runtime>(app: &AppHandle<R>, token: &str) {
    stop(app);
    let port = crate::settings::default_path(app)
        .ok()
        .map(|path| crate::settings::read_from(&path).base_url)
        .and_then(|base_url| url::Url::parse(&base_url).ok())
        .and_then(|url| url.port_or_known_default())
        .unwrap_or(8787);
    let app = app.clone();
    let token = token.to_string();
    std::thread::spawn(move || {
        // Give the terminated process a moment to release the port.
        for _ in 0..30 {
            if !service_is_up(port) {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        start(&app, &token);
    });
}

pub fn stop<R: Runtime>(app: &AppHandle<R>) {
    if let Some(state) = app.try_state::<SidecarState>() {
        if let Ok(mut guard) = state.child.lock() {
            if let Some(child) = guard.take() {
                let _ = child.kill();
            }
        }
    }
}
