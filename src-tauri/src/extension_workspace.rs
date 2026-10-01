use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::command;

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
    workspace_root: String,
    path: String,
) -> Result<Vec<u8>, String> {
    let authorized = resolve_workspace_path(Path::new(&workspace_root), Path::new(&path))?;
    fs::read(authorized).map_err(|error| format!("Failed to read workspace file: {}", error))
}

#[command]
pub async fn write_extension_workspace_file(
    workspace_root: String,
    path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let authorized = resolve_workspace_path(Path::new(&workspace_root), Path::new(&path))?;
    fs::write(authorized, bytes)
        .map_err(|error| format!("Failed to write workspace file: {}", error))
}

#[cfg(test)]
mod tests {
    use super::resolve_workspace_path;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn test_root() -> std::path::PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock before UNIX_EPOCH")
            .as_nanos();
        std::env::temp_dir().join(format!("iris-extension-workspace-{}", unique))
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
        assert!(resolve_workspace_path(
            &workspace,
            &workspace.join("linked-dir/new.txt")
        )
        .is_err());

        fs::remove_dir_all(root).expect("remove test files");
    }

    #[test]
    fn allows_new_files_beneath_existing_workspace_directories() {
        let root = test_root();
        let workspace = root.join("workspace");
        fs::create_dir_all(workspace.join("src")).expect("create workspace directories");

        let resolved =
            resolve_workspace_path(&workspace, &workspace.join("src/new.txt")).unwrap();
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
