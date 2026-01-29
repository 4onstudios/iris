use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use walkdir::WalkDir;

// Maximum file size to read (10MB) - prevents memory exhaustion attacks
const MAX_FILE_SIZE: u64 = 10 * 1024 * 1024;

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
            if text.contains("(?i)") || text.contains("(?-i)") || text.contains("(?flags:") {
                // Pattern already has case modifiers - use as-is
                text.to_string()
            } else {
                // Safe to add (?i) prefix for case-insensitive matching
                format!("(?i){}", text)
            }
        }
    };

    let build_whole_word_pattern = |text: &str, case_sens: bool| -> String {
        if case_sens {
            format!(r"\b{}\b", regex::escape(text))
        } else {
            // For whole word patterns, check for existing case modifiers
            let escaped = regex::escape(text);
            if text.contains("(?i)") || text.contains("(?-i)") || text.contains("(?flags:") {
                // User pattern has case modifiers - escape and wrap with word boundaries
                format!(r"\b{}\b", escaped)
            } else {
                // Safe to add case-insensitive flag
                format!(r"(?i)\b{}\b", escaped)
            }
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
            // Skip hidden entries (starting with .)
            if name.starts_with('.') {
                return false;
            }
            // Only apply directory exclusions to directories, not files
            if e.file_type().is_dir() {
                return name != "node_modules"
                    && name != "dist"
                    && name != "build"
                    && name != "out";
            }
            // Allow all non-hidden files to pass through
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
