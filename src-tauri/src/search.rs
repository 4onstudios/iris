use regex::Regex;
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
    let read_dir = match fs::read_dir(path) {
        Ok(read_dir) => read_dir,
        Err(_) => return Vec::new(),
    };

    let mut items: Vec<WorkspaceTreeEntry> = Vec::new();

    for entry in read_dir.flatten() {
        let entry_path = entry.path();
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };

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

    items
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

    Ok(map_directory_entries(cwd_path, 0, bounded_depth))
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

    Ok(map_directory_entries(path_ref, 6, 6))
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
) -> Result<SearchResponse, String> {
    let mut results = Vec::new();
    let cwd_path = Path::new(&cwd);
    let search_lower = search_text.to_lowercase();

    // Helper function to build pattern string - ensures consistency between validation and usage
    let build_regex_pattern = |text: &str, case_sens: bool| -> String {
        if case_sens {
            text.to_string()
        } else {
            // Check if pattern already contains case-insensitive modifiers to avoid conflicts
            // Only add (?i) if pattern doesn't already have case-related flags
            // Note: This is a simple heuristic check. Combined flags like (?im) or (?i-m)
            // are not detected, but duplicate (?i) flags are harmless in the regex crate.
            if text.contains("(?i)") || text.contains("(?-i)") {
                // Pattern already has case modifiers - use as-is
                text.to_string()
            } else {
                // Safe to add (?i) prefix for case-insensitive matching
                format!("(?i){}", text)
            }
        }
    };

    let build_whole_word_pattern = |text: &str, case_sens: bool| -> String {
        // In whole_word mode (without regex), input is always literal text
        // regex::escape() escapes all metacharacters, so user cannot provide regex modifiers
        let escaped = regex::escape(text);
        if case_sens {
            format!(r"\b{}\b", escaped)
        } else {
            format!(r"(?i)\b{}\b", escaped)
        }
    };

    // Compile regex patterns ONCE upfront - validates and creates reusable patterns
    let regex_pattern: Option<Regex> = if regex {
        let pattern = build_regex_pattern(&search_text, case_sensitive);
        Some(Regex::new(&pattern).map_err(|e| format!("Invalid regex pattern: {}", e))?)
    } else {
        None
    };

    let whole_word_pattern: Option<Regex> = if whole_word && !regex {
        let pattern = build_whole_word_pattern(&search_text, case_sensitive);
        Some(Regex::new(&pattern).map_err(|e| format!("Invalid regex pattern: {}", e))?)
    } else {
        None
    };

    for entry in WalkDir::new(&cwd)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            // Only apply directory exclusions to directories, not files
            if e.file_type().is_dir() {
                return !EXCLUDED_SEARCH_DIRS.iter().any(|dir| *dir == name);
            }
            // Allow files (including dotfiles); only selected directory names are skipped.
            true
        })
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }

        let path = entry.path();

        // Check file size before reading to prevent memory exhaustion
        if let Ok(metadata) = fs::metadata(path) {
            if metadata.len() > MAX_FILE_SIZE {
                continue; // Skip files larger than 10MB
            }
        }

        if let Ok(content) = fs::read_to_string(path) {
            let mut matches = Vec::new();

            // Use pre-compiled patterns from upfront validation (no per-file recompilation)
            for (line_num, line) in content.lines().enumerate() {
                let found = if let Some(ref re) = regex_pattern {
                    re.is_match(line)
                } else if let Some(ref re) = whole_word_pattern {
                    re.is_match(line)
                } else {
                    // Simple substring matching
                    if case_sensitive {
                        line.contains(&search_text)
                    } else {
                        line.to_lowercase().contains(&search_lower)
                    }
                };

                if found {
                    matches.push(SearchMatch {
                        line_number: line_num + 1,
                        line: line.to_string(),
                    });
                }
            }

            if !matches.is_empty() {
                let relative = path
                    .strip_prefix(cwd_path)
                    .unwrap_or(path)
                    .to_string_lossy()
                    .to_string()
                    .replace('\\', "/"); // Normalize to forward slashes for cross-platform consistency

                results.push(FileSearchResult {
                    relative_path: relative,
                    matches,
                });
            }
        }
    }

    Ok(SearchResponse { results })
}
