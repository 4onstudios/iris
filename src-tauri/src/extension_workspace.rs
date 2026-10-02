use cap_std::ambient_authority;
use cap_std::fs::{Dir, OpenOptions};
use regex::Regex;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{command, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct ExtensionWorkspaceRoots(Mutex<HashMap<String, WorkspaceAuthorization>>);

#[derive(Default)]
struct WorkspaceAuthorization {
    generation: u64,
    root: Option<Arc<AuthorizedWorkspace>>,
}

struct AuthorizedWorkspace {
    // Keep the renderer's spelling for lexical prefix checks; use only `dir` for I/O.
    path: PathBuf,
    dir: Dir,
}

impl ExtensionWorkspaceRoots {
    fn root_for(&self, label: &str) -> Result<Arc<AuthorizedWorkspace>, String> {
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
        requested: &Path,
        expected: &Path,
        selected: PathBuf,
    ) -> Result<(), String> {
        if selected != expected {
            return Err("Selected folder does not match the active workspace".to_string());
        }
        let dir = Dir::open_ambient_dir(&selected, ambient_authority())
            .map_err(|error| format!("Failed to open selected workspace: {}", error))?;
        let mut entries = self
            .0
            .lock()
            .map_err(|_| "Extension workspace state is unavailable".to_string())?;
        let entry = entries.entry(label.to_string()).or_default();
        if entry.generation != generation {
            return Err("Workspace changed during authorization".to_string());
        }
        entry.root = Some(Arc::new(AuthorizedWorkspace {
            path: requested.to_path_buf(),
            dir,
        }));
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
        if entry
            .and_then(|entry| entry.root.as_ref())
            .map(|root| root.path.as_path())
            == Some(Path::new(&expected_root))
        {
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
    state.authorize_selected(
        window.label(),
        generation,
        Path::new(&expected_root),
        &expected,
        selected,
    )
}

#[command]
pub fn clear_extension_workspace(
    window: WebviewWindow,
    state: tauri::State<'_, ExtensionWorkspaceRoots>,
) -> Result<(), String> {
    state.clear(window.label())
}

fn workspace_relative_path(root: &Path, target: &Path) -> Result<PathBuf, String> {
    if !root.is_absolute() || !target.is_absolute() {
        return Err("Workspace paths must be absolute".to_string());
    }
    if target
        .components()
        .any(|component| matches!(component, Component::ParentDir))
    {
        return Err("Workspace paths must not contain parent traversal".to_string());
    }

    #[cfg(windows)]
    {
        let root_components: Vec<_> = root.components().collect();
        let target_components: Vec<_> = target.components().collect();
        if target_components.len() < root_components.len()
            || !root_components
                .iter()
                .zip(&target_components)
                .all(|(root, target)| {
                    root.as_os_str()
                        .to_string_lossy()
                        .eq_ignore_ascii_case(&target.as_os_str().to_string_lossy())
                })
        {
            return Err("File is outside the workspace".to_string());
        }

        let mut relative = PathBuf::new();
        for component in target_components.iter().skip(root_components.len()) {
            match component {
                Component::Normal(name) => relative.push(name),
                _ => return Err("Workspace paths must not contain root components".to_string()),
            }
        }
        Ok(relative)
    }
    #[cfg(not(windows))]
    {
        target
            .strip_prefix(root)
            .map(Path::to_path_buf)
            .map_err(|_| "File is outside the workspace".to_string())
    }
}

fn read_workspace_file(root: &AuthorizedWorkspace, target: &Path) -> Result<Vec<u8>, String> {
    let relative = workspace_relative_path(&root.path, target)?;
    let mut file = root
        .dir
        .open(relative)
        .map_err(|error| format!("Failed to open workspace file: {}", error))?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)
        .map_err(|error| format!("Failed to read workspace file: {}", error))?;
    Ok(bytes)
}

fn write_workspace_file(
    root: &AuthorizedWorkspace,
    target: &Path,
    bytes: &[u8],
) -> Result<(), String> {
    let relative = workspace_relative_path(&root.path, target)?;
    let mut file = root
        .dir
        .open_with(
            relative,
            OpenOptions::new().write(true).create(true).truncate(true),
        )
        .map_err(|error| format!("Failed to open workspace file for writing: {}", error))?;
    file.write_all(bytes)
        .map_err(|error| format!("Failed to write workspace file: {}", error))
}

fn workspace_glob(pattern: &str) -> Result<Regex, String> {
    if pattern.is_empty()
        || pattern.len() > 4096
        || pattern.contains("..")
        || !pattern.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'.' | b'-' | b'/' | b'*')
        })
    {
        return Err("Unsupported file glob".to_string());
    }
    let mut regex = String::from("^");
    let mut chars = pattern.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '*' if chars.peek() == Some(&'*') => {
                chars.next();
                if chars.peek() == Some(&'/') {
                    chars.next();
                    regex.push_str("(?:.*/)?");
                } else {
                    regex.push_str(".*");
                }
            }
            '*' => regex.push_str("[^/]*"),
            '.' => regex.push_str(r"\."),
            _ => regex.push(ch),
        }
    }
    regex.push('$');
    Regex::new(&regex).map_err(|error| format!("Invalid file glob: {}", error))
}

fn find_workspace_files(root: &AuthorizedWorkspace, pattern: &str) -> Result<Vec<String>, String> {
    let matcher = workspace_glob(pattern)?;
    let mut found = Vec::new();
    visit_workspace_files(&root.dir, "", 0, &matcher, &mut found)?;
    Ok(found)
}

fn visit_workspace_files(
    dir: &Dir,
    relative: &str,
    depth: usize,
    matcher: &Regex,
    found: &mut Vec<String>,
) -> Result<(), String> {
    if depth > 32 || found.len() >= 10_000 {
        return Ok(());
    }
    for entry in dir
        .entries()
        .map_err(|error| format!("Failed to list workspace directory: {}", error))?
    {
        if found.len() >= 10_000 {
            break;
        }
        let entry = entry.map_err(|error| format!("Failed to list workspace entry: {}", error))?;
        let name = match entry.file_name().into_string() {
            Ok(name) => name,
            Err(_) => continue,
        };
        let child = if relative.is_empty() {
            name.clone()
        } else {
            format!("{}/{}", relative, name)
        };
        let kind = entry
            .file_type()
            .map_err(|error| format!("Failed to inspect workspace entry: {}", error))?;
        if kind.is_dir() {
            if depth < 32 {
                let child_dir = dir
                    .open_dir(&name)
                    .map_err(|error| format!("Failed to open workspace directory: {}", error))?;
                visit_workspace_files(&child_dir, &child, depth + 1, matcher, found)?;
            }
        } else if kind.is_file() && matcher.is_match(&child) {
            found.push(child);
        }
    }
    Ok(())
}

#[command]
pub async fn read_extension_workspace_file(
    window: WebviewWindow,
    state: tauri::State<'_, ExtensionWorkspaceRoots>,
    path: String,
) -> Result<Vec<u8>, String> {
    let root = state.root_for(window.label())?;
    read_workspace_file(&root, Path::new(&path))
}

#[command]
pub async fn write_extension_workspace_file(
    window: WebviewWindow,
    state: tauri::State<'_, ExtensionWorkspaceRoots>,
    path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let root = state.root_for(window.label())?;
    write_workspace_file(&root, Path::new(&path), &bytes)
}

#[command]
pub async fn find_extension_workspace_files(
    window: WebviewWindow,
    state: tauri::State<'_, ExtensionWorkspaceRoots>,
    pattern: String,
) -> Result<Vec<String>, String> {
    let root = state.root_for(window.label())?;
    tauri::async_runtime::spawn_blocking(move || find_workspace_files(&root, &pattern))
        .await
        .map_err(|error| format!("Workspace enumeration failed: {}", error))?
}

#[cfg(test)]
mod tests {
    use super::{
        find_workspace_files, read_workspace_file, workspace_relative_path, write_workspace_file,
        ExtensionWorkspaceRoots,
    };
    use std::fs;
    #[cfg(windows)]
    use std::path::Path;

    fn test_root() -> std::path::PathBuf {
        std::env::temp_dir().join(format!("iris-extension-workspace-{}", uuid::Uuid::new_v4()))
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
            .authorize_selected("first", 0, &workspace, &workspace, outside.clone())
            .is_err());
        assert!(state.root_for("first").is_err());
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        assert!(state.root_for("second").is_err());
        assert!(
            read_workspace_file(&state.root_for("first").unwrap(), &outside.join("secret"))
                .is_err()
        );
        write_workspace_file(
            &state.root_for("first").unwrap(),
            &workspace.join("file"),
            b"hello",
        )
        .unwrap();
        assert_eq!(
            read_workspace_file(&state.root_for("first").unwrap(), &workspace.join("file"))
                .unwrap(),
            b"hello"
        );
        state.clear("first").unwrap();
        assert!(state.root_for("first").is_err());
        assert!(state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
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

        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        let authorized = state.root_for("first").unwrap();
        assert!(read_workspace_file(&authorized, &workspace.join("linked.txt")).is_err());
        assert!(
            write_workspace_file(&authorized, &workspace.join("linked.txt"), b"changed").is_err()
        );
        assert!(write_workspace_file(
            &authorized,
            &workspace.join("linked-dir/new.txt"),
            b"changed"
        )
        .is_err());
        assert_eq!(fs::read(outside.join("secret.txt")).unwrap(), b"secret");
        assert!(!outside.join("new.txt").exists());

        fs::remove_dir_all(root).expect("remove test files");
    }

    #[cfg(unix)]
    #[test]
    fn replacing_an_ancestor_with_an_external_symlink_cannot_redirect_access() {
        use std::os::unix::fs::symlink;

        let root = test_root();
        let workspace = root.join("workspace");
        let outside = root.join("outside");
        fs::create_dir_all(workspace.join("src")).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("file"), b"outside").unwrap();
        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        let authorized = state.root_for("first").unwrap();

        fs::rename(workspace.join("src"), workspace.join("old-src")).unwrap();
        symlink(&outside, workspace.join("src")).unwrap();
        assert!(read_workspace_file(&authorized, &workspace.join("src/file")).is_err());
        assert!(
            write_workspace_file(&authorized, &workspace.join("src/file"), b"changed").is_err()
        );
        assert_eq!(fs::read(outside.join("file")).unwrap(), b"outside");

        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn follows_symlinks_that_stay_inside_workspace() {
        use std::os::unix::fs::symlink;

        let root = test_root();
        let workspace = root.join("workspace");
        fs::create_dir_all(workspace.join("src")).unwrap();
        fs::write(workspace.join("src/file"), b"inside").unwrap();
        symlink("src", workspace.join("alias")).unwrap();
        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        let authorized = state.root_for("first").unwrap();

        assert_eq!(
            read_workspace_file(&authorized, &workspace.join("alias/file")).unwrap(),
            b"inside"
        );
        write_workspace_file(&authorized, &workspace.join("alias/file"), b"updated").unwrap();
        assert_eq!(fs::read(workspace.join("src/file")).unwrap(), b"updated");

        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn allows_new_files_beneath_existing_workspace_directories() {
        let root = test_root();
        let workspace = root.join("workspace");
        fs::create_dir_all(workspace.join("src")).expect("create workspace directories");

        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        let authorized = state.root_for("first").unwrap();
        write_workspace_file(&authorized, &workspace.join("src/new.txt"), b"new").unwrap();
        assert_eq!(
            read_workspace_file(&authorized, &workspace.join("src/new.txt")).unwrap(),
            b"new"
        );

        fs::remove_dir_all(root).expect("remove test files");
    }

    #[test]
    fn enumerates_only_matching_workspace_files_with_relative_paths() {
        let root = test_root();
        let workspace = root.join("workspace");
        fs::create_dir_all(workspace.join("src/nested")).unwrap();
        fs::write(workspace.join("root.ts"), b"").unwrap();
        fs::write(workspace.join("src/nested/deep.ts"), b"").unwrap();
        fs::write(workspace.join("src/nested/other.js"), b"").unwrap();
        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        let authorized = state.root_for("first").unwrap();
        let mut found = find_workspace_files(&authorized, "**/*.ts").unwrap();
        found.sort();
        assert_eq!(found, ["root.ts", "src/nested/deep.ts"]);
        assert_eq!(
            find_workspace_files(&authorized, "*.ts").unwrap(),
            ["root.ts"]
        );
        assert!(find_workspace_files(&authorized, "../*.ts").is_err());
        assert!(find_workspace_files(&authorized, "").is_err());
        assert!(state.root_for("second").is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn limits_matches_even_in_a_single_wide_directory() {
        let root = test_root();
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).unwrap();
        for index in 0..10_001 {
            fs::write(workspace.join(format!("file{}.ts", index)), b"").unwrap();
        }
        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        assert_eq!(
            find_workspace_files(&state.root_for("first").unwrap(), "*.ts")
                .unwrap()
                .len(),
            10_000
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn enumeration_stays_on_authorized_directory_after_path_replacement() {
        use std::os::unix::fs::symlink;

        let root = test_root();
        let workspace = root.join("workspace");
        let moved = root.join("original");
        let outside = root.join("outside");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(workspace.join("inside.ts"), b"").unwrap();
        fs::write(outside.join("secret.ts"), b"").unwrap();
        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        let authorized = state.root_for("first").unwrap();

        fs::rename(&workspace, &moved).unwrap();
        symlink(&outside, &workspace).unwrap();
        assert_eq!(
            find_workspace_files(&authorized, "**/*.ts").unwrap(),
            ["inside.ts"]
        );
        symlink(&outside, moved.join("linked")).unwrap();
        assert_eq!(
            find_workspace_files(&authorized, "**/*.ts").unwrap(),
            ["inside.ts"]
        );

        fs::remove_file(&workspace).unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_parent_traversal_even_when_it_normalizes_inside_the_workspace() {
        let root = test_root();
        let workspace = root.join("workspace");
        fs::create_dir_all(&workspace).expect("create workspace");

        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        let authorized = state.root_for("first").unwrap();
        assert!(read_workspace_file(&authorized, &workspace.join("src/../file.txt")).is_err());
        assert!(
            write_workspace_file(&authorized, &workspace.join("src/../file.txt"), b"no").is_err()
        );
        assert!(workspace_relative_path(&workspace, &root.join("other")).is_err());
        assert!(workspace_relative_path(&workspace, std::path::Path::new("relative")).is_err());

        fs::remove_dir_all(root).expect("remove test files");
    }

    #[cfg(windows)]
    #[test]
    fn accepts_case_variations_in_windows_workspace_paths() {
        let root = Path::new(r"C:\Users\Example\Project");
        let target = Path::new(r"c:\users\example\project\src\file.ts");
        assert_eq!(
            workspace_relative_path(root, target).unwrap(),
            Path::new(r"src\file.ts")
        );
        let unc_root = Path::new(r"\\Server\SHARE\Project");
        let unc_target = Path::new(r"\\server\Share\project\src\file.ts");
        assert_eq!(
            workspace_relative_path(unc_root, unc_target).unwrap(),
            Path::new(r"src\file.ts")
        );
        assert!(workspace_relative_path(root, Path::new(r"D:\other\file.ts")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn replacing_workspace_path_does_not_redirect_open_file_access() {
        use std::os::unix::fs::symlink;

        let root = test_root();
        let workspace = root.join("workspace");
        let moved = root.join("original");
        let outside = root.join("outside");
        fs::create_dir_all(&workspace).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(workspace.join("file"), b"inside").unwrap();
        fs::write(outside.join("file"), b"outside").unwrap();
        let state = ExtensionWorkspaceRoots::default();
        state
            .authorize_selected("first", 0, &workspace, &workspace, workspace.clone())
            .unwrap();
        let authorized = state.root_for("first").unwrap();

        fs::rename(&workspace, &moved).unwrap();
        symlink(&outside, &workspace).unwrap();
        assert_eq!(
            read_workspace_file(&authorized, &workspace.join("file")).unwrap(),
            b"inside"
        );
        write_workspace_file(&authorized, &workspace.join("file"), b"updated").unwrap();
        assert_eq!(fs::read(outside.join("file")).unwrap(), b"outside");
        assert_eq!(fs::read(moved.join("file")).unwrap(), b"updated");

        fs::remove_file(&workspace).unwrap();
        fs::remove_dir_all(root).unwrap();
    }
}
