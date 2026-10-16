use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{mpsc::Sender, Mutex, OnceLock};
use tauri::{AppHandle, Manager, Runtime};
use url::Url;

static DOCK_MENU_CLICK_TX: OnceLock<Mutex<Sender<String>>> = OnceLock::new();
static WORKSPACE_WINDOWS: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

fn workspace_windows() -> &'static Mutex<HashMap<String, String>> {
    WORKSPACE_WINDOWS.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn register_workspace_window(window_label: &str, workspace_path: &str) {
    if let Ok(mut windows) = workspace_windows().lock() {
        windows.insert(window_label.to_string(), workspace_path.to_string());
    }
}

pub fn unregister_workspace_window(window_label: &str) {
    if let Ok(mut windows) = workspace_windows().lock() {
        windows.remove(window_label);
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use super::DOCK_MENU_CLICK_TX;
    use objc2::ffi;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyClass, AnyObject, ProtocolObject, Sel};
    use objc2::{msg_send, sel};
    use objc2::{MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{
        NSApplication, NSApplicationDelegate, NSDocumentController, NSMenu, NSMenuItem,
    };
    use objc2_foundation::{ns_string, NSString};
    use std::collections::VecDeque;
    use std::mem;
    use std::sync::Mutex;

    const MAX_RECENTS: usize = 10;
    static RECENTS: Mutex<VecDeque<(String, String)>> = Mutex::new(VecDeque::new());

    /// Format a dock-menu title as "name — parentFolder".
    fn format_name_title(name: &str, path: &str) -> String {
        let path_ref = std::path::Path::new(path);
        if let Some(parent_name) = path_ref
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
        {
            format!("{} — {}", name, parent_name)
        } else {
            name.to_string()
        }
    }

    fn app_delegate_as_any(obj: &ProtocolObject<dyn NSApplicationDelegate>) -> &AnyObject {
        // SAFETY: ProtocolObject is repr(C) with AnyObject as the first field.
        unsafe { &*(obj as *const ProtocolObject<dyn NSApplicationDelegate> as *const AnyObject) }
    }

    fn snapshot_recents() -> Vec<(String, String)> {
        let recents = RECENTS.lock().unwrap_or_else(|e| e.into_inner());
        recents.iter().cloned().collect()
    }

    /// Build a dock-menu item that opens a workspace when clicked.
    fn workspace_menu_item(
        name: &str,
        path: &str,
        target: &AnyObject,
        action: objc2::runtime::Sel,
        mtm: MainThreadMarker,
    ) -> Retained<NSMenuItem> {
        // Title format matches VS Code: "name — parent"
        let title = format_name_title(name, path);
        let ns_title = NSString::from_str(&title);
        let empty_key = ns_string!("");

        let item = unsafe {
            NSMenuItem::initWithTitle_action_keyEquivalent(
                NSMenuItem::alloc(mtm),
                &ns_title,
                Some(action),
                &empty_key,
            )
        };

        // Store the full path so the action handler can open it.
        let ns_path = NSString::from_str(path);
        let any_path: Retained<AnyObject> = ns_path.into();
        unsafe {
            item.setTarget(Some(target));
            item.setRepresentedObject(Some(&any_path));
        }

        item
    }

    /// Ensure the dock tile refreshes after recents change.
    fn update_dock_menu() {
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let app = NSApplication::sharedApplication(mtm);
        let dock_tile = app.dockTile();
        dock_tile.display();
    }

    /// Create the NSMenu shown in the dock menu callback.
    fn build_dock_menu(recents: &[(String, String)], target: &AnyObject) -> Retained<NSMenu> {
        // SAFETY: Tauri setup/commands run on the main thread on macOS.
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let menu = NSMenu::new(mtm);

        if recents.is_empty() {
            let item = unsafe {
                NSMenuItem::initWithTitle_action_keyEquivalent(
                    NSMenuItem::alloc(mtm),
                    ns_string!("No Recent Workspaces"),
                    None,
                    ns_string!(""),
                )
            };
            item.setEnabled(false);
            menu.addItem(&item);
            return menu;
        }

        let action = sel!(openWorkspace:);

        for (name, path) in recents {
            let item = workspace_menu_item(name, path, target, action, mtm);
            menu.addItem(&item);
        }

        menu
    }

    unsafe extern "C-unwind" fn application_dock_menu(
        this: &AnyObject,
        _cmd: Sel,
        _sender: &NSApplication,
    ) -> *mut NSMenu {
        let snapshot = snapshot_recents();
        let menu = build_dock_menu(&snapshot, this);
        Retained::autorelease_return(menu)
    }

    unsafe extern "C-unwind" fn open_workspace_action(
        _this: &AnyObject,
        _cmd: Sel,
        sender: &AnyObject,
    ) {
        let represented: Option<Retained<AnyObject>> = msg_send![sender, representedObject];

        if let Some(obj) = represented {
            if let Ok(ns_string) = obj.downcast::<NSString>() {
                let path = ns_string.to_string();
                if let Some(tx) = DOCK_MENU_CLICK_TX.get() {
                    if let Ok(tx) = tx.lock() {
                        let _ = tx.send(path);
                    }
                }
            }
        }
    }

    /// Register the dock menu selectors on Tao's NSApplication delegate class.
    pub fn install_dock_menu_delegate_methods() {
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let app = NSApplication::sharedApplication(mtm);
        let Some(delegate) = app.delegate() else {
            eprintln!("[dock-menu] NSApplication delegate not available; dock menu hook skipped");
            return;
        };

        let delegate_any = app_delegate_as_any(delegate.as_ref());
        let delegate_class: *const AnyClass = unsafe { msg_send![delegate_any, class] };
        let delegate_class = delegate_class as *mut AnyClass;

        let has_dock_menu_selector: bool =
            unsafe { msg_send![delegate_any, respondsToSelector: sel!(applicationDockMenu:)] };
        if !has_dock_menu_selector {
            let added = unsafe {
                ffi::class_addMethod(
                    delegate_class,
                    sel!(applicationDockMenu:),
                    mem::transmute::<unsafe extern "C-unwind" fn(_, _, _) -> _, objc2::runtime::Imp>(
                        application_dock_menu,
                    ),
                    c"@@:@".as_ptr(),
                )
            };
            if !bool::from(added) {
                eprintln!(
                    "[dock-menu] Failed to add applicationDockMenu: selector to app delegate class"
                );
            }
        }

        let has_open_workspace_selector: bool =
            unsafe { msg_send![delegate_any, respondsToSelector: sel!(openWorkspace:)] };
        if !has_open_workspace_selector {
            let added = unsafe {
                ffi::class_addMethod(
                    delegate_class,
                    sel!(openWorkspace:),
                    mem::transmute::<unsafe extern "C-unwind" fn(_, _, _), objc2::runtime::Imp>(
                        open_workspace_action,
                    ),
                    c"v@:@".as_ptr(),
                )
            };
            if !bool::from(added) {
                eprintln!(
                    "[dock-menu] Failed to add openWorkspace: selector to app delegate class"
                );
            }
        }
    }

    /// Add or bump a workspace in the recent list and refresh the dock menu.
    pub fn note_workspace_opened(name: &str, path: &str) {
        let mut recents = RECENTS.lock().unwrap_or_else(|e| e.into_inner());

        recents.retain(|(_, p)| p != path);
        recents.push_front((name.to_string(), path.to_string()));
        while recents.len() > MAX_RECENTS {
            recents.pop_back();
        }

        drop(recents);

        let _ = name;
        update_dock_menu();
    }

    /// Read NSDocumentController's persisted recent-document list and rebuild
    /// our in-memory dock menu from it. This makes recent workspaces survive
    /// app restarts.
    pub fn sync_recent_documents() {
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let controller = NSDocumentController::sharedDocumentController(mtm);
        let urls = controller.recentDocumentURLs();

        let mut recents = RECENTS.lock().unwrap_or_else(|e| e.into_inner());
        recents.clear();

        for i in 0..urls.count() {
            let url = urls.objectAtIndex(i);
            if let Some(path_ns) = url.path() {
                let path = path_ns.to_string();
                let name = std::path::Path::new(&path)
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(&path)
                    .to_string();
                recents.push_back((name, path));
            }
        }

        while recents.len() > MAX_RECENTS {
            recents.pop_back();
        }

        drop(recents);

        update_dock_menu();
    }
}

/// Start the background thread that handles dock-menu workspace clicks and
/// install the macOS delegate-based dock menu callback.
pub fn start_dock_menu_handler<R: Runtime>(app_handle: &AppHandle<R>) {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel::<String>();
        let _ = DOCK_MENU_CLICK_TX.set(Mutex::new(tx));

        let app_handle = app_handle.clone();
        std::thread::spawn(move || {
            while let Ok(workspace_path) = rx.recv() {
                println!(
                    "[dock-menu] Clicked workspace from dock menu: {}",
                    workspace_path
                );
                if let Err(err) = open_workspace_window_or_focus(&app_handle, &workspace_path) {
                    eprintln!("[dock-menu] Failed to open workspace: {}", err);
                }
            }
        });

        macos::install_dock_menu_delegate_methods();
        macos::sync_recent_documents();
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app_handle;
    }
}

/// Register a workspace folder with the macOS Recent Documents list and update
/// the custom dock tile menu so it appears in the Dock (like VS Code's recent
/// workspaces).
///
/// On non-macOS platforms this is a no-op.
#[tauri::command]
pub fn note_recent_workspace(
    app_handle: tauri::AppHandle,
    window: tauri::WebviewWindow,
    workspace_path: String,
) -> Result<bool, String> {
    let trimmed_path = workspace_path.trim();
    if trimmed_path.is_empty() {
        return Err("Workspace path is required".to_string());
    }

    let path_buf = PathBuf::from(trimmed_path);
    if !path_buf.exists() {
        return Err(format!("Workspace path does not exist: {}", trimmed_path));
    }

    #[cfg(target_os = "macos")]
    let _name = path_buf
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(trimmed_path)
        .to_string();
    let window_title = workspace_window_title(trimmed_path);

    // Replace the default app title as soon as a workspace is opened.
    let _ = window.set_title(&window_title);
    sync_workspace_window_titles(&app_handle, trimmed_path, &window_title);

    #[cfg(target_os = "macos")]
    {
        use objc2::MainThreadMarker;
        use objc2_app_kit::NSDocumentController;
        use objc2_foundation::{NSString, NSURL};

        println!("[dock-menu] Registering recent workspace: {}", trimmed_path);

        // SAFETY: Tauri commands run on the main thread on macOS.
        let mtm = unsafe { MainThreadMarker::new_unchecked() };
        let controller = NSDocumentController::sharedDocumentController(mtm);
        let ns_path = NSString::from_str(trimmed_path);
        let url = NSURL::fileURLWithPath_isDirectory(&ns_path, true);
        controller.noteNewRecentDocumentURL(&url);

        // Also update the custom dock tile menu.
        // macos::note_workspace_opened(&name, trimmed_path);

        println!("[dock-menu] Registered recent workspace successfully");
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = trimmed_path;
    }

    Ok(true)
}

/// Read the `--workspace` CLI argument, if present.
pub fn initial_workspace_from_cli<R: Runtime>(app: &tauri::App<R>) -> Option<String> {
    use tauri_plugin_cli::CliExt;

    let matches = app.cli().matches().ok()?;
    let workspace_arg = matches.args.get("workspace")?;

    match &workspace_arg.value {
        serde_json::Value::String(path) if !path.trim().is_empty() => Some(path.trim().to_string()),
        _ => None,
    }
}

/// Build the playground URL for a workspace path.
fn workspace_url(workspace_path: &str, base_url: Option<&Url>) -> Result<Url, String> {
    let encoded = encode_query_component(workspace_path);
    if let Some(base) = base_url {
        let mut url = base.clone();
        url.set_path("/playground");
        url.set_query(Some(&format!("workspacePath={}", encoded)));
        url.set_fragment(None);
        return Ok(url);
    }

    let url_str = format!(
        "https://tauri.localhost/playground?workspacePath={}",
        encoded
    );
    Url::parse(&url_str).map_err(|e| format!("Failed to parse workspace URL: {}", e))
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

fn sync_workspace_window_titles<R: Runtime>(
    app_handle: &AppHandle<R>,
    workspace_path: &str,
    title: &str,
) {
    let normalized_target = std::path::Path::new(workspace_path)
        .canonicalize()
        .unwrap_or_else(|_| PathBuf::from(workspace_path));

    for window in app_handle.webview_windows().values() {
        if let Ok(current_url) = window.url() {
            if let Some(current_path) = extract_workspace_path_from_url(&current_url) {
                let normalized_current = std::path::Path::new(&current_path)
                    .canonicalize()
                    .unwrap_or_else(|_| PathBuf::from(&current_path));

                if normalized_current == normalized_target {
                    let _ = window.set_title(title);
                }
            }
        }
    }
}

/// Apply an initial workspace path to the main window by navigating it to the
/// playground URL with the workspace query parameter.
pub fn apply_initial_workspace_to_main_window<R: Runtime>(
    app_handle: &AppHandle<R>,
    workspace_path: &str,
) -> Result<(), String> {
    let trimmed_path = workspace_path.trim();
    if trimmed_path.is_empty() {
        return Err("Workspace path is required".to_string());
    }

    println!(
        "[workspace-launch] Applying initial workspace to main window: {}",
        trimmed_path
    );

    if let Some(window) = app_handle.get_webview_window("main") {
        let base = window
            .url()
            .map_err(|e| format!("Failed to read main window URL: {}", e))?;
        let url = workspace_url(trimmed_path, Some(&base))?;
        let _ = window.set_title(&workspace_window_title(trimmed_path));
        window
            .navigate(url)
            .map_err(|e| format!("Failed to navigate main window: {}", e))?;
        println!("[workspace-launch] Main window navigated to workspace");
    } else {
        println!("[workspace-launch] Main window not found; skipping navigation");
    }

    Ok(())
}

/// Try to open a URL that the user selected from the Dock Recent Documents
/// menu (or another system open request) as an AIRIS workspace.
pub fn handle_opened_url<R: Runtime>(app_handle: &AppHandle<R>, url: &Url) -> Result<bool, String> {
    println!("[dock-menu] Handling opened URL: {}", url);

    match url.scheme() {
        "file" => {
            let path = url
                .to_file_path()
                .map_err(|_| format!("Invalid file URL: {}", url))?
                .to_string_lossy()
                .to_string();

            if path.trim().is_empty() {
                return Err("Opened file URL has no path".to_string());
            }

            // If it's an .airis workspace descriptor file, resolve to the
            // directory it describes. For now, treat any file as its parent
            // folder (matching existing workspace semantics).
            let path_buf = PathBuf::from(&path);
            let workspace_path = if path_buf.is_file() {
                path_buf
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|| path_buf.to_string_lossy().to_string())
            } else {
                path
            };

            open_workspace_window_or_focus(app_handle, &workspace_path)?;
            Ok(true)
        }
        "airis" => {
            // Reserved for future custom URL scheme handling.
            println!("[dock-menu] Ignoring airis scheme URL: {}", url);
            Ok(false)
        }
        _ => {
            println!(
                "[dock-menu] Ignoring unsupported URL scheme: {}",
                url.scheme()
            );
            Ok(false)
        }
    }
}

/// Open a workspace in a new window, focus an existing window with the same
/// workspace, or navigate the main window if it is still at the empty
/// `/playground` landing page.
pub(crate) fn open_workspace_window_or_focus<R: Runtime>(
    app_handle: &AppHandle<R>,
    workspace_path: &str,
) -> Result<(), String> {
    let normalized_target = std::path::Path::new(workspace_path)
        .canonicalize()
        .unwrap_or_else(|_| PathBuf::from(workspace_path));

    // Try to find an existing window already showing this workspace. The URL
    // query is removed during startup, so prefer the Rust-side association
    // maintained by the frontend and keep the URL as a launch-time fallback.
    for window in app_handle.webview_windows().values() {
        let registered_path = workspace_windows()
            .lock()
            .ok()
            .and_then(|windows| windows.get(window.label()).cloned());
        let current_path = registered_path.or_else(|| {
            window
                .url()
                .ok()
                .and_then(|url| extract_workspace_path_from_url(&url))
        });
        if let Some(current_path) = current_path {
            let normalized_current = std::path::Path::new(&current_path)
                .canonicalize()
                .unwrap_or_else(|_| PathBuf::from(&current_path));
            if normalized_current == normalized_target {
                println!(
                    "[dock-menu] Focusing existing window for workspace: {}",
                    workspace_path
                );
                let _ = window.set_focus();
                return Ok(());
            }
        }
    }

    // If the only window is the main window at the empty playground page,
    // navigate it instead of spawning a second window.
    let windows = app_handle.webview_windows();
    if windows.len() == 1 {
        if let Some(main_window) = windows.get("main") {
            if let Ok(main_url) = main_window.url() {
                let is_empty_playground = main_url.path() == "/playground"
                    && extract_workspace_path_from_url(&main_url).is_none();
                if is_empty_playground {
                    println!(
                        "[dock-menu] Navigating main window to workspace: {}",
                        workspace_path
                    );
                    let url = workspace_url(workspace_path, Some(&main_url))?;
                    let _ = main_window.set_title(&workspace_window_title(workspace_path));
                    return main_window
                        .navigate(url)
                        .map_err(|e| format!("Failed to navigate main window: {}", e));
                }
            }
        }
    }

    // No existing window — open a new one using the same command path as the
    // frontend's "Open in New Window" flow.
    open_new_workspace_window(app_handle, workspace_path)
}

fn open_new_workspace_window<R: Runtime>(
    app_handle: &AppHandle<R>,
    workspace_path: &str,
) -> Result<(), String> {
    let encoded = encode_query_component(workspace_path);
    let window_url = format!("/playground?workspacePath={}", encoded);
    let label = format!(
        "workspace-{}-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0),
        &uuid::Uuid::new_v4().to_string()[..8]
    );

    println!(
        "[dock-menu] Creating new workspace window label={} url={}",
        label, window_url
    );

    let mut builder = tauri::WebviewWindowBuilder::new(
        app_handle,
        label,
        tauri::WebviewUrl::App(window_url.into()),
    )
    .title(&workspace_window_title(workspace_path))
    .center();
    builder = crate::window_size::apply(builder);
    builder = builder
        .focused(true)
        .visible(true)
        .resizable(true)
        .use_https_scheme(true);

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
    }

    #[cfg(debug_assertions)]
    {
        builder = builder.devtools(true);
    }

    builder
        .build()
        .map_err(|e| format!("Failed to create workspace window: {}", e))?;

    Ok(())
}

/// Extract the `workspacePath` query parameter from a Tauri webview URL.
fn extract_workspace_path_from_url(url: &Url) -> Option<String> {
    url.query_pairs()
        .find(|(key, _)| key == "workspacePath")
        .map(|(_, value): (std::borrow::Cow<'_, str>, std::borrow::Cow<'_, str>)| value.to_string())
}

/// Percent-encode a query component using RFC 3986 unreserved characters.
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
