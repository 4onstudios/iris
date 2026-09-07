//! Shared window sizing for every Airis window.
//!
//! The `main` window is created from `tauri.conf.json`, while workspace windows
//! are built at runtime (`main.rs` and `dock_menu.rs`). All of them must agree
//! on the same minimum size so the responsive CSS breakpoints behave the same
//! way regardless of how a window was opened.
//!
//! Keep these values in sync with `app.windows[0]` in `tauri.conf.json`.

/// Default window width on first open.
pub const DEFAULT_WIDTH: f64 = 1400.0;

/// Default window height on first open.
pub const DEFAULT_HEIGHT: f64 = 900.0;

/// Minimum window width.
///
/// The frontend stacks its panels at or below 1048px (see the coordinated
/// breakpoints in `src/styles/App.css` and `src/styles/ResizablePanel.css`),
/// so the app stays usable down to this width.
pub const MIN_WIDTH: f64 = 600.0;

/// Minimum window height.
pub const MIN_HEIGHT: f64 = 680.0;

/// Apply the shared default and minimum sizes to a window builder.
pub fn apply<'a, R, M>(
    builder: tauri::webview::WebviewWindowBuilder<'a, R, M>,
) -> tauri::webview::WebviewWindowBuilder<'a, R, M>
where
    R: tauri::Runtime,
    M: tauri::Manager<R>,
{
    builder
        .inner_size(DEFAULT_WIDTH, DEFAULT_HEIGHT)
        .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
}
