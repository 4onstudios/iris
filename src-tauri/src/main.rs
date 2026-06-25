// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::Child;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{path::BaseDirectory, Manager};
use uuid::Uuid;

mod git;
mod search;
mod terminal;

use terminal::TerminalManager;

const TARGET_TRIPLE: &str = env!("TARGET_TRIPLE");
const SERVER_PORT: u16 = 8080;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}!", name)
}

/// Holds the per-launch secret generated in Rust and injected into the sidecar.
/// Exposed only via Tauri IPC — never served over HTTP.
struct DesktopTokenState(String);

/// Holds the loopback port chosen for the bundled backend process.
struct AgentPortState(u16);

/// Return the per-launch token to the webview via Tauri IPC.
/// Only the Tauri webview can reach this command; no external process can call it.
#[tauri::command]
fn get_desktop_token(state: tauri::State<DesktopTokenState>) -> String {
    state.0.clone()
}

#[tauri::command]
fn get_agent_port(state: tauri::State<AgentPortState>) -> u16 {
    state.0
}

fn check_server_running(port: u16) -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{}", port).parse().unwrap(),
        Duration::from_millis(500),
    )
    .is_ok()
}

fn pick_server_port() -> std::io::Result<u16> {
    if let Ok(listener) = TcpListener::bind("127.0.0.1:8080") {
        drop(listener);
        return Ok(SERVER_PORT);
    }

    let listener = TcpListener::bind("127.0.0.1:0")?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
}

/// Locate the bundled Node.js sidecar binary.
/// In development: src-tauri/binaries/node-<triple>
/// In production:  alongside the app executable (placed by Tauri's externalBin)
fn find_node_sidecar() -> Option<PathBuf> {
    let ext = if cfg!(windows) { ".exe" } else { "" };
    let binary_name_with_triple = format!("node-{}{}", TARGET_TRIPLE, ext);
    // Tauri strips the triple in production bundles
    let binary_name_plain = format!("node{}", ext);

    // Development: resolve relative to the Cargo manifest directory
    if cfg!(debug_assertions) {
        let dev_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(&binary_name_with_triple);
        if dev_path.exists() {
            return Some(dev_path);
        }
    }

    // Production: resolve relative to the current executable
    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            // Try with triple first (Tauri v1 may use either format)
            for name in [&binary_name_with_triple, &binary_name_plain] {
                let path = exe_dir.join(name);
                if path.exists() {
                    return Some(path);
                }
            }
        }
    }

    // Fallback: system-installed node
    if std::process::Command::new("node")
        .arg("--version")
        .output()
        .is_ok()
    {
        return Some(PathBuf::from("node"));
    }

    None
}

/// Locate the bundled server JavaScript file.
/// In development: src-tauri/resources/server-bundle.cjs
/// In production:  resolved via Tauri's resource system
fn find_server_bundle(app: &tauri::App) -> Option<PathBuf> {
    // Tauri resource resolver (works in both dev and production)
    if let Ok(path) = app
        .path()
        .resolve("resources/server-bundle.cjs", BaseDirectory::Resource)
    {
        if path.exists() {
            return Some(path);
        }
    }

    // Development fallback: direct path
    if cfg!(debug_assertions) {
        let dev_path =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/server-bundle.cjs");
        if dev_path.exists() {
            return Some(dev_path);
        }
    }

    None
}

/// Start the agent backend server using the bundled node binary and server bundle.
fn start_bundled_server(
    node: &PathBuf,
    server_bundle: &PathBuf,
    port: u16,
    token: &str,
) -> Result<Child, std::io::Error> {
    println!("[server] Starting bundled server…");
    println!("[server]   node:   {:?}", node);
    println!("[server]   bundle: {:?}", server_bundle);
    println!("[server]   port:   {}", port);

    std::process::Command::new(node)
        .arg(server_bundle)
        .env("PORT", port.to_string())
        .env("NODE_ENV", "production")
        .env("TAURI_BUNDLED", "1")
        .env("IRIS_DESKTOP_TOKEN", token)
        .spawn()
}

/// Fallback: try starting the server the old way using `npm start` or `tsx server.ts`.
fn start_dev_server(port: u16, token: &str) -> Result<Child, std::io::Error> {
    // Try to find the project root (where server.ts lives)
    let project_root = std::env::current_dir()?;
    let server_ts = project_root.join("server.ts");

    if server_ts.exists() {
        println!(
            "[server] Falling back to tsx server.ts in {:?}",
            project_root
        );
        return std::process::Command::new("npx")
            .args(["tsx", "server.ts"])
            .current_dir(&project_root)
            .env("PORT", port.to_string())
            .env("TAURI_BUNDLED", "1")
            .env("IRIS_DESKTOP_TOKEN", token)
            .spawn();
    }

    Err(std::io::Error::new(
        std::io::ErrorKind::NotFound,
        "Could not find server.ts for fallback",
    ))
}

fn wait_for_server(port: u16, timeout_ms: u64) -> bool {
    let attempts = timeout_ms / 500;
    for i in 0..attempts {
        std::thread::sleep(Duration::from_millis(500));
        if check_server_running(port) {
            println!("[server] Ready after {}ms", (i + 1) * 500);
            return true;
        }
    }
    false
}

fn main() {
    let server_process: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
    let server_for_setup = server_process.clone();
    let server_for_exit = server_process.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Arc::new(TerminalManager::new()))
        .setup(move |app| {
            // Generate a per-launch secret and register it in Tauri managed state
            // before launching the backend. The webview retrieves it via IPC.
            let token = Uuid::new_v4().to_string();
            let port = match pick_server_port() {
                Ok(port) => port,
                Err(e) => {
                    eprintln!("[server] Failed to choose a backend port: {}", e);
                    return Ok(());
                }
            };

            app.manage(DesktopTokenState(token.clone()));
            app.manage(AgentPortState(port));

            println!("[server] Starting backend on port {}…", port);

            // ── Try bundled sidecar first ───────────────────────────
            let node = find_node_sidecar();
            let bundle = find_server_bundle(app);

            let started = if let (Some(node_path), Some(bundle_path)) = (node, bundle) {
                match start_bundled_server(&node_path, &bundle_path, port, &token) {
                    Ok(child) => {
                        println!("[server] Started with PID: {}", child.id());
                        *server_for_setup.lock().unwrap() = Some(child);
                        true
                    }
                    Err(e) => {
                        eprintln!("[server] Bundled start failed: {}", e);
                        false
                    }
                }
            } else {
                eprintln!("[server] Bundled node/server not found, trying fallback…");
                false
            };

            // ── Fallback: development-mode server ──────────────────
            if !started {
                match start_dev_server(port, &token) {
                    Ok(child) => {
                        println!("[server] Fallback started with PID: {}", child.id());
                        *server_for_setup.lock().unwrap() = Some(child);
                    }
                    Err(e) => {
                        eprintln!("[server] All start methods failed: {}", e);
                        eprintln!("");
                        eprintln!("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                        eprintln!("  MANUAL SERVER START REQUIRED");
                        eprintln!("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                        eprintln!("  Run:  npm start    (in project directory)");
                        eprintln!("  Or:   make desktop");
                        eprintln!("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                        return Ok(());
                    }
                }
            }

            // ── Wait for server to be ready (up to 15s) ────────────
            if !wait_for_server(port, 15_000) {
                eprintln!("[server] Not ready after 15s — continuing anyway…");
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            get_desktop_token,
            get_agent_port,
            search::search_files,
            search::list_workspace_files,
            search::quick_open_files,
            search::list_workspace_tree,
            search::list_workspace_dir,
            terminal::create_terminal,
            terminal::write_to_terminal,
            terminal::resize_terminal,
            terminal::close_terminal,
            terminal::pause_terminal_output,
            terminal::resume_terminal_output,
            git::get_git_status,
            git::get_git_file_diff,
            git::stage_git_file,
            git::unstage_git_file,
            git::discard_git_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(move |_app_handle, event| {
            // ── Kill server when the app exits ─────────────────────
            if let tauri::RunEvent::ExitRequested { .. } = &event {
                if let Ok(mut guard) = server_for_exit.lock() {
                    if let Some(ref mut child) = *guard {
                        println!("[server] Shutting down (PID: {})…", child.id());
                        let _ = child.kill();
                        let _ = child.wait();
                        println!("[server] Stopped");
                    }
                }
            }
        });
}
