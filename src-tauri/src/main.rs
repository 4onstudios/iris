// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::net::{TcpListener, TcpStream};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::process::Child;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder},
    path::BaseDirectory,
    Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;
use uuid::Uuid;

#[cfg(target_os = "macos")]
use tauri::TitleBarStyle;

mod dock_menu;
mod git;
mod search;
mod terminal;
mod window_size;

use dock_menu::{
    apply_initial_workspace_to_main_window, handle_opened_url, initial_workspace_from_cli,
    note_recent_workspace, start_dock_menu_handler,
};
use terminal::TerminalManager;

// Target triple is resolved by Tauri at build time; no longer needed here
// because the bundled Node sidecar is located via Tauri's shell plugin.
#[allow(dead_code)]
const TARGET_TRIPLE: &str = env!("TARGET_TRIPLE");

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

#[tauri::command]
fn open_workspace_in_new_instance(workspace_path: String) -> Result<bool, String> {
    let trimmed_path = workspace_path.trim();
    if trimmed_path.is_empty() {
        return Err("Workspace path is required".to_string());
    }

    println!(
        "[workspace-launch] open_workspace_in_new_instance path={} ",
        trimmed_path
    );

    let exe_path = std::env::current_exe()
        .map_err(|err| format!("Unable to resolve current executable: {}", err))?;

    #[cfg(target_os = "macos")]
    {
        let exe_str = exe_path.to_string_lossy();
        if let Some(index) = exe_str.find(".app/Contents/MacOS/") {
            let app_bundle = format!("{}.app", &exe_str[..index]);

            std::process::Command::new("open")
                .args(["-n", &app_bundle, "--args", "--workspace", trimmed_path])
                .spawn()
                .map_err(|err| format!("Failed to spawn new app instance: {}", err))?;

            return Ok(true);
        }
    }

    std::process::Command::new(exe_path)
        .arg("--workspace")
        .arg(trimmed_path)
        .spawn()
        .map_err(|err| format!("Failed to spawn new app instance: {}", err))?;

    Ok(true)
}

fn encode_query_component(value: &str) -> String {
    const HEX: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(value.len());

    for &b in value.as_bytes() {
        let is_unreserved = b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~');

        if is_unreserved {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
    }

    out
}

fn workspace_window_title(workspace_path: &str) -> String {
    let trimmed = workspace_path.trim();
    if trimmed.is_empty() {
        return "AIRIS".to_string();
    }

    let path = std::path::Path::new(trimmed);
    path.components()
        .rev()
        .find_map(|component| match component {
            std::path::Component::Normal(name) => name.to_str(),
            _ => None,
        })
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(trimmed)
        .to_string()
}

#[tauri::command]
fn open_workspace_window(app: tauri::AppHandle, workspace_path: String) -> Result<bool, String> {
    let trimmed_path = workspace_path.trim();
    if trimmed_path.is_empty() {
        return Err("Workspace path is required".to_string());
    }

    println!(
        "[workspace-launch] open_workspace_window path={} ",
        trimmed_path
    );

    let label = format!(
        "workspace-{}-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_millis())
            .unwrap_or(0),
        &Uuid::new_v4().to_string()[..8]
    );

    let encoded_path = encode_query_component(trimmed_path);
    let window_url = format!("/playground?workspacePath={}", encoded_path);
    println!(
        "[workspace-launch] creating webview label={} url={}",
        label, window_url
    );

    let mut builder = WebviewWindowBuilder::new(&app, label, WebviewUrl::App(window_url.into()))
        .title(&workspace_window_title(trimmed_path))
        .center();
    builder = window_size::apply(builder);
    builder = builder
        .focused(true)
        .visible(true)
        .resizable(true)
        // Match the main window's HTTPS scheme (useHttpsScheme in tauri.conf.json).
        // Without this, dynamically-created windows default to http://tauri.localhost
        // while the main window uses https://tauri.localhost. Different origins means
        // localStorage (where API keys / settings are stored) is NOT shared between
        // the main window and workspace windows in production builds — causing settings
        // to appear lost when opening a new folder/workspace. In dev both windows load
        // from the devUrl so they already share an origin.
        .use_https_scheme(true);

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(TitleBarStyle::Overlay)
            .hidden_title(true);
    }

    // Enable DevTools only in debug builds for development
    #[cfg(debug_assertions)]
    {
        builder = builder.devtools(true);
    }

    builder
        .build()
        .map_err(|error| format!("Failed to create workspace window: {}", error))?;

    println!("[workspace-launch] workspace window created successfully");

    Ok(true)
}

fn check_server_running(port: u16) -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{}", port).parse().unwrap(),
        Duration::from_millis(500),
    )
    .is_ok()
}

fn pick_server_port() -> std::io::Result<u16> {
    // Always use an ephemeral loopback port to avoid collisions with stale
    // sidecars or other local services (which caused intermittent EADDRINUSE
    // crashes in production app launches).
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let port = listener.local_addr()?.port();
    drop(listener);
    Ok(port)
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

fn sidecar_log_path<R: Runtime>(app_handle: &tauri::AppHandle<R>) -> PathBuf {
    let mut path = app_handle
        .path()
        .app_local_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir());
    path.push("logs");
    let _ = std::fs::create_dir_all(&path);
    path.push("sidecar.log");
    path
}

fn write_sidecar_log(log: &Mutex<File>, prefix: &str, line: &[u8]) {
    let text = String::from_utf8_lossy(line);
    let now = std::time::SystemTime::now();
    let since_epoch = now
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();
    let secs = since_epoch.as_secs();
    let millis = since_epoch.subsec_millis();
    if let Ok(mut file) = log.lock() {
        let _ = writeln!(file, "[{}.{}] {} {}", secs, millis, prefix, text.trim_end());
    }
}

/// Start the agent backend server using the bundled node sidecar and server bundle.
/// Uses Tauri's shell plugin so the externalBin sidecar capability is respected.
fn start_bundled_server<R: Runtime>(
    app_handle: &tauri::AppHandle<R>,
    server_bundle: &PathBuf,
    port: u16,
    token: &str,
    log_path: &PathBuf,
) -> Result<CommandChild, String> {
    println!("[server] Starting bundled server via sidecar…");
    println!("[server]   bundle: {:?}", server_bundle);
    println!("[server]   port:   {}", port);
    println!("[server]   log:    {:?}", log_path);

    // The bundled sidecar must be declared as an externalBin named "node".
    let sidecar = app_handle
        .shell()
        .sidecar("node")
        .map_err(|e| format!("Failed to create node sidecar command: {}", e))?;
    let node_env = if cfg!(debug_assertions) {
        "development"
    } else {
        "production"
    };

    let (mut rx, child) = sidecar
        .args([server_bundle.to_string_lossy().as_ref()])
        .env("PORT", port.to_string())
        .env("NODE_ENV", node_env)
        .env("TAURI_BUNDLED", "1")
        .env("IRIS_DESKTOP_TOKEN", token)
        .spawn()
        .map_err(|e| format!("Failed to spawn node sidecar: {}", e))?;

    // Stream sidecar stdout/stderr to a file and the macOS unified log.
    let log_file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|e| format!("Failed to open sidecar log file: {}", e))?;
    let log_file_err = log_file
        .try_clone()
        .map_err(|e| format!("Failed to clone sidecar log file: {}", e))?;
    let emit_handle = app_handle.clone();

    tauri::async_runtime::spawn(async move {
        let out_log = Arc::new(Mutex::new(log_file));
        let err_log = Arc::new(Mutex::new(log_file_err));
        while let Some(event) = rx.recv().await {
            let event: CommandEvent = event;
            match event {
                CommandEvent::Stdout(line) => {
                    let text = String::from_utf8_lossy(&line);
                    println!("[sidecar stdout] {}", text.trim_end());
                    write_sidecar_log(&out_log, "OUT", &line);
                    let _ = emit_handle.emit("sidecar-stdout", text.to_string());
                }
                CommandEvent::Stderr(line) => {
                    let text = String::from_utf8_lossy(&line);
                    eprintln!("[sidecar stderr] {}", text.trim_end());
                    write_sidecar_log(&err_log, "ERR", &line);
                    let _ = emit_handle.emit("sidecar-stderr", text.to_string());
                }
                CommandEvent::Error(err) => {
                    eprintln!("[sidecar error] {}", err);
                    write_sidecar_log(&err_log, "ERR", err.to_string().as_bytes());
                }
                CommandEvent::Terminated(payload) => {
                    let msg = format!(
                        "sidecar terminated: code={:?} signal={:?}",
                        payload.code, payload.signal
                    );
                    println!("[{}]", msg);
                    write_sidecar_log(&err_log, "ERR", msg.as_bytes());
                }
                _ => {}
            }
        }
    });

    Ok(child)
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

/// Trait wrapper so the bundled sidecar (CommandChild) and dev fallback (std::process::Child)
/// can both be stored and killed on exit.
trait ServerChild: Send {
    fn pid(&self) -> u32;
    fn kill_and_wait(&mut self) -> std::io::Result<()>;
}

struct BundledServerChild(Option<CommandChild>);
impl ServerChild for BundledServerChild {
    fn pid(&self) -> u32 {
        self.0.as_ref().map(|c| c.pid()).unwrap_or(0)
    }

    fn kill_and_wait(&mut self) -> std::io::Result<()> {
        if let Some(child) = self.0.take() {
            child
                .kill()
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
        }
        Ok(())
    }
}

struct DevServerChild(Option<Child>);
impl ServerChild for DevServerChild {
    fn pid(&self) -> u32 {
        self.0.as_ref().map(|c| c.id()).unwrap_or(0)
    }

    fn kill_and_wait(&mut self) -> std::io::Result<()> {
        if let Some(mut child) = self.0.take() {
            child.kill()?;
            let _ = child.wait();
        }
        Ok(())
    }
}

fn main() {
    let server_process: Arc<Mutex<Option<Box<dyn ServerChild>>>> = Arc::new(Mutex::new(None));
    let server_for_setup = server_process.clone();
    let server_for_exit = server_process.clone();
    let pending_initial_workspace: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let pending_for_setup = pending_initial_workspace.clone();
    let pending_for_run = pending_initial_workspace.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_cli::init())
        .manage(Arc::new(TerminalManager::new()))
        .on_menu_event(|app, event| {
            let event_name = match event.id().0.as_str() {
                "open-folder" => Some("airis-menu-open-folder"),
                "new-file" => Some("airis-menu-new-file"),
                "new-folder" => Some("airis-menu-new-folder"),
                "open-recent" => Some("airis-menu-open-recent"),
                "close-workspace" => Some("airis-menu-close-workspace"),
                "new-window" => Some("airis-menu-new-window"),
                "refresh-workspace" => Some("airis-menu-refresh-workspace"),
                "search" => Some("airis-menu-search"),
                "navigate-back" => Some("airis-menu-navigate-back"),
                "navigate-forward" => Some("airis-menu-navigate-forward"),
                "documentation" => Some("airis-menu-documentation"),
                "report-issue" => Some("airis-menu-report-issue"),
                _ => None,
            };

            if let Some(event_name) = event_name {
                if let Err(error) = app.emit(event_name, ()) {
                    eprintln!("[menu] Failed to emit {}: {}", event_name, error);
                }
            }
        })
        .setup(move |app| {
            let about = SubmenuBuilder::new(app, "AIRIS")
                .item(&PredefinedMenuItem::about(app, Some("About AIRIS"), None)?)
                .separator()
                .item(&PredefinedMenuItem::quit(app, Some("Quit AIRIS"))?)
                .build()?;
            let file = SubmenuBuilder::new(app, "File")
                .item(&MenuItemBuilder::with_id("new-file", "New File").build(app)?)
                .item(&MenuItemBuilder::with_id("new-folder", "New Folder").build(app)?)
                .separator()
                .item(&MenuItemBuilder::with_id("open-folder", "Open Folder…")
                    .accelerator("CmdOrCtrl+O")
                    .build(app)?)
                .item(&MenuItemBuilder::with_id("new-window", "Open Folder in New Window…")
                    .accelerator("CmdOrCtrl+Shift+O")
                    .build(app)?)
                .separator()
                .item(&SubmenuBuilder::with_id(app, "open-recent", "Open Recent")
                    .item(&MenuItemBuilder::with_id("open-recent", "No Recent Workspaces").build(app)?)
                    .build()?)
                .separator()
                .item(&MenuItemBuilder::with_id("close-workspace", "Close Workspace")
                    .accelerator("CmdOrCtrl+W")
                    .build(app)?)
                .separator()
                .item(&MenuItemBuilder::with_id("refresh-workspace", "Refresh Workspace")
                    .accelerator("CmdOrCtrl+R")
                    .build(app)?)
                .build()?;
            let edit = SubmenuBuilder::new(app, "Edit")
                .item(&PredefinedMenuItem::undo(app, None)?)
                .item(&PredefinedMenuItem::redo(app, None)?)
                .separator()
                .item(&PredefinedMenuItem::cut(app, None)?)
                .item(&PredefinedMenuItem::copy(app, None)?)
                .item(&PredefinedMenuItem::paste(app, None)?)
                .item(&PredefinedMenuItem::select_all(app, None)?)
                .build()?;
            let view = SubmenuBuilder::new(app, "View")
                .item(&MenuItemBuilder::with_id("search", "Search")
                    .accelerator("CmdOrCtrl+Shift+F")
                    .build(app)?)
                .item(&MenuItemBuilder::with_id("navigate-back", "Back")
                    .accelerator("Alt+Left")
                    .build(app)?)
                .item(&MenuItemBuilder::with_id("navigate-forward", "Forward")
                    .accelerator("Alt+Right")
                    .build(app)?)
                .separator()
                .item(&PredefinedMenuItem::fullscreen(app, None)?)
                .build()?;
            let window = SubmenuBuilder::new(app, "Window")
                .item(&PredefinedMenuItem::minimize(app, None)?)
                .item(&PredefinedMenuItem::maximize(app, None)?)
                .item(&PredefinedMenuItem::close_window(app, None)?)
                .separator()
                .item(&PredefinedMenuItem::bring_all_to_front(app, None)?)
                .build()?;
            let help = SubmenuBuilder::new(app, "Help")
                .item(&MenuItemBuilder::with_id("documentation", "AIRIS Documentation")
                    .build(app)?)
                .item(&MenuItemBuilder::with_id("report-issue", "Report an Issue")
                    .build(app)?)
                .build()?;
            let menu = MenuBuilder::new(app)
                .items(&[&about, &file, &edit, &view, &window, &help])
                .build()?;

            app.set_menu(menu)?;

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
            let bundle = find_server_bundle(app);
            let app_handle = app.handle().clone();
            let log_path = sidecar_log_path(&app_handle);

            let started = if let Some(bundle_path) = bundle.clone() {
                match start_bundled_server(&app_handle, &bundle_path, port, &token, &log_path) {
                    Ok(child) => {
                        println!("[server] Started with PID: {}", child.pid());
                        *server_for_setup.lock().unwrap() = Some(Box::new(BundledServerChild(Some(child))));
                        true
                    }
                    Err(e) => {
                        eprintln!("[server] Bundled start failed: {}", e);
                        false
                    }
                }
            } else {
                eprintln!("[server] Bundled server bundle not found, trying fallback…");
                false
            };

            // ── Fallback: development-mode server ──────────────────
            if !started {
                match start_dev_server(port, &token) {
                    Ok(child) => {
                        println!("[server] Fallback started with PID: {}", child.id());
                        *server_for_setup.lock().unwrap() = Some(Box::new(DevServerChild(Some(child))));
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

            // ── Apply initial workspace from CLI (--workspace) ───────
            if let Some(initial_workspace) = initial_workspace_from_cli(app) {
                println!(
                    "[workspace-launch] CLI workspace argument detected: {}",
                    initial_workspace
                );
                // Store for a second-chance apply at runtime-ready in case the
                // main window is not yet available during setup.
                if let Ok(mut pending) = pending_for_setup.lock() {
                    *pending = Some(initial_workspace.clone());
                }

                if apply_initial_workspace_to_main_window(&app_handle, &initial_workspace).is_ok()
                {
                    if let Ok(mut pending) = pending_for_setup.lock() {
                        *pending = None;
                    }
                }
            }
            // ── Start dock-menu click handler (macOS recent workspaces) ─
            if let Err(_) = catch_unwind(AssertUnwindSafe(|| {
                start_dock_menu_handler(&app_handle);
            })) {
                eprintln!(
                    "[dock-menu] Initialization panicked during app launch; continuing without dock menu"
                );
            }
            // ── Watchdog: restart sidecar if it dies ───────────────
            if started {
                let watchdog_child = server_process.clone();
                let watchdog_handle = app_handle.clone();
                let watchdog_bundle = bundle.unwrap();
                let watchdog_token = token.clone();
                let watchdog_log = log_path.clone();
                std::thread::spawn(move || {
                    // Give the initial startup time to settle before monitoring.
                    std::thread::sleep(Duration::from_secs(30));
                    loop {
                        std::thread::sleep(Duration::from_secs(10));
                        if check_server_running(port) {
                            continue;
                        }
                        eprintln!("[server] Watchdog: sidecar not responding on port {}, restarting…", port);
                        if let Ok(mut guard) = watchdog_child.lock() {
                            if let Some(ref mut child) = *guard {
                                let _ = child.kill_and_wait();
                            }
                            *guard = None;
                            match start_bundled_server(&watchdog_handle, &watchdog_bundle, port, &watchdog_token, &watchdog_log) {
                                Ok(child) => {
                                    println!("[server] Watchdog restarted sidecar with PID: {}", child.pid());
                                    *guard = Some(Box::new(BundledServerChild(Some(child))));
                                }
                                Err(e) => {
                                    eprintln!("[server] Watchdog failed to restart sidecar: {}", e);
                                }
                            }
                        }
                    }
                });
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            get_desktop_token,
            get_agent_port,
            open_workspace_window,
            open_workspace_in_new_instance,
            note_recent_workspace,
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
            git::get_git_file_blame,
            git::get_git_show_commit,
            git::stage_git_file,
            git::unstage_git_file,
            git::discard_git_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(move |app_handle, event| {
            if let tauri::RunEvent::Ready = &event {
                let pending_workspace = pending_for_run
                    .lock()
                    .ok()
                    .and_then(|pending| pending.clone());

                if let Some(workspace) = pending_workspace {
                    println!(
                        "[workspace-launch] Applying deferred CLI workspace on ready: {}",
                        workspace
                    );
                    if apply_initial_workspace_to_main_window(app_handle, &workspace).is_ok() {
                        if let Ok(mut pending) = pending_for_run.lock() {
                            *pending = None;
                        }
                    }
                }
            }

            // ── Handle Dock / Finder open requests on macOS ────────
            if let tauri::RunEvent::Opened { urls } = &event {
                println!("[dock-menu] Received Opened event with {} URL(s)", urls.len());
                for url in urls {
                    if let Err(err) = handle_opened_url(app_handle, url) {
                        eprintln!("[dock-menu] Failed to handle opened URL {}: {}", url, err);
                    }
                }
            }

            // ── Kill server when the app exits ─────────────────────
            if let tauri::RunEvent::ExitRequested { .. } = &event {
                if let Ok(mut guard) = server_for_exit.lock() {
                    if let Some(ref mut child) = *guard {
                        println!("[server] Shutting down (PID: {})…", child.pid());
                        let _ = child.kill_and_wait();
                        println!("[server] Stopped");
                    }
                }
            }
        });
}
