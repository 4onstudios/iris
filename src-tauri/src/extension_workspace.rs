use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{command, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct ExtensionWorkspaceRoots(Mutex<HashMap<String, WorkspaceAuthorization>>);

#[derive(Default)]
struct WorkspaceAuthorization {
    generation: u64,
    root: Option<PathBuf>,
}

impl ExtensionWorkspaceRoots {
    fn root_for(&self, label: &str) -> Result<PathBuf, String> {
        self.0
            .lock()
            .map_err(|_| "Extension workspace state is unavailable".to_string())?
            .get(label)
            .and_then(|entry| entry.root.clone())
            .ok_or_else(|| {
                "Authorize a workspace folder before accessing extension files".to_string()
            })
    }

    fn authorize_selected(
        &self,
        label: &str,
        generation: u64,
        expected: &Path,
        selected: PathBuf,
    ) -> Result<(), String> {
        if selected != expected {
            return Err("Selected folder does not match the active workspace".to_string());
        }
        let mut entries = self
            .0
            .lock()
            .map_err(|_| "Extension workspace state is unavailable".to_string())?;
        let entry = entries.entry(label.to_string()).or_default();
        if entry.generation != generation {
            return Err("Workspace changed during authorization".to_string());
        }
        entry.root = Some(selected);
        Ok(())
    }

    fn clear(&self, label: &str) -> Result<(), String> {
        let mut entries = self
            .0
            .lock()
            .map_err(|_| "Extension workspace state is unavailable".to_string())?;
        let entry = entries.entry(label.to_string()).or_default();
        entry.generation = entry.generation.wrapping_add(1);
        entry.root = None;
        Ok(())
    }
}

#[command]
pub async fn authorize_extension_workspace(
    window: WebviewWindow,
    state: tauri::State<'_, ExtensionWorkspaceRoots>,
    expected_root: String,
) -> Result<(), String> {
    let expected = Path::new(&expected_root)
        .canonicalize()
        .map_err(|error| format!("Failed to resolve workspace root: {}", error))?;
    if !expected.is_dir() {
        return Err("Workspace root is not a directory".to_string());
    }
    let generation = {
        let entries = state
            .0
            .lock()
            .map_err(|_| "Extension workspace state is unavailable".to_string())?;
        let entry = entries.get(window.label());
        if entry.and_then(|entry| entry.root.as_ref()) == Some(&expected) {
            return Ok(());
        }
        entry.map_or(0, |entry| entry.generation)
    };

    let (sender, receiver) = std::sync::mpsc::channel();
    window
        .dialog()
        .file()
        .set_title("Authorize extension access to this workspace")
        .set_directory(&expected)
        .pick_folder(move |selected| {
            let _ = sender.send(selected);
        });
    let selected = tauri::async_runtime::spawn_blocking(move || receiver.recv())
        .await
        .map_err(|error| format!("Workspace picker failed: {}", error))?
        .map_err(|error| format!("Workspace picker failed: {}", error))?
        .ok_or_else(|| "Workspace authorization cancelled".to_string())?
        .into_path()
        .map_err(|error| format!("Invalid workspace selection: {}", error))?
        .canonicalize()
        .map_err(|error| format!("Failed to resolve selected workspace: {}", error))?;
    state.authorize_selected(window.label(), generation, &expected, selected)
}

#[command]
pub fn clear_extension_workspace(
    window: WebviewWindow,
    state: tauri::State<'_, ExtensionWorkspaceRoots>,
) -> Result<(), String> {
    state.clear(window.label())
}

fn resolve_workspace_path(root: &Path, target: &Path) -> Result<PathBuf, String> {
    if !root.is_absolute() || !target.is_absolute() {
        return Err("Workspace paths must be absolute".to_string());
    }
    if target
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err("Workspace paths must not contain parent traversal".to_string());
    }

    let canonical_root = root
        .canonicalize()
        .map_err(|error| format!("Failed to resolve workspace root: {}", error))?;
    if !canonical_root.is_dir() {
        return Err("Workspace root is not a directory".to_string());
    }

    let mut missing = Vec::new();
    let mut ancestor = target;
    loop {
        match fs::symlink_metadata(ancestor) {
            Ok(_) => {
                let mut resolved = ancestor
                    .canonicalize()
                    .map_err(|error| format!("Failed to resolve workspace path: {}", error))?;
                for component in missing.iter().rev() {
                    resolved.push(component);
                }
                if !resolved.starts_with(&canonical_root) {
                    return Err("File is outside the workspace".to_string());
                }
                return Ok(resolved);
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                let name = ancestor
                    .file_name()
                    .ok_or_else(|| "Workspace path has no existing parent".to_string())?;
                missing.push(name.to_os_string());
                ancestor = ancestor
                    .parent()
                    .ok_or_else(|| "Workspace path has no existing parent".to_string())?;
            }
            Err(error) => {
                return Err(format!("Failed to inspect workspace path: {}", error));
            }
        }
    }
}

#[command]
pub async fn read_extension_workspace_file(
    window: WebviewWindow,
    state: tauri::State<'_, ExtensionWorkspaceRoots>,
    path: String,
) -> Result<Vec<u8>, String> {
    let root = state.root_for(window.label())?;
    let authorized = resolve_workspace_path(&root, Path::new(&path))?;
    fs::read(authorized).map_err(|error| format!("Failed to read workspace file: {}", error))
}

#[command]
pub async fn write_extension_workspace_file(
    window: WebviewWindow,
    state: tauri::State<'_, ExtensionWorkspaceRoots>,
    path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let root = state.root_for(window.label())?;
    let authorized = resolve_workspace_path(&root, Path::new(&path))?;
    fs::write(authorized, bytes)
        .map_err(|error| format!("Failed to write workspace file: {}", error))
}

#[cfg(test)]
mod tests {
    use super::{resolve_workspace_path, ExtensionWorkspaceRoots};
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_root() -> std::path::PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock before UNIX_EPOCH")
            .as_nanos();
        std::env::temp_dir().join(format!("iris-extension-workspace-{}", unique))
    }

    #[test]
    fn workspace_access_requires_a_per_window_authorized_root() {
        let root = test_root();
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        fs::create_dir_all(&workspace).expect("create workspace");
        fs::create_dir_all(&outside).expect("create outside directory");
        let state = ExtensionWorkspaceRoots::default();
        assert!(state.root_for("first").is_err());

        assert!(state
            .authorize_selected("first", 0, &workspace, outside.clone())
            .is_err());
        assert!(state.root_for("first").is_err());
        state
            .authorize_selected("first", 0, &workspace, workspace.clone())
            .unwrap();
        assert!(state.root_for("second").is_err());
        assert!(
            resolve_workspace_path(&state.root_for("first").unwrap(), &outside.join("secret"))
                .is_err()
        );
        assert!(
            resolve_workspace_path(&state.root_for("first").unwrap(), &workspace.join("file"))
                .is_ok()
        );
        state.clear("first").unwrap();
        assert!(state.root_for("first").is_err());
        assert!(state
            .authorize_selected("first", 0, &workspace, workspace.clone())
            .is_err());
        assert!(state.root_for("first").is_err());

        fs::remove_dir_all(root).expect("remove test files");
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlink_targets_outside_workspace_for_reads_and_writes() {
        use std::os::unix::fs::symlink;

        let root = test_root();
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        fs::create_dir_all(&workspace).expect("create workspace");
        fs::create_dir_all(&outside).expect("create outside directory");
        fs::write(outside.join("secret.txt"), b"secret").expect("create outside file");
        symlink(outside.join("secret.txt"), workspace.join("linked.txt"))
            .expect("create file symlink");
        symlink(&outside, workspace.join("linked-dir")).expect("create directory symlink");

        assert!(resolve_workspace_path(&workspace, &workspace.join("linked.txt")).is_err());
        assert!(resolve_workspace_path(&workspace, &workspace.join("linked-dir/new.txt")).is_err());

        fs::remove_dir_all(root).expect("remove test files");
    }

    #[test]
    fn allows_new_files_beneath_existing_workspace_directories() {
        let root = test_root();
        let workspace = root.join("workspace");
        fs::create_dir_all(workspace.join("src")).expect("create workspace directories");

        let resolved = resolve_workspace_path(&workspace, &workspace.join("src/new.txt")).unwrap();
        assert!(resolved.starts_with(workspace.canonicalize().unwrap()));

        fs::remove_dir_all(root).expect("remove test files");
    }

    #[test]
    fn rejects_parent_traversal_even_when_it_normalizes_inside_the_workspace() {
        let root = test_root();
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).expect("create workspace");

        assert!(resolve_workspace_path(&workspace, &workspace.join("src/../file.txt")).is_err());

        fs::remove_dir_all(root).expect("remove test files");
    }
}
