use grep_regex::RegexMatcher;
use grep_searcher::{sinks::UTF8, BinaryDetection, SearcherBuilder};
use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use walkdir::WalkDir;

// Maximum file size to read (10MB) - prevents memory exhaustion attacks
const MAX_FILE_SIZE: u64 = 10 * 1024 * 1024;

// Directory names excluded from recursive search traversal.
// Keep dotfile support for files, but skip large/noisy directory trees.
const EXCLUDED_SEARCH_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    ".idea",
    ".vscode",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    "out",
    "coverage",
    ".cache",
    "tmp",
    "temp",
    "logs",
    ".expo",
    "android",
    "ios",
];

#[derive(Debug, Serialize, Deserialize)]
pub struct WorkspaceFile {
    /// Absolute path to the file.
    pub path: String,
    /// File name (last path component).
    pub name: String,
    /// Path relative to the workspace root.
    #[serde(rename = "relativePath")]
    pub relative_path: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ListFilesResponse {
    pub files: Vec<WorkspaceFile>,
}

#[derive(Debug)]
struct QuickOpenCandidate {
    file: WorkspaceFile,
    score: i32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WorkspaceTreeEntry {
    pub name: String,
    pub path: String,
    #[serde(rename = "isDirectory")]
    pub is_directory: bool,
    #[serde(rename = "isFile")]
    pub is_file: bool,
    #[serde(rename = "hasChildren")]
    pub has_children: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<WorkspaceTreeEntry>>,
}

fn should_skip_dir(path: &Path) -> bool {
    path.file_name()
        .map(|n| {
            let name = n.to_string_lossy();
            EXCLUDED_SEARCH_DIRS.iter().any(|dir| *dir == name)
        })
        .unwrap_or(false)
}

fn directory_has_visible_children(path: &Path) -> bool {
    let entries = match fs::read_dir(path) {
        Ok(entries) => entries,
        Err(_) => return false,
    };

    for entry in entries.flatten() {
        let entry_path = entry.path();
        if let Ok(metadata) = entry.metadata() {
            if metadata.is_dir() && should_skip_dir(&entry_path) {
                continue;
            }
            return true;
        }
    }

    false
}

fn map_directory_entries(path: &Path, depth: usize, max_depth: usize) -> Vec<WorkspaceTreeEntry> {
    read_directory_entries(path, depth, max_depth).unwrap_or_default()
}

/// Reads a single directory level, propagating I/O failures so callers can tell
/// a genuinely empty directory apart from one we could not read. Failures while
/// recursing into children stay non-fatal: an unreadable subdirectory is
/// reported as empty rather than discarding the whole listing.
fn read_directory_entries(
    path: &Path,
    depth: usize,
    max_depth: usize,
) -> std::io::Result<Vec<WorkspaceTreeEntry>> {
    let read_dir = fs::read_dir(path)?;

    let mut items: Vec<WorkspaceTreeEntry> = Vec::new();

    for entry in read_dir {
        // Propagate iteration and metadata errors instead of silently
        // dropping the affected entry: a partial listing here would look
        // identical to a complete one, and the frontend treats a successful
        // listing as authoritative, removing any entries it doesn't see.
        let entry = entry?;
        let entry_path = entry.path();
        let metadata = entry.metadata()?;

        if metadata.is_dir() && should_skip_dir(&entry_path) {
            continue;
        }

        let name = entry.file_name().to_string_lossy().into_owned();

        let is_directory = metadata.is_dir();
        let is_file = metadata.is_file();

        let (children, has_children) = if is_directory {
            if depth < max_depth {
                let children = map_directory_entries(&entry_path, depth + 1, max_depth);
                let has_children = !children.is_empty();
                (Some(children), has_children)
            } else {
                (None, directory_has_visible_children(&entry_path))
            }
        } else {
            (None, false)
        };

        items.push(WorkspaceTreeEntry {
            name,
            path: entry_path.to_string_lossy().into_owned(),
            is_directory,
            is_file,
            has_children,
            children,
        });
    }

    items.sort_by(|a, b| match (a.is_directory, b.is_directory) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(items)
}

#[tauri::command]
pub fn list_workspace_tree(
    cwd: String,
    max_depth: Option<usize>,
) -> Result<Vec<WorkspaceTreeEntry>, String> {
    let cwd_path = Path::new(&cwd);

    if !cwd_path.exists() {
        return Err(format!("Workspace path does not exist: {}", cwd));
    }

    if !cwd_path.is_dir() {
        return Err(format!("Workspace path is not a directory: {}", cwd));
    }

    // Keep depth bounded to prevent accidental heavy scans.
    let bounded_depth = max_depth.unwrap_or(2).min(6);

    read_directory_entries(cwd_path, 0, bounded_depth)
        .map_err(|err| format!("Failed to read workspace {}: {}", cwd, err))
}

#[tauri::command]
pub fn list_workspace_dir(path: String) -> Result<Vec<WorkspaceTreeEntry>, String> {
    let path_ref = Path::new(&path);

    if !path_ref.exists() {
        return Err(format!("Path does not exist: {}", path));
    }

    if !path_ref.is_dir() {
        return Err(format!("Path is not a directory: {}", path));
    }

    read_directory_entries(path_ref, 6, 6)
        .map_err(|err| format!("Failed to read directory {}: {}", path, err))
}

/// List every non-binary file in a workspace directory, skipping noisy
/// folders (node_modules, .git, build outputs, etc.).
#[tauri::command]
pub fn list_workspace_files(cwd: String) -> Result<ListFilesResponse, String> {
    let cwd_path = Path::new(&cwd);

    if !cwd_path.exists() {
        return Err(format!("Workspace path does not exist: {}", cwd));
    }

    let mut files = Vec::new();

    for entry in WalkDir::new(cwd_path)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            if e.file_type().is_dir() {
                return !EXCLUDED_SEARCH_DIRS.iter().any(|dir| *dir == name);
            }
            true
        })
    {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };

        if !entry.file_type().is_file() {
            continue;
        }

        let abs_path = entry.path();

        let relative_path = abs_path
            .strip_prefix(cwd_path)
            .unwrap_or(abs_path)
            .to_string_lossy()
            .replace('\\', "/");

        let name = abs_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();

        files.push(WorkspaceFile {
            path: abs_path.to_string_lossy().into_owned(),
            name,
            relative_path,
        });
    }

    Ok(ListFilesResponse { files })
}

#[tauri::command]
pub fn quick_open_files(
    cwd: String,
    query: Option<String>,
    limit: Option<usize>,
) -> Result<ListFilesResponse, String> {
    let cwd_path = Path::new(&cwd);

    if !cwd_path.exists() {
        return Err(format!("Workspace path does not exist: {}", cwd));
    }

    let query_value = query.unwrap_or_default();
    let query_lower = query_value.to_lowercase();
    let has_query = !query_lower.trim().is_empty();
    let max_items = limit.unwrap_or(50).clamp(1, 200);

    let mut candidates: Vec<QuickOpenCandidate> = Vec::new();

    for entry in WalkDir::new(cwd_path)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            if e.file_type().is_dir() {
                return !EXCLUDED_SEARCH_DIRS.iter().any(|dir| *dir == name);
            }
            true
        })
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }

        let abs_path = entry.path();
        let name = abs_path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();

        let relative_path = abs_path
            .strip_prefix(cwd_path)
            .unwrap_or(abs_path)
            .to_string_lossy()
            .replace('\\', "/");

        if !has_query {
            candidates.push(QuickOpenCandidate {
                file: WorkspaceFile {
                    path: abs_path.to_string_lossy().into_owned(),
                    name,
                    relative_path,
                },
                score: 0,
            });

            if candidates.len() >= max_items {
                break;
            }

            continue;
        }

        let name_lower = name.to_lowercase();
        let rel_lower = relative_path.to_lowercase();

        let score = if name_lower.starts_with(&query_lower) {
            300
        } else if name_lower.contains(&query_lower) {
            200
        } else if rel_lower.starts_with(&query_lower) {
            120
        } else if rel_lower.contains(&query_lower) {
            80
        } else {
            0
        };

        if score == 0 {
            continue;
        }

        candidates.push(QuickOpenCandidate {
            file: WorkspaceFile {
                path: abs_path.to_string_lossy().into_owned(),
                name,
                relative_path,
            },
            score,
        });
    }

    if has_query {
        candidates.sort_by(|a, b| {
            b.score
                .cmp(&a.score)
                .then_with(|| a.file.name.to_lowercase().cmp(&b.file.name.to_lowercase()))
                .then_with(|| {
                    a.file
                        .relative_path
                        .to_lowercase()
                        .cmp(&b.file.relative_path.to_lowercase())
                })
        });

        candidates.truncate(max_items);
    }

    Ok(ListFilesResponse {
        files: candidates.into_iter().map(|c| c.file).collect(),
    })
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SearchMatch {
    #[serde(rename = "lineNumber")]
    pub line_number: usize,
    pub line: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct FileSearchResult {
    #[serde(rename = "relativePath")]
    pub relative_path: String,
    pub matches: Vec<SearchMatch>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SearchResponse {
    pub results: Vec<FileSearchResult>,
}

#[tauri::command]
pub fn search_files(
    search_text: String,
    cwd: String,
    case_sensitive: bool,
    regex: bool,
    whole_word: bool,
    max_results: Option<usize>,
) -> Result<SearchResponse, String> {
    let cwd_path = Path::new(&cwd);
    if !cwd_path.exists() {
        return Err(format!("Workspace path does not exist: {}", cwd));
    }
    if !cwd_path.is_dir() {
        return Err(format!("Workspace path is not a directory: {}", cwd));
    }

    // Build a single ripgrep regex pattern from the user's options.
    let pattern = if regex {
        let mut p = search_text.clone();
        if !case_sensitive && !p.contains("(?i)") && !p.contains("(?-i)") {
            p = format!("(?i){}", p);
        }
        p
    } else {
        let escaped = regex::escape(&search_text);
        let mut p = if whole_word {
            format!(r"\b{}\b", escaped)
        } else {
            escaped
        };
        if !case_sensitive {
            p = format!("(?i){}", p);
        }
        p
    };

    let matcher =
        RegexMatcher::new(&pattern).map_err(|e| format!("Invalid regex pattern: {}", e))?;

    // Searcher is configured to stop reading a file as soon as it sees a null
    // byte (binary detection) and to report line numbers for every match.
    let mut searcher = SearcherBuilder::new()
        .binary_detection(BinaryDetection::quit(b'\0'))
        .line_number(true)
        .build();

    let max = max_results.unwrap_or(0);
    let mut results = Vec::new();
    let mut total_matches = 0;

    // `ignore::Walk` respects .gitignore files and is the same directory
    // traversal engine used by ripgrep, so it stays fast on big repos.
    let walker = WalkBuilder::new(cwd_path)
        .hidden(false)
        .ignore(true)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .require_git(false)
        .follow_links(false)
        .filter_entry(|e| {
            let path = e.path();
            if path.is_dir() {
                return !should_skip_dir(path);
            }
            true
        })
        .build();

    for entry in walker.filter_map(|e| e.ok()) {
        if total_matches > 0 && max > 0 && total_matches >= max {
            break;
        }

        let path = entry.path();
        let file_type = match entry.file_type() {
            Some(ft) => ft,
            None => continue,
        };
        if !file_type.is_file() {
            continue;
        }

        // Skip files that are too large to avoid memory exhaustion.
        if let Ok(metadata) = entry.metadata() {
            if metadata.len() > MAX_FILE_SIZE {
                continue;
            }
        }

        let mut file_matches: Vec<SearchMatch> = Vec::new();
        let mut sink = UTF8(|line_number: u64, line: &str| {
            if max > 0 && total_matches >= max {
                return Ok(false);
            }
            file_matches.push(SearchMatch {
                line_number: line_number as usize,
                line: line.trim_end_matches(['\r', '\n']).to_string(),
            });
            total_matches += 1;
            Ok(true)
        });

        // Binary files are skipped automatically by the searcher's binary
        // detection; other read errors are ignored for a single file.
        if searcher.search_path(&matcher, path, &mut sink).is_err() {
            continue;
        }

        if !file_matches.is_empty() {
            let relative_path = path
                .strip_prefix(cwd_path)
                .unwrap_or(path)
                .to_string_lossy()
                .replace('\\', "/");

            results.push(FileSearchResult {
                relative_path,
                matches: file_matches,
            });
        }
    }

    Ok(SearchResponse { results })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn temp_dir_path(name: &str) -> std::path::PathBuf {
        let mut path = std::env::temp_dir();
        path.push(format!("iris-search-test-{}-{}", name, std::process::id()));
        path
    }

    #[test]
    fn empty_directory_reads_as_empty_success() {
        let dir = temp_dir_path("empty");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");

        let entries = read_directory_entries(&dir, 6, 6).expect("empty dir should read successfully");
        assert!(entries.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unreadable_directory_reports_error_instead_of_empty() {
        let dir = temp_dir_path("missing");
        let _ = fs::remove_dir_all(&dir);

        // A directory we cannot read must surface an error so the frontend can
        // keep the existing tree instead of erasing the folder's children.
        assert!(read_directory_entries(&dir, 6, 6).is_err());
    }

    #[test]
    fn list_workspace_dir_propagates_read_failures() {
        let dir = temp_dir_path("listing");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        fs::write(dir.join("visible.txt"), b"hi").expect("write file");

        let listed = list_workspace_dir(dir.to_string_lossy().into_owned())
            .expect("readable dir should succeed");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "visible.txt");

        let _ = fs::remove_dir_all(&dir);
        assert!(list_workspace_dir(dir.to_string_lossy().into_owned()).is_err());
    }
}
