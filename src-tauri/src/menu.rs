use tauri::{
    menu::{Menu, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder},
    AppHandle, Emitter, Manager, Runtime,
};
use tauri_plugin_shell::ShellExt;

pub fn handle_menu_event(app: &AppHandle, event: tauri::menu::MenuEvent) {
    let event_id = event.id().0.as_str();

    match event_id {
        "new-window" => {
            if let Err(error) = crate::create_empty_workspace_window(app) {
                eprintln!("[menu] Failed to open new window: {}", error);
            }
            return;
        }
        "documentation" => {
            if let Err(error) = app
                .shell()
                .open("https://iris.4onstudio.com/docs", None)
            {
                eprintln!("[menu] Failed to open documentation: {}", error);
            }
            return;
        }
        "report-issue" => {
            if let Err(error) = app
                .shell()
                .open("https://github.com/4onstudios/iris/issues", None)
            {
                eprintln!("[menu] Failed to open issue tracker: {}", error);
            }
            return;
        }
        _ => {}
    }

    let event_name = match event_id {
        "open-folder" => Some("airis-menu-open-folder"),
        "new-file" => Some("airis-menu-new-file"),
        "new-folder" => Some("airis-menu-new-folder"),
        "open-recent" => Some("airis-menu-open-recent"),
        "close-workspace" => Some("airis-menu-close-workspace"),
        "refresh-workspace" => Some("airis-menu-refresh-workspace"),
        "search" => Some("airis-menu-search"),
        "navigate-back" => Some("airis-menu-navigate-back"),
        "navigate-forward" => Some("airis-menu-navigate-forward"),
        _ => None,
    };

    if let Some(event_name) = event_name {
        let windows = app.webview_windows();
        let Some(window) = windows
            .values()
            .find(|window| window.is_focused().unwrap_or(false))
        else {
            eprintln!("[menu] No focused webview for {}", event_name);
            return;
        };
        let window_label = window.label().to_string();

        if let Err(error) = app.emit_to(&window_label, event_name, ()) {
            eprintln!(
                "[menu] Failed to emit {} to {}: {}",
                event_name,
                window_label,
                error
            );
        }
    }
}

pub fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let about = SubmenuBuilder::new(app, "AIRIS")
        .item(&PredefinedMenuItem::about(app, Some("About AIRIS"), None)?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, Some("Quit AIRIS"))?)
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&MenuItemBuilder::with_id("new-file", "New File").build(app)?)
        .item(&MenuItemBuilder::with_id("new-folder", "New Folder").build(app)?)
        .separator()
        .item(
            &MenuItemBuilder::with_id("open-folder", "Open Folder…")
                .accelerator("CmdOrCtrl+O")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("new-window", "New Window")
                .accelerator("CmdOrCtrl+Shift+O")
                .build(app)?,
        )
        .separator()
        .item(
            &SubmenuBuilder::with_id(app, "open-recent", "Open Recent")
                .item(
                    &MenuItemBuilder::with_id("no-recent-workspaces", "No Recent Workspaces")
                        .enabled(false)
                        .build(app)?,
                )
                .build()?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("close-workspace", "Close Workspace")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("refresh-workspace", "Refresh Workspace")
                .accelerator("CmdOrCtrl+R")
                .build(app)?,
        )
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
        .item(
            &MenuItemBuilder::with_id("search", "Search")
                .accelerator("CmdOrCtrl+Shift+F")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("navigate-back", "Back")
                .accelerator("Alt+ArrowLeft")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("navigate-forward", "Forward")
                .accelerator("Alt+ArrowRight")
                .build(app)?,
        )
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
        .item(
            &MenuItemBuilder::with_id("documentation", "AIRIS Documentation").build(app)?,
        )
        .item(&MenuItemBuilder::with_id("report-issue", "Report an Issue").build(app)?)
        .build()?;

    MenuBuilder::new(app)
        .items(&[&about, &file, &edit, &view, &window, &help])
        .build()
}
